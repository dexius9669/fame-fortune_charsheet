#!/usr/bin/env python3
"""Раскладка ядра у потребителя цела: файлы .sdlc/ и скиллы совпадают с манифестом, лишнего в .sdlc/ нет.

    layout_integrity.py check <repo>

`core/layout.py check` сверяет раскладку с core/, а у потребителя core/ нет; хук pre-commit проверяет только
файлы, изменённые в коммите, и его обходят `--no-verify`.
Гейт работает по одному .sdlc/manifest.json, без core/ и без сторонних пакетов:
- каждый управляемый файл на месте и его sha256 совпадает с манифестом — иначе ручная правка или удаление;
- core.digest манифеста пересчитывается из списка файлов — иначе манифест правили руками, а не layout.py render;
- в .sdlc/ нет файлов вне манифеста: подложенный гейт или схема выполнялись бы как часть ядра.
Чего гейт не видит: согласованную правку файла, его хэша и digest. От неё защищает сверка с core/ (`layout.py check`)
при обновлении раскладки.

Коды выхода: 0 — цела, 1 — расхождения, 2 — нет манифеста или он не читается.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

MANIFEST = ".sdlc/manifest.json"
SKIP = {"__pycache__", ".DS_Store"}


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def load(root: Path) -> dict:
    path = root / MANIFEST
    if not path.is_file():
        raise ValueError(f"нет {MANIFEST}: раскладка ядра не установлена (core/layout.py render)")
    try:
        m = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        raise ValueError(f"{MANIFEST} не разбирается: {e}") from e
    if not isinstance(m.get("files"), dict) or not m["files"]:
        raise ValueError(f"{MANIFEST}: нет списка управляемых файлов")
    return m


def errors(root: Path) -> list[str]:
    m = load(root)
    files: dict[str, str] = m["files"]
    out = []
    digest = (m.get("core") or {}).get("digest")
    if digest != sha(json.dumps(files, sort_keys=True).encode())[:16]:
        out.append(f"{MANIFEST}: core.digest не совпадает со списком файлов — манифест правили руками, а не layout.py render")
    for rel, want in sorted(files.items()):
        p = root / rel
        if ".." in Path(rel).parts or Path(rel).is_absolute():
            out.append(f"{rel}: путь вне репозитория в манифесте")
        elif not p.is_file():
            out.append(f"{rel}: отсутствует")
        elif sha(p.read_bytes()) != want:
            out.append(f"{rel}: изменён вручную — правьте core/ в шаблоне и запускайте layout.py render")
    managed = set(files) | {MANIFEST}
    for p in sorted((root / ".sdlc").rglob("*")):
        rel = p.relative_to(root).as_posix()
        if p.is_file() and not SKIP & set(p.parts) and p.suffix != ".pyc" and rel not in managed:
            out.append(f"{rel}: файл в .sdlc/ вне манифеста — ядро его не ставило")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("repo", type=Path)
    a = ap.parse_args(argv)
    try:
        errs = errors(a.repo.resolve())
        m = load(a.repo.resolve())
    except ValueError as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 2
    for e in errs:
        print(f"STOP: {e}")
    core = m.get("core") or {}
    print(f"layout_integrity: ядро {core.get('version')} ({core.get('digest')}), файлов {len(m['files'])} — "
          f"{'расхождений ' + str(len(errs)) if errs else 'цела'}")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
