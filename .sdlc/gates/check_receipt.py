#!/usr/bin/env python3
"""Выполнение и повторное чтение доказательств одной проверки на точных входах.

record запускает доверенный тестовый runner из чистой копии SHA. Токены {repo},
{sha}, {out} в argv обозначают копию сервиса, ревизию и новый (ещё отсутствующий)
каталог. Runner создаёт в нём junit.xml и проверяемый бинарник. Профиль JSON задаёт
версии внешней среды и конфигурацию проверки. Общие вспомогательные скрипты и
фикстуры указываются через --input. Из окружения дополнительно передаются только
имена из --env. Секреты передавайте через окружение, команда хранится в квитанции.

Обычный record разделяет результат между наблюдателями. Для независимой пробы
используйте record --fresh с командой и профилем этой пробы. Ошибка свежего
испытания закрывает прежнее доказательство для повторного использования.
lookup возвращает 0 для проверенной квитанции, 1 при промахе, 2 при ошибке.
"""
import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import uuid
import xml.etree.ElementTree as ET


def encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(chunk)
    return value.hexdigest()


def git(repo, *args):
    return subprocess.check_output(["git", "-C", repo, *args], text=True).strip()


def named_files(items):
    files = {}
    for item in items:
        key, separator, path = item.partition("=")
        if not separator or not key or not path or key in files:
            raise ValueError("ожидается уникальное имя и путь в формате имя=файл")
        files[key] = digest(Path(path))
    return files


def request(args, environment):
    if not re.fullmatch(r"[0-9a-f]{40}|[0-9a-f]{64}", args.sha) or git(args.repo, "rev-parse", "--verify", args.sha + "^{commit}") != args.sha:
        raise ValueError("требуется полный SHA коммита сервиса")
    profile = json.loads(args.profile.read_bytes())
    if not isinstance(profile, dict) or not profile:
        raise ValueError("профиль среды должен быть непустым объектом JSON")
    exe = shutil.which(args.argv[0], path=environment["PATH"])
    if not exe or not Path(exe).is_absolute():
        raise ValueError("укажите доступную программу по абсолютному пути или из PATH")
    # Учитываем скрипты, прямо переданные интерпретатору, в дополнение к объявленным зависимостям.
    paths = {arg: digest(Path(arg)) for arg in args.argv[1:] if Path(arg).is_absolute() and Path(arg).is_file()}
    return {"format": 1, "sha": args.sha, "specs": named_files(args.spec), "inputs": named_files(args.input),
            "profile": hashlib.sha256(encoded(profile)).hexdigest(), "platform": [sys.platform, platform.machine()],
            "environment": hashlib.sha256(encoded(environment)).hexdigest(), "argv": args.argv,
            "executable": exe, "executable_sha256": digest(Path(exe)), "files": paths,
            "binary": args.binary}


def junit_count(raw):
    root = ET.fromstring(raw)
    if root.tag not in {"testsuite", "testsuites"}:
        raise ValueError("ожидается JUnit testsuite или testsuites")
    for elem in root.iter():
        if elem.tag in {"failure", "error", "skipped"}:
            raise ValueError(f"JUnit содержит {elem.tag}")
        if elem.tag in {"testsuite", "testsuites"}:
            for name in ("failures", "errors", "skipped", "disabled"):
                if int(elem.get(name, "0")) != 0:
                    raise ValueError(f"JUnit содержит {name}={elem.get(name)}")
            if "tests" in elem.attrib and int(elem.get("tests")) != sum(1 for _ in elem.iter("testcase")):
                raise ValueError("число тестов в JUnit расходится с элементами testcase")
    cases = list(root.iter("testcase"))
    allowed = {"", "run", "passed", "pass", "success", "completed"}
    if not cases or any(not case.get("name") or any(case.get(k, "").lower() not in allowed for k in ("status", "result"))
                        for case in cases):
        raise ValueError("требуется непустой JUnit с именованными выполненными тестами")
    return len(cases)


def artifacts(out, inputs):
    if out.is_symlink():
        raise ValueError("каталог результата заменён ссылкой")
    junit = out / "junit.xml"
    binary = out / inputs["binary"]
    for path in (junit, binary):
        if not stat.S_ISREG(path.lstat().st_mode) or not path.stat().st_size:
            raise ValueError(f"нужен непустой обычный файл: {path}")
    report = junit.read_bytes()
    proof = {"tests": junit_count(report), "junit_sha256": hashlib.sha256(report).hexdigest(), "binary_sha256": digest(binary)}
    for name, expected in (("service.sha", inputs["sha"]), ("binary.sha256", proof["binary_sha256"])):
        stamp = out / name
        if stamp.exists() and (not stat.S_ISREG(stamp.lstat().st_mode) or stamp.read_text().split()[:1] != [expected]):
            raise ValueError(f"отметка runner {name} расходится с проверенным входом или артефактом")
    return proof


def read_current(entry, inputs):
    pointer = entry / "current.json"
    if not pointer.exists():
        return None
    ref = json.loads(pointer.read_bytes())
    if ref["status"] != "passed":
        return None
    run = ref["run"]
    if not re.fullmatch(r"[a-f0-9]{32}", run):
        raise ValueError("повреждён идентификатор испытания")
    directory = entry / run
    path = directory / "receipt.json"
    if digest(path) != ref["receipt_sha256"]:
        raise ValueError(f"расходится SHA-256 квитанции {path}")
    result = json.loads(path.read_bytes())
    if (result["inputs"] != inputs or result["status"] != "passed" or result["exit_code"] != 0 or
            result["artifacts"] != artifacts(directory / "output", inputs)):
        raise ValueError(f"результаты расходятся с квитанцией {path}")
    return path


