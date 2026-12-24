#!/usr/bin/env python3
"""Проверка реестров репозитория знаний: registry.yaml, team.yaml и каталога catalog/.

    config_check.py <корень репозитория знаний> [--json]

Только чтение. Гейты читают эти файлы как есть: опечатка в реестре или в процедуре нарезки обнаруживается, когда по
ней уже действуют. Проверяется:
  registry.yaml       services — непустой словарь; вид сервиса — backend, frontend или external; local_path и repo,
                      если заданы, — строки; один репозиторий не записан за двумя сервисами; shared — словарь
  team.yaml           members — словарь; active — да или нет; roles — список строк. Роль, которой нет среди
                      ролей решающих в схеме ADR, — предупреждение: гейты ядра её не проверяют
  catalog/release/    service есть в registry.yaml; заполнены target и release_branch
  catalog/services/   service есть в registry.yaml; release и known_failures, если заданы, указывают на файлы
Файла нет — его проверка пропускается с сообщением. Код выхода: 0 — ошибок нет, 1 — есть ошибки, 2 — неверный вход.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import yaml

SCHEMAS = Path(__file__).resolve().parent.parent / "schemas"
KINDS = ("backend", "frontend", "external")


def load(path: Path, errors: list[str]):
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as e:
        errors.append(f"{path.name}: не читается как YAML: {str(e).splitlines()[0]}")
        return None


def decider_roles() -> set[str]:
    """Роли решающих людей из схемы ADR: их проверяют гейты ядра."""
    try:
        schema = json.loads((SCHEMAS / "decision-record.schema.json").read_text(encoding="utf-8"))
        return set(schema["properties"]["decider"]["enum"])
    except (OSError, KeyError, ValueError):
        return {"sa", "qa", "arch", "dev", "tl"}


def repo_identity(repo: str) -> str:
    return re.sub(r"^git@[^:]+:|^https?://[^/]+/", "", repo).removesuffix(".git").rstrip("/")


def check_registry(root: Path, errors: list[str], notes: list[str]) -> set[str] | None:
    p = root / "registry.yaml"
    if not p.is_file():
        notes.append("registry.yaml нет: проверка реестра сервисов пропущена")
        return None
    data = load(p, errors)
    if not isinstance(data, dict):
        errors.append("registry.yaml: ожидается словарь с разделом services")
        return None
    services = data.get("services")
    if not isinstance(services, dict) or not services:
        errors.append("registry.yaml: services — непустой словарь сервисов")
        return None
    shared = data.get("shared") or {}
    if not isinstance(shared, dict):
        errors.append("registry.yaml: shared — словарь")
        shared = {}
    owners: dict[str, str] = {}
    for name, entry in services.items():
        where = f"registry.yaml: services.{name}"
        if not isinstance(entry, dict):
            errors.append(f"{where}: ожидается словарь")
            continue
        if entry.get("kind") not in KINDS:
            errors.append(f"{where}.kind: один из {', '.join(KINDS)}, указано {entry.get('kind')!r}")
        for field in ("local_path", "repo"):
            if entry.get(field) is not None and not isinstance(entry[field], str):
                errors.append(f"{where}.{field}: строка")
        repo = entry.get("repo")
        if isinstance(repo, str) and repo:
            ident = repo_identity(repo)
            if ident in owners:
                errors.append(f"{where}.repo: репозиторий {ident} уже записан за сервисом {owners[ident]}")
            owners[ident] = name
    return set(services) | set(shared)


def check_team(root: Path, errors: list[str], notes: list[str], warnings: list[str]) -> None:
    p = root / "team.yaml"
    if not p.is_file():
        notes.append("team.yaml нет: проверка команды пропущена")
        return
    data = load(p, errors)
    members = (data or {}).get("members") if isinstance(data, dict) else None
    if not isinstance(members, dict):
        errors.append("team.yaml: members — словарь участников")
        return
    known = decider_roles()
    for login, m in members.items():
        where = f"team.yaml: members.{login}"
        if not isinstance(m, dict):
            errors.append(f"{where}: ожидается словарь")
            continue
        if not isinstance(m.get("active"), bool):
            errors.append(f"{where}.active: да или нет (true/false)")
        roles = m.get("roles")
        if not isinstance(roles, list) or not all(isinstance(r, str) for r in roles):
            errors.append(f"{where}.roles: список ролей")
        else:
            extra = sorted(set(roles) - known)
            if extra:
                warnings.append(f"{where}: роли {', '.join(extra)} гейты ядра не проверяют (решающие: {', '.join(sorted(known))})")


def check_catalog(root: Path, services: set[str] | None, errors: list[str], notes: list[str]) -> None:
    for sub, required in (("release", ("target", "release_branch")), ("services", ())):
        folder = root / "catalog" / sub
        files = sorted(folder.glob("*.yaml")) if folder.is_dir() else []
        if not files:
            notes.append(f"catalog/{sub}/ пуст или нет: проверка пропущена")
            continue
        for p in files:
            where = f"catalog/{sub}/{p.name}"
            data = load(p, errors)
            if not isinstance(data, dict):
                errors.append(f"{where}: ожидается словарь")
                continue
            svc = data.get("service")
            if not svc:
                errors.append(f"{where}: нет service")
            elif services is not None and svc not in services:
                errors.append(f"{where}: сервиса {svc} нет в registry.yaml")
            if svc and p.stem != svc:
                errors.append(f"{where}: имя файла не совпадает с service {svc}")
            for field in required:
                if not str(data.get(field) or "").strip():
                    errors.append(f"{where}: не заполнено {field}")
            for field in ("release", "known_failures"):
                ref = data.get(field)
                if isinstance(ref, str) and ref and not (root / ref).is_file():
                    errors.append(f"{where}.{field}: нет файла {ref}")


def run(root: Path) -> dict:
    errors, warnings, notes = [], [], []
    services = check_registry(root, errors, notes)
    check_team(root, errors, notes, warnings)
    check_catalog(root, services, errors, notes)
    return {"errors": errors, "warnings": warnings, "notes": notes}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("root", type=Path)
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if not a.root.is_dir():
        print(f"STOP: нет каталога {a.root}")
        return 2
    res = run(a.root.resolve())
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        for n in res["notes"]:
            print(" пропущено:", n)
        for w in res["warnings"]:
            print(" предупреждение:", w)
        if res["errors"]:
            print(f"config_check: ОШИБОК {len(res['errors'])}")
            for e in res["errors"]:
                print(" -", e)
        else:
            print("config_check: OK")
    return 1 if res["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
