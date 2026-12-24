#!/usr/bin/env python3
"""Гейт: каждый AC среза проверен тестом, который реально выполнился и прошёл.

    traceability.py <service-root> [--slice <id>/<phase> ...] [--tests DIR ...]
                    [--junit PATH ...] [--commit SHA] [--record <knowledge>] [--service NAME]

Шаг 1: тег @ac-* привязывается к конкретному тесту (см. testbind.py).
Шаг 2: этот тест ищется в JUnit XML из --junit (файл или каталог).

Статусы AC: passed, failed, not-executed (тест есть, в отчётах нет или пропущен), unbound (теста нет);
bound — тест найден, отчётов не передали. Параметризованный тест Gradle пишет как «[1] аргумент», без имени
метода, поэтому сопоставляется по классу: pass только если прошли все такие случаи класса.
Выход 0 только если все AC passed. Без --junit выполнение неизвестно: выход 1, а outcome события — unknown.
--record пишет gate-result. Для pass нужен --commit: SHA, на котором собраны отчёты; в git-репозитории
он сверяется с HEAD. Что отчёты получены именно с этого SHA, гейт доказать не может: это отвечает CI.
Событие получает refs.service: сервис записи status.slices с тем же CHECKSUM среза. Для change нескольких
сервисов переход in-test смотрит последний результат по каждому сервису отдельно.
Тег в тесте без AC в срезе — только предупреждение: каталог может покрывать другие срезы.
"""
from __future__ import annotations

import argparse
import hashlib
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change  # noqa: E402
from slice import verify  # noqa: E402
from testbind import TAG, TestRef, bindings  # noqa: E402

TEST_DIRS = ("src/test", "src/bdd", "src/integrationTest", "tests", "tests_py", "test", "e2e", "features")
SUFFIXES = {".kt", ".kts", ".java", ".groovy", ".go", ".py", ".feature"}
SKIP_DIRS = {".git", "node_modules", "build", "target", "dist", ".gradle", ".venv", "__pycache__", ".spec"}


class Stop(Exception):
    pass


def scan_tests(roots: list[Path]) -> dict[str, set[TestRef]]:
    hits: dict[str, set[TestRef]] = {}
    for root in roots:
        for p in sorted(root.rglob("*")) if root.is_dir() else []:
            if not p.is_file() or p.suffix not in SUFFIXES or SKIP_DIRS & set(p.relative_to(root).parts):
                continue
            if p.suffix == ".go" and not p.name.endswith("_test.go"):
                continue
            try:
                text = p.read_text(encoding="utf-8")
            except (UnicodeDecodeError, OSError):
                continue
            for tag, refs in bindings(p, text).items():
                hits.setdefault(tag, set()).update(refs)
    return hits


def read_junit(paths: list[Path]) -> tuple[list[dict], str]:
    files: list[Path] = []
    for p in paths:
        if p.is_dir():
            files += sorted(p.rglob("*.xml"))
        elif p.is_file():
            files.append(p)
        else:
            raise Stop(f"нет отчёта {p}")
    if not files:
        raise Stop("в --junit нет XML-файлов")
    cases, digest = [], hashlib.sha256()
    for f in files:
        raw = f.read_bytes()
        digest.update(raw)
        try:
            root = ET.fromstring(raw)
        except ET.ParseError as e:
            raise Stop(f"{f}: не JUnit XML: {e}") from None
        for c in root.iter("testcase"):
            state = "failed" if c.find("failure") is not None or c.find("error") is not None else \
                "skipped" if c.find("skipped") is not None else "passed"
            cases.append({"name": c.get("name") or "", "classname": c.get("classname") or "", "state": state})
    if not cases:
        raise Stop("в отчётах нет ни одного testcase: тесты не выполнялись")
    return cases, digest.hexdigest()


def _base(name: str) -> str:
    return name.split("(")[0].split("[")[0].strip()


def matches(ref: TestRef, case: dict) -> bool:
    if Path(ref.file).suffix == ".go":
        package = case["classname"]
        same_package = ref.klass == package if ref.go_module_known else ref.klass == package.rsplit("/", 1)[-1]
        return bool(ref.klass and same_package) and case["name"] in ref.names
    parts = case["classname"].replace("$", ".").split(".")
    # pytest пишет модуль и, если есть, класс; Gradle — полный класс; Go — пакет.
    if ref.klass not in parts and Path(ref.file).stem not in parts:
        if not Path(ref.file).suffix == ".feature":
            return False
    if ref.parameterized and case["name"].startswith("["):
        return True
    return _base(case["name"]) in {_base(n) for n in ref.names} or case["name"] in ref.names


def ac_status(tag: str, refs: set[TestRef], cases: list[dict] | None) -> tuple[str, list[str]]:
    if not refs and not (cases and any(TAG_IN(tag, c["name"]) for c in cases)):
        return "unbound", []
    if cases is None:
        return "bound", [f"{r.klass}.{r.names[0]}" for r in sorted(refs, key=str)]
    hit = [c for c in cases if TAG_IN(tag, c["name"]) or any(matches(r, c) for r in refs)]
    tests = sorted({f"{c['classname']}.{c['name']}" for c in hit}) or [f"{r.klass}.{r.names[0]}" for r in sorted(refs, key=str)]
    if any(c["state"] == "failed" for c in hit):
        return "failed", tests
    return ("passed" if any(c["state"] == "passed" for c in hit) else "not-executed"), tests


def TAG_IN(tag: str, name: str) -> bool:
    return tag in TAG.findall(name)