def update_current(entry, data):
    with tempfile.NamedTemporaryFile(dir=entry, prefix=".current-", delete=False) as stream:
        stream.write(encoded(data))
    os.replace(stream.name, entry / "current.json")


def record(args, inputs, env, entry):
    run = uuid.uuid4().hex
    directory = entry / run
    directory.mkdir()
    out = directory / "output"
    update_current(entry, {"status": "running", "run": run})
    result = {"run": run, "inputs": inputs, "status": "failed", "exit_code": None}
    receipt = directory / "receipt.json"
    try:
        with tempfile.TemporaryDirectory(prefix="sdlc-check-") as tmp:
            repo = Path(tmp) / "service"
            subprocess.run(["git", "clone", "-q", "--shared", "--no-checkout", args.repo, repo], check=True)
            git(repo, "-c", "core.hooksPath=/dev/null", "checkout", "-q", "--detach", args.sha)
            if git(repo, "rev-parse", "HEAD") != inputs["sha"]:
                raise ValueError("в чистой копии другой SHA")
            substitutions = {"{repo}": str(repo), "{sha}": args.sha, "{out}": str(out)}
            command = [substitutions.get(arg, arg) for arg in args.argv]
            command[0] = inputs["executable"]
            with (directory / "runner.log").open("xb") as log:
                result["exit_code"] = subprocess.run(command, cwd=repo, env=env, stdout=log, stderr=subprocess.STDOUT).returncode
            if result["exit_code"] != 0:
                raise ValueError(f"runner завершился с кодом {result['exit_code']}")
            if git(repo, "rev-parse", "HEAD") != args.sha or git(repo, "status", "--porcelain", "--untracked-files=no"):
                raise ValueError("runner изменил исходную версию сервиса")
        proof = artifacts(out, inputs)
        if request(args, env) != inputs:
            raise ValueError("входы изменились во время проверки")
        result.update(status="passed", artifacts=proof)
    except (OSError, ValueError, ET.ParseError, subprocess.SubprocessError) as exc:
        result["reason"] = str(exc)
        raise ValueError(f"{exc}; доказательства в {directory}") from exc
    finally:
        with receipt.open("xb") as stream:
            stream.write(encoded(result))
        update_current(entry, {"status": result["status"], "run": run, "receipt_sha256": digest(receipt)})
    return receipt


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="action", required=True)
    for name in ("record", "lookup"):
        p = sub.add_parser(name)
        p.add_argument("--store", type=Path, required=True)
        p.add_argument("--repo", type=Path, required=True)
        p.add_argument("--sha", required=True)
        p.add_argument("--spec", action="append", required=True, metavar="ИМЯ=ФАЙЛ")
        p.add_argument("--input", action="append", default=[], metavar="ИМЯ=ФАЙЛ")
        p.add_argument("--profile", type=Path, required=True)
        p.add_argument("--env", action="append", default=[], metavar="ИМЯ")
        p.add_argument("--binary", required=True, metavar="ИМЯ")
        if name == "record":
            p.add_argument("--fresh", action="store_true", help="всегда выполнить независимый прогон")
        p.add_argument("argv", nargs=argparse.REMAINDER)
    a = parser.parse_args(argv)
    if a.argv[:1] == ["--"]:
        a.argv = a.argv[1:]
    if not a.argv or "{out}" not in a.argv:
        parser.error("передайте команду runner и отдельный аргумент {out}")
    if not a.binary or a.binary in (".", "..", "junit.xml") or Path(a.binary).name != a.binary:
        parser.error("--binary требует имя файла в каталоге выхода")
    a.repo, a.store = a.repo.resolve(), a.store.resolve()
    if a.store == a.repo or a.repo in a.store.parents:
        parser.error("поместите хранилище вне исходного репозитория")
    try:
        base_env = ("PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TZ")
        env = {k: os.environ[k] for k in (*base_env, *a.env) if k in os.environ}
        env.setdefault("PATH", os.defpath)
        inputs = request(a, env)
        key = hashlib.sha256(encoded(inputs)).hexdigest()
        entry = a.store / key
        if a.action == "record":
            entry.mkdir(parents=True, exist_ok=True, mode=0o700)
        if not entry.is_dir():
            print(json.dumps({"state": "miss", "key": key}))
            return 1
        # Одна команда на ключ; другие профили и SHA выполняются параллельно.
        with (entry / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX if a.action == "record" else fcntl.LOCK_SH)
            if request(a, env) != inputs:
                raise ValueError("входы изменились в ожидании блокировки")
            path = None if getattr(a, "fresh", False) else read_current(entry, inputs)
            state = "reused"
            if path is None:
                if a.action == "lookup":
                    print(json.dumps({"state": "miss", "key": key}))
                    return 1
                path = record(a, inputs, env, entry)
                state = "recorded"
            result = json.loads(path.read_bytes())
            print(json.dumps({"state": state, "key": key, "receipt": str(path), "junit": str(path.parent / "output/junit.xml"),
                              "binary": str(path.parent / "output" / a.binary), **result["artifacts"]}, ensure_ascii=False))
        return 0
    except (KeyError, TypeError, OSError, ValueError, ET.ParseError, subprocess.SubprocessError) as exc:
        print(f"STOP: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
