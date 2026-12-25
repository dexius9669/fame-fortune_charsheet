#!/usr/bin/env python3
"""Проверка того, что уйдёт в коммит: содержимое индекса, а не рабочего дерева.

    precommit.py [--repo PATH]              проверить индекс (для хука)
    precommit.py [--repo PATH] --base REF   проверить коммиты REF...HEAD (для CI, те же правила)

Правила срабатывают только на затронутые файлы:
  .spec/<id>/<phase>/       CHECKSUM равен sha256(spec.yaml), поддерживается усечённый хэш v3
  **/requirements/<id>/     схемы spec, status, events, decisions
                            events.jsonl только дописывается, удалять нельзя
                            смена статуса сопровождается новым событием status-transition
                            кроме зеркал change v3 (есть changes/<id>): их журнал и статус пересобирает экспортёр,
                            совпадение с экспортом проверяет knowledge_mirror
  управляемые файлы         то, что есть в .sdlc/manifest.json, правится только через layout.py
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path

import jsonschema
import yaml

GATES = Path(__file__).resolve().parent
sys.path.insert(0, str(GATES))
from changelib import FM, INTAKE, SEED_OPTIONAL, jsonable  # noqa: E402

SCHEMAS = GATES.parent / "schemas"
REQ = re.compile(r"(?:^|.*/)requirements/([a-z0-9][a-z0-9-]*)/(spec\.yaml|status\.yaml|events\.jsonl|decisions/[^/]+\.md)$")
SLICE = re.compile(r"(?:^|.*/)\.spec/[^/]+/[^/]+/(spec\.yaml|CHECKSUM)$")


class Repo:
    def __init__(self, path: Path, base: str | None):
        self.path, self.base = path, base

    def git(self, *args: str, check: bool = True) -> bytes:
        r = subprocess.run(["git", "-C", str(self.path), *args], capture_output=True)
        if check and r.returncode:
            raise SystemExit(f"STOP: git {' '.join(args)}: {r.stderr.decode(errors='replace').strip()}")
        return r.stdout

    def changed(self) -> list[tuple[str, str]]:
        spec = ["diff", "--name-status", "-z", "--no-renames"]
        out = self.git(*spec, f"{self.base}...HEAD") if self.base else self.git(*spec, "--cached")
        parts = out.decode().split("\0")
        return [(parts[i + 1], parts[i]) for i in range(0, len(parts) - 1, 2)]

    def new(self, path: str) -> bytes | None:
        rev = f"HEAD:{path}" if self.base else f":{path}"
        r = subprocess.run(["git", "-C", str(self.path), "show", rev], capture_output=True)
        return r.stdout if r.returncode == 0 else None

    def exists(self, path: str) -> bool:
        rev = f"HEAD:{path}" if self.base else f":{path}"
        return subprocess.run(["git", "-C", str(self.path), "cat-file", "-e", rev], capture_output=True).returncode == 0

    def old(self, path: str) -> bytes | None:
        if self.base:
            mb = self.git("merge-base", self.base, "HEAD").decode().strip()
            rev = f"{mb}:{path}"
        else:
            rev = f"HEAD:{path}"
        r = subprocess.run(["git", "-C", str(self.path), "show", rev], capture_output=True)
        return r.stdout if r.returncode == 0 else None


def validate(schema: str, data, where: str, errors: list[str]) -> None:
    v = jsonschema.Draft7Validator(json.loads((SCHEMAS / f"{schema}.schema.json").read_text(encoding="utf-8")))
    for e in sorted(v.iter_errors(data), key=lambda e: list(e.path)):
        errors.append(f"{where}: {'/'.join(map(str, e.path)) or '<root>'}: {e.message[:140]}")


def parse_events(raw: bytes, where: str, errors: list[str]) -> list[dict]:
    out = []
    for i, line in enumerate(raw.decode("utf-8", errors="replace").splitlines(), 1):
        if line.strip():
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError as e:
                errors.append(f"{where}:{i}: не JSON: {e}")
    return out


def load(raw: bytes, where: str, errors: list[str]):
    try:
        return jsonable(yaml.safe_load(raw) or {})
    except yaml.YAMLError as e:
        errors.append(f"{where}: не YAML: {str(e)[:120]}")
        return None


def is_mirror(repo: Repo, path: str) -> bool:
    """Зеркало change v3: рядом с каталогом знаний есть changes/<id> (или в архиве). Журнал и статус зеркала пересобирает
    экспортёр целиком — когда в v3 появляется история статуса, события строятся по ней, а не по git-логу (15.11.2026),
    поэтому правила «только дописывается» к нему неприменимы; совпадение с экспортом проверяет knowledge_mirror."""
    cid = REQ.match(path).group(1)
    knowledge = path[: path.rindex(f"requirements/{cid}/")].rstrip("/")
    root = knowledge.rsplit("/", 1)[0] + "/" if "/" in knowledge else ""
    return any(repo.exists(f"{root}changes/{sub}{cid}/spec.yaml") for sub in ("", "archive/"))


def is_seed(repo: Repo, path: str, spec) -> bool:
    """Заготовка change в проверяемом состоянии (changelib.Change.is_seed): стадия draft, есть пакет входа, story нет."""
    folder = path.rsplit("/", 1)[0]
    if not isinstance(spec, dict) or spec.get("stories") or not repo.exists(f"{folder}/{INTAKE}"):
        return False
    raw = repo.new(f"{folder}/status.yaml")
    status = yaml.safe_load(raw.decode("utf-8", errors="replace")) if raw else {}
    return (status if isinstance(status, dict) else {}).get("status", "draft") == "draft"


def check_requirements(repo: Repo, path: str, status: str, errors: list[str]) -> None:
    kind = REQ.match(path).group(2)
    new, old = repo.new(path), repo.old(path)
    mirror = kind in ("events.jsonl", "status.yaml") and is_mirror(repo, path)
    if kind == "events.jsonl":
        if status == "D" or new is None:
            errors.append(f"{path}: журнал нельзя удалять")
            return
        if mirror:
            for e in parse_events(new, path, errors):
                validate("evidence-event", e, f"{path}: {e.get('event_id', '?')}", errors)
            return
        if old is not None and not new.startswith(old):
            errors.append(f"{path}: журнал только дописывается, существующие строки изменены")
        added = new[len(old):] if old is not None and new.startswith(old) else new
        for e in parse_events(added, path, errors):
            validate("evidence-event", e, f"{path}: {e.get('event_id', '?')}", errors)
        return
    if status == "D" or new is None:
        return
    if kind == "spec.yaml":
        data = load(new, path, errors)
        if data is not None:
            found: list[str] = []
            validate("requirement-package", data, path, found)
            if is_seed(repo, path, data):  # заготовка change: why и stories напишет SA по пакету входа
                found = [e for e in found if not any(e.endswith(f"<root>: '{k}' is a required property") for k in SEED_OPTIONAL)]
            errors += found
    elif kind == "status.yaml":
        data = load(new, path, errors)
        if data is None:
            return
        validate("status", data, path, errors)
        before = load(old, path, errors) if old else None
        if before and before.get("status") != data.get("status") and not mirror:
            events_path = path.rsplit("/", 1)[0] + "/events.jsonl"
            enew, eold = repo.new(events_path) or b"", repo.old(events_path) or b""
            added = parse_events(enew[len(eold):] if enew.startswith(eold) else b"", events_path, errors)
            if not any(e.get("kind") == "status-transition" and (e.get("stage") or {}).get("to") == data.get("status") for e in added):
                errors.append(f"{path}: статус {before.get('status')} → {data.get('status')} без нового события status-transition: используйте transition.py")
    else:
        m = FM.match(new.decode("utf-8", errors="replace"))
        if not m:
            errors.append(f"{path}: нет frontmatter")
            return
        data = load(m.group(1).encode(), path, errors)
        if data is not None:
            validate("decision-record", data, path, errors)
            check_decider(old, data, path, errors)


def check_decider(old: bytes | None, data: dict, path: str, errors: list[str]) -> None:
    """Поле decider — отметка «решает человек». Убрать или сменить его может только решение человека с заметкой."""
    m = FM.match(old.decode("utf-8", errors="replace")) if old else None
    if not m:
        return
    try:
        before = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError:
        return
    was = before.get("decider") if isinstance(before, dict) else None
    if was and data.get("decider") != was and not (data.get("decided_by") and data.get("decision_ref")):
        errors.append(f"{path}: поле decider ({was}) {'убрано' if not data.get('decider') else 'изменено'} без решения человека: "
                      "вопрос с decider закрывает только человек заметкой (decided_by, decision_ref); ревьюер и SA поле не трогают")


def check_slice(repo: Repo, path: str, errors: list[str], seen: set[str]) -> None:
    folder = path.rsplit("/", 1)[0]
    if folder in seen:
        return
    seen.add(folder)
    spec, chk = repo.new(f"{folder}/spec.yaml"), repo.new(f"{folder}/CHECKSUM")
    if spec is None and chk is None:
        return
    if spec is None or chk is None:
        errors.append(f"{folder}: нужны и spec.yaml, и CHECKSUM")
        return
    actual, expected = hashlib.sha256(spec).hexdigest(), chk.decode().strip()
    if actual != expected and not (16 <= len(expected) < 64 and actual.startswith(expected)):
        errors.append(f"{folder}: CHECKSUM {expected[:12]} ≠ sha256(spec.yaml) {actual[:12]}: срез меняется только из репозитория знаний")


def check_managed(repo: Repo, changed: list[tuple[str, str]], errors: list[str]) -> None:
    raw = repo.new(".sdlc/manifest.json")
    if raw is None:
        return
    try:
        files = json.loads(raw).get("files", {})
    except json.JSONDecodeError:
        errors.append(".sdlc/manifest.json: повреждён")
        return
    for path, status in changed:
        if path in files:
            data = repo.new(path)
            if data is None or hashlib.sha256(data).hexdigest() != files[path]:
                errors.append(f"{path}: управляемый файл изменён вручную: правьте core/ и запускайте layout.py render")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--repo", type=Path, default=Path("."))
    ap.add_argument("--base")
    a = ap.parse_args(argv)
    repo = Repo(a.repo.resolve(), a.base)
    changed = repo.changed()
    errors: list[str] = []
    seen: set[str] = set()
    for path, status in changed:
        if REQ.match(path):
            check_requirements(repo, path, status, errors)
        elif SLICE.match(path):
            check_slice(repo, path, errors, seen)
    check_managed(repo, changed, errors)
    if errors:
        print("STOP:\n - " + "\n - ".join(errors))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