def slice_tags(spec_path: Path) -> tuple[dict[str, str], list[str]]:
    spec = yaml.safe_load(spec_path.read_text(encoding="utf-8")) or {}
    tags, without = {}, []
    for story in spec.get("stories") or []:
        ac = story.get("acceptance") or []
        if not ac:
            without.append(story.get("id", "?"))
        for item in ac:
            tags[item["tag"]] = story.get("id", "?")
    return tags, without


def slice_services(ch: Change, key: str, checksum: str) -> set[str]:
    """Сервисы среза: записи status.slices той же фазы с тем же CHECKSUM (срез строит slice build для сервиса)."""
    if not ch.exists():
        return set()
    phase = key.split("/", 1)[1] if "/" in key else None
    return {s.get("service") for s in ch.status().get("slices") or []
            if s.get("phase") == phase and str(s.get("checksum") or "") == checksum}


def check_commit(root: Path, commit: str) -> None:
    r = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True)
    if r.returncode == 0 and not r.stdout.strip().startswith(commit):
        raise Stop(f"--commit {commit[:12]} не совпадает с HEAD {r.stdout.strip()[:12]}")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("service_root", type=Path)
    ap.add_argument("--slice", action="append", default=[], dest="slices")
    ap.add_argument("--tests", action="append", default=[], type=Path)
    ap.add_argument("--junit", action="append", default=[], type=Path)
    ap.add_argument("--commit")
    ap.add_argument("--record", type=Path, help="каталог knowledge: записать gate-result")
    ap.add_argument("--service", help="сервис среза, если срезы нескольких сервисов совпадают; иначе определяется по CHECKSUM")
    a = ap.parse_args(argv)
    root = a.service_root.resolve()
    base = root / ".spec"
    keys = a.slices or sorted(str(p.relative_to(base)) for c in (base.iterdir() if base.is_dir() else []) if c.is_dir() for p in c.iterdir() if p.is_dir())
    try:
        if not keys:
            raise Stop(f"в {root} нет срезов .spec/<id>/<phase>/")
        damaged = verify(root, keys)
        if damaged:
            raise Stop("срез повреждён:\n - " + "\n - ".join(damaged))
        roots = [t.resolve() for t in a.tests] or [root / d for d in TEST_DIRS if (root / d).is_dir()]
        if not roots:
            raise Stop(f"каталогов тестов нет; укажите --tests (искали: {', '.join(TEST_DIRS)})")
        if a.commit:
            check_commit(root, a.commit)
        cases, digest = read_junit(a.junit) if a.junit else (None, None)
    except Stop as e:
        print(f"STOP: {e}")
        return 1
    hits = scan_tests(roots)
    rc, known = 0, set()
    for key in keys:
        tags, without = slice_tags(base / key / "spec.yaml")
        known |= set(tags)
        result = {t: ac_status(t, hits.get(t, set()), cases) for t in tags}
        count = {s: sum(v[0] == s for v in result.values()) for s in ("passed", "failed", "not-executed", "unbound", "bound")}
        all_passed = bool(tags) and count["passed"] == len(tags)
        print(f"{key}: AC {len(tags)}, passed {count['passed']}, failed {count['failed']}, not-executed {count['not-executed']}, unbound {count['unbound']}"
              + ("" if cases is not None else f", bound {count['bound']} [нет --junit: выполнение неизвестно]"))
        for t, (state, tests) in sorted(result.items()):
            if state != "passed":
                print(f" - {t} (story {tags[t]}): {state}" + (f": {tests[0]}" + (f" и ещё {len(tests) - 1}" if len(tests) > 1 else "") if tests else ""))
        for s in without:
            print(f" - предупреждение: story {s} без acceptance")
        if not tags:
            print(" - в срезе нет ни одного @ac-* тега: трассировка невозможна")
        verified = cases is not None and bool(a.commit)
        outcome = "unknown" if cases is None or (all_passed and not verified) else ("pass" if all_passed else "fail")
        if all_passed and cases is not None and not a.commit:
            print(" - все AC прошли, но без --commit результат не привязан к SHA")
        rc = rc or (0 if all_passed else 1)
        if a.record:
            ch = Change(a.record, key.split("/", 1)[0])
            hashes = {"spec_sha256": ch.spec_sha256()} if ch.exists() else {}
            checksum = (base / key / "CHECKSUM").read_text(encoding="utf-8").strip()
            hashes["slice_checksum"] = checksum
            found = slice_services(ch, key, checksum)
            service = a.service if a.service in found else (next(iter(found)) if len(found) == 1 and not a.service else None)
            if a.service and found and a.service not in found:
                print(f"STOP: срез {key} записан в status.slices для {', '.join(sorted(found))}, а не для {a.service}")
                return 1
            if service is None:
                print(" - предупреждение: результат не привязан к сервису: "
                      + ("CHECKSUM среза не найден в status.slices (срез устарел?)" if not found
                         else f"срез совпадает у {', '.join(sorted(found))}, укажите --service"))
            if a.commit:
                hashes["producer_commit"] = a.commit
            if digest:
                hashes["artifact_sha256"] = digest
            ch.append_event({"event_id": ch.next_event_id("gate-result"), "kind": "gate-result", "gate_id": "traceability",
                             "outcome": outcome, "actor": {"role": "system", "agent": True},
                             "refs": {"slice": key, **({"service": service} if service else {}), "total": len(tags), **{k.replace("-", "_"): v for k, v in count.items()},
                                      "not_passed": sorted(t for t, v in result.items() if v[0] != "passed")},
                             "hashes": hashes or None, "source": "gates/traceability"})
    orphans = sorted(set(hits) - known)
    if orphans:
        print(f"предупреждение: {len(orphans)} тегов в тестах не относятся к проверенным срезам")
    return rc


if __name__ == "__main__":
    sys.exit(main())
