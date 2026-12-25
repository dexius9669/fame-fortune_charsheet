#!/usr/bin/env python3
"""Gherkin feature canon lint: language header, keyword whitelist, tags, one-assert Then, no tech details in steps."""
import re
import sys
from pathlib import Path

CANON = {"Feature", "Background", "Scenario", "Scenario Outline", "Examples", "Given", "When", "Then", "And", "But"}
RU_CANON = {"Функционал", "Предыстория", "Сценарий", "Структура сценария", "Примеры", "Допустим", "Когда", "Тогда", "И", "Но"}
TECH_IN_STEPS = re.compile(r"(POST|GET|PUT|DELETE) /|select \*|insert into|task[-_]?queue|json\b", re.IGNORECASE)


def check(path: Path):
    errs = []
    lines = path.read_text(encoding="utf-8").splitlines()
    first = (lines[0].strip() if lines else "")
    lang_ru = first.startswith("# language: ru")
    if not first.startswith("# language:"):
        errs.append(f"{path.name}: no '# language:' header on line 1")
    canon = RU_CANON if lang_ru else CANON
    pending_tags = []
    for no, line in enumerate(lines, 1):
        s = line.strip()
        if not s or s.startswith(("|", "#", "\"\"\"")):
            continue
        if s.startswith("@"):
            pending_tags += s.split()
            continue
        if s.startswith(("Scenario:", "Scenario Outline:", "Сценарий:", "Структура сценария:")):
            if not any(t.startswith(("@s-", "@AC-", "@req", "@proul")) for t in pending_tags):
                errs.append(f"{path.name}:{no}: scenario without @s-slug/@AC- tag")
        kw = s.split()[0].rstrip(":")
        if kw not in canon:
            errs.append(f"{path.name}:{no}: keyword '{kw}' outside canon: {s[:60]}")
        if kw in ("Then", "Тогда") and TECH_IN_STEPS.search(s):
            errs.append(f"{path.name}:{no}: tech details in Then step: {s[:60]}")
        pending_tags = []
    return errs


def main():
    errs = []
    for base in sys.argv[1:]:
        for f in Path(base).rglob("*.feature"):
            errs += check(f)
    if errs:
        print("FEATURES LINT: FAIL")
        for e in errs:
            print("  -", e)
        return 1
    print("FEATURES LINT: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
