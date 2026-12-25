#!/usr/bin/env python3
"""Зеркало knowledge/ для change, которые ещё живут в changes/: совпадает ли оно с экспортом.

    knowledge_mirror.py <мета-репозиторий> [--knowledge knowledge] [--base SHA]

Пока change лежит в changes/<id>/ (или changes/archive/<id>/), его копия knowledge/requirements/<id>/ пишется только
экспортёром. Гейт заново экспортирует такие change во временный каталог и сравнивает побайтно: лишний, недостающий или
изменённый файл — STOP. Каталоги knowledge/requirements/<id>/ без пары в changes/ не проверяются: это снимки архива
или change, созданные сразу в v4. knowledge/README.md тоже должен совпадать с текстом экспортёра.

С --base проверяются только зеркала, которых коснулся diff BASE...HEAD (правка, удаление, новый файл), и README.md,
если он в diff. Так MR команды, который меняет только changes/, гейт не затрагивает, а отставшее зеркало
пересобирает экспортёр отдельно: bash .sdlc/gates/run export_changes --meta . --out knowledge.

Код выхода: 0 — совпадает, 1 — расхождения, 2 — неверный вход.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import export_changes as E  # noqa: E402


def files(d: Path) -> dict[str, bytes]:
    return {p.relative_to(d).as_posix(): p.read_bytes() for p in sorted(d.rglob("*")) if p.is_file()}


def live_changes(meta: Path) -> dict[str, Path]:
    out: dict[str, Path] = {}
    changes = meta / "changes"
    for base in (changes, changes / "archive"):
        if not base.is_dir():
            continue
        for src in sorted(base.iterdir()):
            if src.is_dir() and src.name != "archive" and (src / "spec.yaml").is_file():
                out[src.name] = src
    return out


def touched(meta: Path, knowledge: Path, base: str) -> tuple[set[str], bool]:
    """Каталоги requirements/<id> и README.md, которых коснулся diff base...HEAD."""
    rel = knowledge.relative_to(meta).as_posix()
    r = subprocess.run(["git", "-C", str(meta), "diff", "--name-only", f"{base}...HEAD", "--", rel],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise ValueError(f"git diff {base}...HEAD: {r.stderr.strip()}")
    ids, readme = set(), False
    for line in r.stdout.splitlines():
        parts = line[len(rel) + 1:].split("/")
        if parts[0] == "requirements" and len(parts) > 2:
            ids.add(parts[1])
        elif parts == ["README.md"]:
            readme = True
    return ids, readme


def compare(meta: Path, knowledge: Path, only: set[str] | None = None, readme_check: bool = True) -> tuple[list[str], int, int]:
    live = live_changes(meta)
    if only is not None:
        live = {cid: src for cid, src in live.items() if cid in only}
    bad: list[str] = []
    req = knowledge / "requirements"
    with tempfile.TemporaryDirectory(prefix="knowledge-mirror-") as tmp:
        out = Path(tmp)
        report: dict = {"changes": {}}
        for cid, src in live.items():
            E.export_change(meta, meta, "HEAD", src, out, report, False)
        for cid in live:
            mirror = req / cid
            if not mirror.is_dir():
                bad.append(f"requirements/{cid}: зеркала нет, выполните экспорт")
                continue
            exp, got = files(out / "requirements" / cid), files(mirror)
            for rel in sorted(set(exp) | set(got)):
                if rel not in got:
                    bad.append(f"requirements/{cid}/{rel}: нет в knowledge")
                elif rel not in exp:
                    bad.append(f"requirements/{cid}/{rel}: лишний файл, экспортёр его не создаёт")
                elif exp[rel] != got[rel]:
                    bad.append(f"requirements/{cid}/{rel}: отличается от экспорта")
    readme = knowledge / "README.md"
    if readme_check and (not readme.is_file() or readme.read_text(encoding="utf-8") != E.README):
        bad.append("README.md: нет или отличается от текста экспортёра")
    own = [d.name for d in sorted(req.iterdir()) if d.is_dir() and d.name not in live_changes(meta)] if req.is_dir() else []
    return bad, len(live), len(own)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("meta", type=Path)
    ap.add_argument("--knowledge", default="knowledge")
    ap.add_argument("--base", help="проверять только зеркала, которых коснулся diff BASE...HEAD")
    a = ap.parse_args(argv)
    meta = a.meta.resolve()
    knowledge = meta / a.knowledge
    if not (meta / "changes").is_dir():
        print(f"knowledge_mirror: нет {meta / 'changes'}")
        return 2
    if not knowledge.is_dir():
        print(f"knowledge_mirror: нет {knowledge}")
        return 2
    only, readme_check = None, True
    if a.base:
        try:
            only, readme_check = touched(meta, knowledge, a.base)
        except ValueError as e:
            print(f"knowledge_mirror: {e}")
            return 2
    bad, live, only = compare(meta, knowledge, only, readme_check)
    print(f"knowledge_mirror: зеркал {live}, только в knowledge {only}")
    if bad:
        print("STOP: knowledge/ расходится с changes/. Зеркало правится только экспортёром:")
        for b in bad:
            print(f"  {b}")
        return 1
    print("knowledge_mirror: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
