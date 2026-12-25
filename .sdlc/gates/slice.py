#!/usr/bin/env python3
"""Срез пакета требований для сервиса: .spec/<id>/<phase>/{spec.yaml,CHECKSUM} + .spec/INDEX.md.

    slice.py build  <knowledge> <id> <phase> <service> --service-root <path> [--dry-run]
    slice.py verify <service-root> [<id>/<phase> ...]        для CI сервиса: CHECKSUM = sha256(spec.yaml)
    slice.py list   <service-root>

Срез подчинённого change одной story (гейт split) дополняется `context.yaml`: общие разделы эпика и перечень
соседних story. Это контекст, а не требования, в CHECKSUM он не входит.

Формат совместим с v3 `./meta sync`: stories фильтруются по фазе и сервису, phases сужаются до
одной, добавляется active_phase; CHECKSUM — полный sha256 байтов spec.yaml. Пакет без `phases`
(standard/fast) срезается целиком с фазой «Реализация». Запись в status.slices делает тот же вызов.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change, now_iso  # noqa: E402

DEFAULT_PHASE = "Реализация"
INDEX_TITLE = "# Индекс vendored-срезов спек (генерируется gates/slice — не редактировать)"
INDEX_COLUMNS = ["Срез", "Сервис", "Stories", "Checksum", "Дата"]


def as_list(value) -> list:
    return value if isinstance(value, list) else [value] if value else []


def ac_services(ac: dict, story: dict) -> list[str]:
    """Сервисы, тестами которых проверяется AC: поле `service` или все сервисы story."""
    return as_list(ac.get("service")) or as_list(story.get("service"))


def story_for_service(story: dict, service: str) -> dict:
    """Story в срезе сервиса: AC другого сервиса многосервисной story в срез не попадают (трассировка их не ждёт)."""
    if "acceptance" not in story:
        return story
    return {**story, "acceptance": [ac for ac in story["acceptance"] if service in ac_services(ac, story)]}


def build_slice(spec: dict, phase: str, service: str) -> dict:
    phases = spec.get("phases") or []
    if phases:
        ph = next((p for p in phases if p.get("name") == phase), None)
        if ph is None:
            raise ValueError(f"неизвестная фаза: {phase!r}; есть: {', '.join(p.get('name', '?') for p in phases)}")
        names = set(ph.get("stories", []))
    else:
        if phase != DEFAULT_PHASE:
            raise ValueError(f"в пакете нет phases; единственная фаза — {DEFAULT_PHASE!r}")
        ph = {"name": DEFAULT_PHASE, "rationale": "единственная фаза поставки", "stories": [s["id"] for s in spec.get("stories", [])]}
        names = set(ph["stories"])
    out = dict(spec)
    out["stories"] = [story_for_service(s, service) for s in spec.get("stories", []) if s["id"] in names and service in
                      (s["service"] if isinstance(s["service"], list) else [s["service"]])]
    if not out["stories"]:
        raise ValueError(f"фаза {phase!r} не содержит stories для {service}")
    selected = {s["id"] for s in out["stories"]}
    out["phases"] = [{**ph, "stories": [s for s in ph["stories"] if s in selected]}]
    out["active_phase"] = phase
    return out


class SliceDumper(yaml.SafeDumper):
    """Отступ для вложенных списков соответствует профилю YAML сервисов."""

    def increase_indent(self, flow=False, indentless=False):
        return super().increase_indent(flow, indentless=False)


def render(spec: dict) -> bytes:
    return yaml.dump(spec, Dumper=SliceDumper, allow_unicode=True, sort_keys=False).encode()


def index_text(root: Path, key: str, row: str) -> str:
    index = root / ".spec" / "INDEX.md"
    rows = {}
    if index.exists():
        for line in index.read_text(encoding="utf-8").splitlines():
            if line.startswith("| `"):
                rows[line.split("`")[1]] = line
    rows[key] = row
    data = [[cell.strip() for cell in rows[k][1:-1].split("|")] for k in sorted(rows)]
    widths = [max(3, *(len(cell) for cell in column)) for column in zip(INDEX_COLUMNS, *data)]
    table = [INDEX_COLUMNS, ["-" * width for width in widths], *data]
    lines = ["| " + " | ".join(cell.ljust(width) for cell, width in zip(cells, widths)) + " |" for cells in table]
    return "\n".join([INDEX_TITLE, "", *lines]) + "\n"


CONTEXT_HEAD = """\
# Контекст эпика {epic} для story {story}. Это не требования: требования — только spec.yaml рядом (DoD и AC story).
# Здесь общие разделы эпика и перечень соседних story — чтобы понимать термины и границы. Расхождение кода с этим
# файлом находкой не считается; противоречие между ним и spec.yaml — вопрос к SA. В CHECKSUM файл не входит.
"""


def epic_context(ch: Change) -> bytes | None:
    """Срез подчинённого change (маршрут story) несёт контекст эпика отдельным файлом, вне CHECKSUM."""
    parent = ch.status().get("parent_change")
    if not parent or not Change(ch.knowledge, parent).exists():
        return None
    epic = Change(ch.knowledge, parent).spec()
    own = {s["id"] for s in ch.spec().get("stories") or []}
    ctx = {k: v for k, v in epic.items() if k not in ("stories", "phases")}
    ctx["stories"] = [{"id": s["id"], "title": s.get("title"), "service": s.get("service"),
                       **({"depends_on": s["depends_on"]} if s.get("depends_on") else {})}
                      for s in epic.get("stories") or [] if s["id"] not in own]
    head = CONTEXT_HEAD.format(epic=parent, story=", ".join(sorted(own)))
    return head.encode() + render(ctx)


def build(ch: Change, phase: str, service: str, service_root: Path, dry: bool) -> str:
    if any(c in phase for c in "/\\\x00") or phase in (".", ".."):
        raise ValueError("phase — одно имя каталога")
    spec = ch.spec()
    if service not in (spec.get("services") or []):
        raise ValueError(f"{service} не входит в spec.services: {spec.get('services')}")
    content = render(build_slice(spec, phase, service))
    digest = hashlib.sha256(content).hexdigest()
    out = service_root / ".spec" / ch.id / phase
    row = f"| `{ch.id}/{phase}` | {service} | {len(build_slice(spec, phase, service)['stories'])} | {digest[:12]} | {dt.date.today().isoformat()} |"
    if dry:
        return digest
    out.mkdir(parents=True, exist_ok=True)
    (out / "spec.yaml").write_bytes(content)
    (out / "CHECKSUM").write_text(digest + "\n", encoding="utf-8")
    context = epic_context(ch)
    if context is not None:
        (out / "context.yaml").write_bytes(context)
    (service_root / ".spec" / "INDEX.md").write_text(index_text(service_root, f"{ch.id}/{phase}", row), encoding="utf-8")
    status = ch.status()
    slices = [s for s in status.get("slices", []) if (s.get("service"), s.get("phase")) != (service, phase)]
    prev = next((s for s in status.get("slices", []) if (s.get("service"), s.get("phase")) == (service, phase)), {})
    at = prev.get("at") if prev.get("checksum") == digest else now_iso()
    slices.append({"service": service, "phase": phase, "checksum": digest, "at": at})
    status["slices"] = slices
    ch.write_status(status)
    ch.append_event({"event_id": ch.next_event_id("slice"), "kind": "artifact-published",
                     "actor": {"role": "system", "agent": True}, "gate_id": "slice",
                     "hashes": {"spec_sha256": ch.spec_sha256(), "slice_checksum": digest},
                     "refs": {"service": service, "phase": phase, "path": str(out.relative_to(service_root))},
                     "source": "gates/slice"})
    return digest


def verify(service_root: Path, keys: list[str]) -> list[str]:
    errors = []
    base = service_root / ".spec"
    if not base.is_dir():
        return [f"нет {base}"]
    dirs = [base / k for k in keys] if keys else [p for cid in base.iterdir() if cid.is_dir() for p in cid.iterdir() if p.is_dir()]
    if not dirs:
        errors.append("срезов нет")
    for d in dirs:
        spec, chk = d / "spec.yaml", d / "CHECKSUM"
        if not spec.exists() or not chk.exists():
            errors.append(f"{d}: нет spec.yaml или CHECKSUM")
            continue
        actual = hashlib.sha256(spec.read_bytes()).hexdigest()
        expected = chk.read_text(encoding="utf-8").strip()
        legacy_short = 16 <= len(expected) < 64 and actual.startswith(expected)  # срезы v3 хранили усечённый хэш
        if actual != expected and not legacy_short:
            errors.append(f"{d.relative_to(service_root)}: CHECKSUM {expected[:12]} ≠ sha256(spec.yaml) {actual[:12]} — срез изменён вручную")
    return errors


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("build")
    p.add_argument("knowledge", type=Path)
    p.add_argument("id")
    p.add_argument("phase")
    p.add_argument("service")
    p.add_argument("--service-root", type=Path, required=True)
    p.add_argument("--dry-run", action="store_true")
    p = sub.add_parser("verify")
    p.add_argument("service_root", type=Path)
    p.add_argument("keys", nargs="*")
    p = sub.add_parser("list")
    p.add_argument("service_root", type=Path)
    a = ap.parse_args(argv)
    try:
        if a.cmd == "build":
            d = build(Change(a.knowledge, a.id), a.phase, a.service, a.service_root.resolve(), a.dry_run)
            print(f"slice: {a.id}/{a.phase} → {a.service} ({d[:12]}){' [dry-run]' if a.dry_run else ''}")
            return 0
        if a.cmd == "verify":
            errs = verify(a.service_root.resolve(), a.keys)
            print("OK" if not errs else "FAIL:\n - " + "\n - ".join(errs))
            return 1 if errs else 0
        if a.cmd == "list":
            idx = a.service_root / ".spec" / "INDEX.md"
            print(idx.read_text(encoding="utf-8") if idx.exists() else "срезов нет")
            return 0
    except (ValueError, FileNotFoundError) as e:
        print(f"STOP: {e}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
