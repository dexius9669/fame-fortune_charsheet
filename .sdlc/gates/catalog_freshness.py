#!/usr/bin/env python3
"""Снимки каталога контрактов совпадают с исходниками сервисов на их целевой ветке.

    catalog_freshness.py check <meta> [--service SVC …] [--json] [--strict]

Роли SA, ревьюеры и Verifier читают `catalog/contracts/<сервис>/` как вход. Каталог — снимок: 15.11.2026 OpenAPI
legal-accounts и legal-products в нём был от 12.10, после снимка в `docs/spec/openapi.yaml` на `origin/dev` вошло от
двух до четырёх коммитов на сервис (v3-section3-reanalysis-2026-11-14.md, К5 — факт из неактуального источника).
Сверка v3 (`./meta contracts --verify`) сравнивала снимок с его же CHECKSUM, а не с кодом.

Снимок — файл `<имя>.yaml|json` рядом с `<имя>.CHECKSUM` (для `openapi.yaml` — просто `CHECKSUM`). В CHECKSUM:
`sha256` снимка, `source` — путь исходника в репозитории сервиса, `repo` — сервис из `registry.yaml`, `commit` и `date`
снимка. Сервис ищется по `registry.services[repo].local_path`, целевая ветка — `catalog/release/<сервис>.yaml: target`,
для сервиса без процедуры (внешнего) — ветка по умолчанию его origin, иначе dev; сравнение идёт с `origin/<target>` локального репозитория сервиса (свежесть его — `git fetch`, гейт
сеть не трогает).
- снимок-копия (имя файла снимка совпадает с именем исходника): sha256 исходника на целевой ветке равен sha256 снимка;
- производный снимок (например, temporal-signals.yaml по Kotlin-интерфейсу): исходник не менялся на целевой ветке
  после `commit` снимка.

Итог по снимку: fresh, stale (с перечнем коммитов исходника после снимка) или unknown (нет чекаута, ветки, коммита
снимка или исходника) — unknown свежестью не считается. Проверка сама снимок не обновляет.

Коды выхода: 0 — проверено (с --strict: всё fresh), 1 — с --strict есть stale или unknown, 2 — неверный вход.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path

SHOWN = 10


class Stop(Exception):
    pass


def git(repo: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True)


def read_checksum(path: Path) -> dict:
    out = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        key, sep, value = line.partition("=")
        if sep and key.strip():
            out[key.strip()] = value.strip()
    return out


def snapshot_of(checksum: Path) -> Path | None:
    stem = checksum.name[:-len(".CHECKSUM")] if checksum.name.endswith(".CHECKSUM") else "openapi"
    for ext in (".yaml", ".yml", ".json"):
        p = checksum.parent / f"{stem}{ext}"
        if p.is_file():
            return p
    return None


def load_yaml(path: Path) -> dict:
    import yaml
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError) as e:
        raise Stop(f"{path} не прочитан: {e}") from None
    return data if isinstance(data, dict) else {}


def target_of(meta: Path, service: str, repo: Path) -> str:
    """Целевая ветка: процедура сервиса, иначе ветка по умолчанию его origin (внешний сервис), иначе dev."""
    proc = meta / "catalog" / "release" / f"{service}.yaml"
    if proc.is_file() and load_yaml(proc).get("target"):
        return str(load_yaml(proc)["target"])
    head = git(repo, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD")
    return head.stdout.decode().strip().removeprefix("origin/") if not head.returncode and head.stdout.strip() else "dev"


def check_one(meta: Path, checksum: Path, registry: dict) -> dict:
    meta_rel = checksum.relative_to(meta).as_posix()
    c = read_checksum(checksum)
    snap = snapshot_of(checksum)
    row = {"checksum": meta_rel, "service": c.get("repo"), "source": c.get("source"), "date": c.get("date"),
           "snapshot_commit": c.get("commit"), "state": "unknown", "why": "", "commits": []}

    def unknown(why: str) -> dict:
        row["why"] = why
        return row

    if not (c.get("repo") and c.get("source") and c.get("sha256")):
        return unknown("в CHECKSUM нет repo, source или sha256")
    if snap is None:
        return unknown("нет файла снимка рядом с CHECKSUM")
    if hashlib.sha256(snap.read_bytes()).hexdigest() != c["sha256"]:
        return unknown(f"снимок {snap.name} не совпадает со своим CHECKSUM: правлен руками")
    entry = (registry.get("services") or {}).get(c["repo"]) or {}
    local = entry.get("local_path")
    if not local:
        return unknown(f"сервиса {c['repo']} нет в registry.yaml или у него нет local_path")
    repo = (meta / local).resolve()
    if not (repo / ".git").exists():
        return unknown(f"нет чекаута {local}")
    target = target_of(meta, c["repo"], repo)
    ref = f"origin/{target}"
    row["target"] = ref
    if git(repo, "rev-parse", "--verify", "-q", f"{ref}^{{commit}}").returncode:
        return unknown(f"в {local} нет {ref}: git fetch")
    shown = git(repo, "show", f"{ref}:{c['source']}")
    if shown.returncode:
        return unknown(f"на {ref} нет {c['source']}")
    since = []
    if c.get("commit") and not git(repo, "cat-file", "-e", f"{c['commit']}^{{commit}}").returncode:
        log = git(repo, "log", "--format=%h %ad %s", "--date=short", f"{c['commit']}..{ref}", "--", c["source"])
        since = [line for line in log.stdout.decode("utf-8", "replace").splitlines() if line]
        known_commit = True
    else:
        known_commit = False
    row["commits"] = since
    copy = Path(c["source"]).name == snap.name
    if copy:
        fresh = hashlib.sha256(shown.stdout).hexdigest() == c["sha256"]
        row["state"] = "fresh" if fresh else "stale"
        row["why"] = "совпадает с целевой веткой" if fresh else (
            f"исходник на {ref} отличается от снимка" + (f": после снимка {len(since)} коммитов" if since else
                                                         "" if known_commit else " (коммита снимка нет в репозитории)"))
        return row
    if not known_commit:
        return unknown(f"производный снимок: коммита снимка {str(c.get('commit'))[:12] or '—'} нет в {local}, сверить нельзя")
    row["state"] = "stale" if since else "fresh"
    row["why"] = f"исходник менялся на {ref} после снимка: {len(since)} коммитов" if since else "исходник не менялся после снимка"
    return row


def check(meta: Path, services: set[str] | None = None) -> list[dict]:
    reg_path = meta / "registry.yaml"
    if not reg_path.is_file():
        raise Stop(f"нет {reg_path}")
    registry = load_yaml(reg_path)
    root = meta / "catalog" / "contracts"
    rows = []
    for checksum in sorted(root.glob("*/*CHECKSUM")) if root.is_dir() else []:
        if checksum.name != "CHECKSUM" and not checksum.name.endswith(".CHECKSUM"):
            continue
        if services and read_checksum(checksum).get("repo") not in services:
            continue
        rows.append(check_one(meta, checksum, registry))
    return rows


def render(rows: list[dict]) -> list[str]:
    label = {"fresh": "свежий", "stale": "устарел", "unknown": "не проверен"}
    out = []
    for r in rows:
        out.append(f"{label[r['state']]}: {r['checksum']} ({r['service']}, снимок {r.get('date') or '?'}) — {r['why']}")
        out += [f"    {line}" for line in r["commits"][:SHOWN]]
        if len(r["commits"]) > SHOWN:
            out.append(f"    … и ещё {len(r['commits']) - SHOWN}")
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("check")
    c.add_argument("meta", type=Path, help="корень репозитория знаний (registry.yaml, catalog/)")
    c.add_argument("--service", action="append", help="только снимки этого сервиса; можно несколько")
    c.add_argument("--json", action="store_true")
    c.add_argument("--strict", action="store_true", help="код 1, если есть устаревшие или непроверенные снимки")
    a = ap.parse_args(argv)
    try:
        rows = check(a.meta.resolve(), set(a.service) if a.service else None)
    except Stop as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 2
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
    else:
        for line in render(rows):
            print(line)
        counts = {s: sum(r["state"] == s for r in rows) for s in ("fresh", "stale", "unknown")}
        print(f"catalog_freshness: снимков {len(rows)}, свежих {counts['fresh']}, устаревших {counts['stale']}, "
              f"не проверено {counts['unknown']}")
    bad = any(r["state"] != "fresh" for r in rows)
    return 1 if a.strict and bad else 0


if __name__ == "__main__":
    sys.exit(main())
