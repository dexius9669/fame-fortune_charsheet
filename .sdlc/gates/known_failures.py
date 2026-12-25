#!/usr/bin/env python3
"""Известные падения тестов сервиса: то, что падает и на базовой ветке, отделено от того, что сломала правка.

    known_failures.py record --junit DIR [--junit DIR ...] --list FILE --service SVC --root REPO --commit SHA [--reason TEXT]
    known_failures.py check  --junit DIR [--junit DIR ...] --list FILE

Список лежит в мета-репозитории: catalog/known-failures/<сервис>.yaml. record снимается с прогона на базовой ветке
(--root и --commit сверяются с HEAD рабочей копии): список становится ровно набором упавших тестов, причины прежних
записей сохраняются, новой нужна --reason. check сверяет прогон проверяемой ветки: падение, которого нет в списке, —
новое (код 1, находка); известное падение по-прежнему падает — норма; известное прошло — его стоит убрать из списка
повторным record на базе.
"""
from __future__ import annotations

import argparse
import datetime as dt
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from traceability import Stop, check_commit, read_junit  # noqa: E402


def test_id(case: dict) -> str:
    return f"{case['classname']}.{case['name']}"


def load(path: Path) -> dict:
    if not path.is_file():
        return {"failures": []}
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    if not isinstance(data.get("failures", []), list):
        raise Stop(f"{path}: failures должен быть списком")
    return data


def record(junit: list[Path], path: Path, service: str, root: Path, commit: str, reason: str | None) -> dict:
    check_commit(root, commit)
    cases, _ = read_junit(junit)
    failed = sorted({test_id(c) for c in cases if c["state"] == "failed"})
    old = {f.get("test"): f for f in load(path).get("failures") or []}
    new = [t for t in failed if t not in old]
    if new and not reason:
        raise Stop("новые известные падения без причины: укажите --reason\n  " + "\n  ".join(new))
    today = dt.date.today().isoformat()
    data = {"service": service, "checked": {"commit": commit, "date": today, "tests": len(cases)},
            "failures": [old.get(t) or {"test": t, "reason": reason, "since": today} for t in failed]}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=200), encoding="utf-8")
    return {"failed": failed, "added": new, "removed": sorted(set(old) - set(failed))}


def check(junit: list[Path], path: Path) -> dict:
    if not path.is_file():
        raise Stop(f"нет списка {path}: снимите его на базовой ветке командой record")
    known = {f.get("test") for f in load(path).get("failures") or []}
    cases, _ = read_junit(junit)
    state: dict[str, str] = {}
    for c in cases:  # повтор теста в нескольких отчётах: упавший хоть раз считается упавшим
        tid = test_id(c)
        if state.get(tid) != "failed":
            state[tid] = c["state"]
    failed = {t for t, s in state.items() if s == "failed"}
    return {"new": sorted(failed - known), "known": sorted(failed & known),
            "fixed": sorted(t for t in known if state.get(t) == "passed"), "total": len(state)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("record", "check"):
        p = sub.add_parser(name)
        p.add_argument("--junit", action="append", type=Path, required=True)
        p.add_argument("--list", type=Path, required=True)
        if name == "record":
            p.add_argument("--service", required=True)
            p.add_argument("--root", type=Path, required=True)
            p.add_argument("--commit", required=True)
            p.add_argument("--reason")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "record":
            r = record(a.junit, a.list, a.service, a.root, a.commit, a.reason)
            print(f"known_failures: {a.list}: {len(r['failed'])} известных падений на {a.commit[:12]}"
                  + (f", добавлено {len(r['added'])}" if r["added"] else "") + (f", убрано {len(r['removed'])}" if r["removed"] else ""))
            return 0
        r = check(a.junit, a.list)
    except Stop as s:
        print(f"STOP: {s}")
        return 2
    print(f"known_failures: тестов {r['total']}, известных падений {len(r['known'])}, новых {len(r['new'])}")
    for t in r["fixed"]:
        print(f"  прошёл, хотя в списке: {t} — уберите повторным record на базе")
    if r["new"]:
        print("STOP: новые падения, их нет на базе:")
        for t in r["new"]:
            print(f"  {t}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
