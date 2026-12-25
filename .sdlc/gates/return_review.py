"""Диспетчер проверок исправленного возврата. План передаёт оператор вне рабочих копий ролей."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time

import check_receipt as receipts


class Invalid(ValueError):
    pass


def read_plan(path):
    raw = path.read_bytes()
    plan = json.loads(raw)
    if not isinstance(plan, dict):
        raise Invalid("план возврата должен быть объектом")
    for key in ("change", "service", "return_id", "reason"):
        if not isinstance(plan.get(key), str) or not plan[key].strip():
            raise Invalid(f"не заполнено поле {key}")
    for key in ("head", "target_sha", "rejected_sha", "spec_sha256"):
        size = 64 if key == "spec_sha256" else 40
        if not re.fullmatch(rf"[0-9a-f]{{{size}}}", str(plan.get(key, ""))):
            raise Invalid(f"требуется полный хеш {key}")
    return plan, hashlib.sha256(raw).hexdigest()


def review_scope(plan, repo):
    head, previous = plan["head"], plan["rejected_sha"]
    def full(why):
        return {"mode": "full", "why": why}
    if (plan.get("reviewed_target_sha") != plan["target_sha"]
            or plan.get("reviewed_spec_sha256") != plan["spec_sha256"]):
        return full("изменились или не зафиксированы база MR и снимок требований")
    paths = plan.get("review_paths")
    if not isinstance(paths, list) or not paths or not all(isinstance(p, str) for p in paths):
        return full("нет перечня путей исходного возврата")
    if head == previous:
        return full("новая ревизия исправления не предъявлена")
    if subprocess.run(["git", "-C", repo, "merge-base", "--is-ancestor", previous, head],
                      capture_output=True).returncode:
        return full("предыдущая проверенная ревизия не является предком исправления")
    raw = subprocess.check_output(["git", "-C", repo, "diff", "--no-ext-diff", "--no-renames",
                                   "--name-only", "-z", previous, head, "--"])
    changed = [p.decode("utf-8") for p in raw.split(b"\0") if p]
    if not changed or not set(changed) <= set(paths):
        return full("изменения отсутствуют или вышли за перечень путей возврата")
    return {"mode": "focused", "files": changed}


def absolute_file(value):
    p = Path(value)
    if not p.is_absolute() or not p.is_file():
        raise Invalid(f"нужен существующий файл с абсолютным путём: {p}")
    return str(p)


def archive_result(cfg, plan):
    """Перечитать уже полученные JUnit, бинарник и вывод обязательных команд по описи оператора."""
    path = Path(absolute_file(cfg["archive"]))
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != cfg["archive_sha256"]:
        raise Invalid("не совпала контрольная сумма описи")
    data = json.loads(raw)
    if any(data.get(k) != plan[k] for k in ("head", "target_sha", "spec_sha256", "service")):
        raise Invalid("опись относится к другой сборке или требованиям")
    if data["profile_sha256"] != receipts.digest(Path(absolute_file(cfg["profile"]))):
        raise Invalid("профиль архивной проверки изменился")

    def verified_file(item):
        file = Path(absolute_file(item["path"]))
        if receipts.digest(file) != item["sha256"]:
            raise Invalid(f"контрольная сумма файла проверки изменилась: {file.name}")
        return file

    junit = Path(absolute_file(data["junit"]["path"]))
    xml = junit.read_bytes()
    if hashlib.sha256(xml).hexdigest() != data["junit"]["sha256"]:
        raise Invalid("контрольная сумма JUnit изменилась")
    tests = receipts.junit_count(xml)
    binary = verified_file(data["binary"])
    if not binary.stat().st_size:
        raise Invalid("пустой бинарник")
    if not isinstance(cfg.get("required_commands"), list) or not cfg["required_commands"]:
        raise Invalid("укажите обязательные команды архивной проверки")
    for name in cfg["required_commands"]:
        command = data["commands"][name]
        if (type(command.get("exit_code")) is not int or command["exit_code"] != 0
                or not isinstance(command.get("argv"), list) or not command["argv"]
                or not all(isinstance(arg, str) for arg in command["argv"])):
            raise Invalid(f"нет успешного исхода обязательной команды {name}")
        verified_file(command["log"])
    return dict(state="archive_verified", tests=tests, receipt=str(path), junit=str(junit),
                binary=str(binary), receipt_sha256=cfg["archive_sha256"], junit_sha256=data["junit"]["sha256"],
                binary_sha256=data["binary"]["sha256"])


def execute(command, timeout):
    with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                          start_new_session=True) as proc:
        try:
            stdout, stderr = proc.communicate(timeout=timeout)
        except subprocess.TimeoutExpired:
            # Завершаем только группу этого запуска, включая потомков runner и ожидание слота.
            try:
                os.killpg(proc.pid, signal.SIGTERM)
                stdout, stderr = proc.communicate(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(proc.pid, signal.SIGKILL)
                stdout, stderr = proc.communicate()
            return subprocess.CompletedProcess(command, 124, stdout, "истёк бюджет ожидания и проверок")
        return subprocess.CompletedProcess(command, proc.returncode, stdout, stderr)


def prepare(plan, repo, spec, store, timeout=None):
    if timeout is not None and (not math.isfinite(timeout) or timeout <= 0):
        raise Invalid("бюджет ожидания и проверок должен быть положительным")
    deadline = None if timeout is None else time.monotonic() + timeout
    if plan["head"] == plan["rejected_sha"]:
        raise Invalid("предъявлена та же отклонённая ревизия")
    if receipts.digest(spec) != plan["spec_sha256"]:
        raise Invalid("текущий файл требований отличается от плана возврата")
    for key in ("head", "target_sha"):
        sha = plan[key]
        if receipts.git(repo, "rev-parse", "--verify", sha + "^{commit}") != sha:
            raise Invalid(f"недоступен {key} {sha}")
    scope = review_scope(plan, repo)
    suites = plan.get("checks")
    if not isinstance(suites, dict) or not suites:
        raise Invalid("не заявлено ни одной механической проверки")
    # База сравнения и сервис входят в ключ даже для команд, читающих их через профиль.
    binding = hashlib.sha256(receipts.encoded([plan[key] for key in ("service", "target_sha", "rejected_sha")])).hexdigest()
    commands = []
    for name, cfg in suites.items():
        if not isinstance(cfg, dict) or not name.strip():
            raise Invalid("некорректное описание проверки")
        if "archive" in cfg:
            if "argv" in cfg:
                raise Invalid(f"{name}: выберите выполнение или чтение архива")
            commands.append((name, None))
            continue
        argv = cfg.get("argv")
        if not isinstance(argv, list) or not argv or not all(isinstance(v, str) for v in argv) or "{out}" not in argv:
            raise Invalid(f"{name}: требуется argv проверяющего runner с отдельным аргументом {{out}}")
        env, inputs = cfg.get("env", []), cfg.get("inputs", {})
        if (not isinstance(inputs, dict) or not isinstance(env, list)
                or not all(isinstance(var, str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", var) for var in env)
                or not isinstance(cfg.get("fresh", False), bool)):
            raise Invalid(f"{name}: проверьте inputs, env и fresh")
        command = [sys.executable, str(Path(receipts.__file__)), "record", "--store", str(store / binding),
                   "--repo", str(repo), "--sha", plan["head"], "--spec", f"story={spec}",
                   "--profile", absolute_file(cfg["profile"]), "--binary", cfg["binary"]]
        for label, path in inputs.items():
            command.extend(["--input", f"{label}={absolute_file(path)}"])
        for var in env:
            command.extend(["--env", var])
        if cfg.get("fresh") is True:
            command.append("--fresh")
        revisions = {"{target}": plan["target_sha"], "{previous}": plan["rejected_sha"]}
        commands.append((name, command + ["--", *(revisions.get(arg, arg) for arg in argv)]))
    packet = {key: plan[key] for key in ("return_id", "change", "service", "reason", "rejected_sha",
                                           "head", "target_sha", "spec_sha256")}
    packet.update(scope=scope, checks={}, ready=False)
    for name, command in commands:
        start = time.monotonic()
        if command is None:
            try:
                check = archive_result(suites[name], plan)
            except (OSError, ValueError, TypeError, KeyError, receipts.ET.ParseError) as exc:
                packet["checks"][name] = dict(state="blocked", diagnostic=str(exc),
                                              elapsed_s=round(time.monotonic() - start, 3))
                return packet
            packet["checks"][name] = dict(check, elapsed_s=round(time.monotonic() - start, 3))
            continue
        run = execute(command, None if deadline is None else max(0, deadline - start))
        check = {"elapsed_s": round(time.monotonic() - start, 3), "exit_code": run.returncode}
        packet["checks"][name] = check
        if run.returncode:
            check.update(state="blocked", diagnostic=run.stderr.strip()[-1800:])
            return packet
        check.update(json.loads(run.stdout))
        raw = Path(check["receipt"]).read_bytes()
        check["receipt_sha256"] = hashlib.sha256(raw).hexdigest()
        verified = json.loads(raw)
        if verified["inputs"]["specs"]["story"] != plan["spec_sha256"]:
            raise Invalid("квитанция относится к другому снимку требований")
    if receipts.digest(spec) != plan["spec_sha256"]:
        raise Invalid("файл требований изменился во время проверок")
    packet["ready"] = True
    return packet


def brief(packet):
    if not packet["ready"]:
        raise Invalid("проверки возврата ещё не готовы")
    scope = packet["scope"]
    if scope["mode"] == "focused":
        instruction = ("Повторно проверь исходное замечание, весь diff от отклонённого SHA до исправления и "
                       "затронутые им критерии. Если затронуто новое поведение или прежнее покрытие неполно, "
                       "расширь проверку и запиши причину.")
    else:
        instruction = "Проведи полное ревью: " + scope["why"] + "."
    tests = ", ".join(f"{name}: {check['tests']} тестов ({check['state']})" for name, check in packet["checks"].items())
    return (f"Возврат {packet['return_id']} · {packet['service']} · {packet['reason']}\n"
            f"Проверяем {packet['rejected_sha']}..{packet['head']}, цель {packet['target_sha']}.\n"
            f"{instruction}\nДиспетчер проверил на предъявленных входах: {tests}. "
            "Используй результаты этих команд один раз. Самостоятельно оцени поведение и остальные "
            "обязательные критерии, зафиксируй источники и собственный вердикт.\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--repo", type=Path, required=True)
    parser.add_argument("--spec", type=Path, required=True)
    parser.add_argument("--store", type=Path, required=True)
    parser.add_argument("--timeout", type=float, help="общий бюджет ожидания и выполнения команд в секундах")
    args = parser.parse_args()
    try:
        plan, stamp = read_plan(args.plan)
        packet = prepare(plan, args.repo, args.spec.resolve(), args.store.resolve(), args.timeout)
        packet["plan_sha256"] = stamp
        if packet["ready"]:
            packet["brief"] = brief(packet)
        print(json.dumps(packet, ensure_ascii=False))
        return 0 if packet["ready"] else 1
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as exc:
        print(f"return_review: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
