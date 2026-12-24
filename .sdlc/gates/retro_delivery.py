#!/usr/bin/env python3
"""Ретроспектива доставлена: предложения с адресом «каталог сервиса» записаны в каталог.

    retro_delivery.py check <knowledge> <id>

В v3 рабочие правила записывались в память change и общий файл памяти, а не туда, где их читает роль: «Gradle на
JDK 21», нормы CI, план валидации после выкладки существовали только как запись памяти одного change и потерялись
при переходе на v4 (отчёт v3-migration-gaps-2026-11-13.md, раздел 5). Навык retro велит доставлять операционный факт
сервиса в catalog/services/<сервис>.yaml; гейт проверяет это при переходе в archived:
- notes/retro.md содержит таблицу предложений (колонки «Доказательство» и «Куда доставить») или «Предложений нет»;
- у каждой строки есть доказательство, а адрес — гейт, схема, скилл, каталог сервиса или память;
- строка с адресом «каталог» называет файл catalog/services/<сервис>.yaml, файл есть рядом с knowledge/ и ссылается
  на этот change (id change в источнике факта).
Гейты, схемы и скиллы меняет человек отдельным change: их доставку гейт не проверяет.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change  # noqa: E402

GATE = "retro-delivery"
ADDRESSES = ("гейт", "схем", "скилл", "навык", "каталог", "памят")
CATALOG = re.compile(r"catalog/services/([a-z0-9][a-z0-9-]*)\.yaml")
NONE = "предложений нет"


def cells(line: str) -> list[str]:
    return [c.strip() for c in line.strip().strip("|").split("|")]


def rows(text: str) -> tuple[list[str], list[list[str]]]:
    """Шапка и строки первой таблицы, где есть колонка «Куда доставить»."""
    lines = text.splitlines()
    for i, line in enumerate(lines):
        if line.lstrip().startswith("|") and "куда доставить" in line.lower():
            head = [c.lower() for c in cells(line)]
            body = []
            for row in lines[i + 2:]:
                if not row.lstrip().startswith("|"):
                    break
                body.append(cells(row))
            return head, body
    return [], []


def column(head: list[str], word: str) -> int | None:
    return next((i for i, h in enumerate(head) if word in h), None)


def errors(ch: Change) -> list[str]:
    retro = ch.dir / "notes" / "retro.md"
    if not retro.is_file():
        return [f"нет requirements/{ch.id}/notes/retro.md"]
    text = retro.read_text(encoding="utf-8")
    head, body = rows(text)
    if not body:
        return [] if NONE in text.lower() else [
            "notes/retro.md: нет таблицы предложений с колонкой «Куда доставить» и нет строки «Предложений нет» с причиной"]
    where, proof = column(head, "куда доставить"), column(head, "доказательств")
    if proof is None:
        return ["notes/retro.md: в таблице предложений нет колонки «Доказательство»"]
    root = ch.knowledge.parent
    out = []
    for n, row in enumerate(body, 1):
        row = row + [""] * (len(head) - len(row))
        label = f"retro.md, предложение {row[0] or n}"
        if not row[proof]:
            out.append(f"{label}: нет доказательства (событие, ADR или файл:строка)")
        address = row[where].lower()
        if not any(a in address for a in ADDRESSES):
            out.append(f"{label}: адрес «{row[where]}» — не гейт, схема, скилл, каталог сервиса или память")
            continue
        if "каталог" not in address:
            continue
        files = sorted(set(CATALOG.findall(" ".join(row))))
        if not files:
            out.append(f"{label}: адрес «каталог», но не назван файл catalog/services/<сервис>.yaml")
            continue
        for svc in files:
            path = root / "catalog" / "services" / f"{svc}.yaml"
            if not path.is_file():
                out.append(f"{label}: нет файла catalog/services/{svc}.yaml")
            elif ch.id not in path.read_text(encoding="utf-8"):
                out.append(f"{label}: в catalog/services/{svc}.yaml нет факта со ссылкой на {ch.id}: "
                           "запишите факт с источником (id change, событие или MR) — без этого урок останется в памяти change")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("knowledge", type=Path)
    c.add_argument("id")
    a = ap.parse_args(argv)
    ch = Change(a.knowledge, a.id)
    if not ch.exists():
        print(f"STOP: change {a.id} не найден", file=sys.stderr)
        return 2
    errs = errors(ch)
    for e in errs:
        print(f"STOP: {e}")
    print(f"retro_delivery: {a.id} — {'fail' if errs else 'pass'}")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
