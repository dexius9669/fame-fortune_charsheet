#!/usr/bin/env python3
"""Гейт: knowledge/requirements/<id>/* соответствуют схемам ядра.

    python3 core/gates/validate_knowledge.py <knowledge-dir> [--schemas core/schemas] [--strict]

Проверяет spec.yaml, status.yaml, каждую строку events.jsonl и frontmatter decisions/*.md.
Change без пары в <meta>/changes/ (создан в v4) держит только spec.yaml, spec.extra.yaml, status.yaml,
events.jsonl, README.md и каталоги decisions/, docs/, notes/; остальное — ошибка.
Для change ядра v4 (не зеркал v3) — смысловые проверки спеки: повтор id story и тега AC, фаза со ссылкой на
несуществующую story, сервис story вне services, сервис вне registry.yaml рядом с каталогом знаний (если он есть);
стоп-слова в title, why и DoD печатаются предупреждением.
Заготовка change — стадия draft, есть пакет входа `notes/intake/README.md`, story ещё не написаны — проходит без `why` и
`stories`: их пишет SA по пакету. Остальные требования схемы действуют и для неё.
Ненулевой код выхода при любой ошибке. --strict дополнительно требует отсутствия spec.extra.yaml
(в v4 свободных ключей в спеке нет; на этапе миграции они допускаются и только считаются).
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import jsonschema
import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import INTAKE, SEED_OPTIONAL  # noqa: E402

FM = re.compile(r"\A---\n(.*?)\n---\n", re.S)
# Слова, после которых пункт нельзя проверить.
STOP_WORDS = ("и т.д", "и т.п", "по возможности", "как-нибудь", "TBD", "TODO")
ALLOWED_FILES = {"spec.yaml", "spec.extra.yaml", "status.yaml", "events.jsonl", "README.md"}
ALLOWED_DIRS = {"decisions", "docs", "notes"}


def jsonable(x):
    """YAML-даты → ISO-строки, как их видит JSON Schema."""
    import datetime as _dt
    if isinstance(x, dict):
        return {k: jsonable(v) for k, v in x.items()}
    if isinstance(x, list):
        return [jsonable(v) for v in x]
    if isinstance(x, (_dt.date, _dt.datetime)):
        return x.isoformat()
    return x


def load_yaml(p: Path):
    return jsonable(yaml.safe_load(p.read_text(encoding="utf-8")))


def load_schemas(d: Path) -> dict:
    return {p.stem.replace(".schema", ""): json.loads(p.read_text(encoding="utf-8")) for p in d.glob("*.schema.json")}


def check(validator, data, where: str, errors: list[str]) -> None:
    for e in sorted(validator.iter_errors(data), key=lambda e: list(e.path)):
        path = "/".join(str(p) for p in e.path) or "<root>"
        errors.append(f"{where}: {path}: {e.message[:160]}")


def is_seed(ch: Path, spec) -> bool:
    """Заготовка change (changelib.Change.is_seed): стадия draft, есть пакет входа, story ещё не написаны."""
    if not (ch / INTAKE).is_file() or not isinstance(spec, dict) or spec.get("stories"):
        return False
    status = load_yaml(ch / "status.yaml") if (ch / "status.yaml").exists() else {}
    return (status or {}).get("status", "draft") == "draft"


def registry_services(knowledge: Path) -> set[str] | None:
    """Сервисы и общие компоненты из registry.yaml рядом с каталогом знаний; None — реестра нет."""
    p = knowledge.resolve().parent / "registry.yaml"
    if not p.is_file():
        return None
    data = load_yaml(p) or {}
    return set((data.get("services") or {})) | set((data.get("shared") or {}))


def semantic_errors(name: str, spec: dict, known: set[str] | None) -> tuple[list[str], list[str]]:
    """Смысловые проверки спецификации, которых нет в схеме: (ошибки, предупреждения).

    Ошибки — структура, которую схема пропускает: повтор id story и тега AC, фаза со ссылкой на несуществующую story,
    сервис story вне services спеки, сервис вне registry.yaml. Предупреждения — стоп-слова в title, why и DoD.
    """
    errors, warnings = [], []
    where = f"{name}/spec.yaml"
    services = list(spec.get("services") or [])
    if known is not None:
        errors += [f"{where}: сервис {s} не из registry.yaml" for s in services if s not in known]
    seen_story, seen_tag = set(), set()
    for st in spec.get("stories") or []:
        sid = st.get("id")
        if sid in seen_story:
            errors.append(f"{where}: повтор id story {sid}")
        seen_story.add(sid)
        own = st.get("service") if isinstance(st.get("service"), list) else [st.get("service")]
        errors += [f"{where}: story {sid}: сервис {s} не из services спеки ({', '.join(services)})" for s in own if s and s not in services]
        for ac in st.get("acceptance") or []:
            if ac.get("tag") in seen_tag:
                errors.append(f"{where}: повтор тега AC {ac.get('tag')}")
            seen_tag.add(ac.get("tag"))
        for item in st.get("dod") or []:
            warnings += [f"{where}: story {sid}: стоп-слово «{w}» в DoD: «{str(item)[:80]}»" for w in STOP_WORDS if w.lower() in str(item).lower()]
    for phase in spec.get("phases") or []:
        errors += [f"{where}: фаза {phase.get('name')}: нет story {s}" for s in phase.get("stories") or [] if s not in seen_story]
    for field in ("title", "why"):
        warnings += [f"{where}: стоп-слово «{w}» в {field}" for w in STOP_WORDS if w.lower() in str(spec.get(field) or "").lower()]
    return errors, warnings


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("knowledge", type=Path)
    ap.add_argument("--schemas", type=Path, default=Path(__file__).resolve().parent.parent / "schemas")
    ap.add_argument("--strict", action="store_true")
    a = ap.parse_args()
    schemas = load_schemas(a.schemas)
    V = {k: jsonschema.Draft7Validator(v) for k, v in schemas.items()}
    errors: list[str] = []
    warnings: list[str] = []
    known = registry_services(a.knowledge)
    stats = {"changes": 0, "specs": 0, "status": 0, "events": 0, "decisions": 0, "extra": 0, "mirrors": 0, "seeds": 0}
    req = a.knowledge / "requirements"
    changes_v3 = a.knowledge.resolve().parent / "changes"
    for ch in sorted(p for p in req.iterdir() if p.is_dir()):
        stats["changes"] += 1
        # Зеркало change из changes/ (v3) содержит скопированные md и проверяется гейтом knowledge_mirror.
        # Change, созданный в v4, держит только известный набор файлов: рабочие материалы живут в notes/.
        mirror = (changes_v3 / ch.name).is_dir() or (changes_v3 / "archive" / ch.name).is_dir()
        if mirror:
            stats["mirrors"] += 1
        else:
            for p in sorted(ch.iterdir()):
                if p.is_dir():
                    if p.name not in ALLOWED_DIRS:
                        errors.append(f"{ch.name}/{p.name}/: каталог не из раскладки v4; рабочие материалы — в notes/")
                elif p.name not in ALLOWED_FILES:
                    errors.append(f"{ch.name}/{p.name}: файл не из раскладки v4; рабочие материалы — в notes/")
        spec = ch / "spec.yaml"
        if spec.exists():
            stats["specs"] += 1
            data = load_yaml(spec)
            found: list[str] = []
            check(V["requirement-package"], data, f"{ch.name}/spec.yaml", found)
            if not mirror and is_seed(ch, data):
                stats["seeds"] += 1
                found = [e for e in found if not any(e.endswith(f"<root>: '{k}' is a required property") for k in SEED_OPTIONAL)]
            errors += found
            if not mirror and isinstance(data, dict):  # зеркала v3 проверяет линт спецификаций v3
                errs, warns = semantic_errors(ch.name, data, known)
                errors += errs
                warnings += warns
            for st in (data or {}).get("stories") or []:
                svcs = st.get("service") if isinstance(st.get("service"), list) else [st.get("service")]
                for ac in st.get("acceptance") or []:
                    own = ac.get("service")
                    for s in (own if isinstance(own, list) else [own] if own else []):
                        if s not in svcs:
                            errors.append(f"{ch.name}/spec.yaml: {ac.get('tag')}: сервис {s} не из story {st.get('id')} ({', '.join(map(str, svcs))})")
        else:
            errors.append(f"{ch.name}: нет spec.yaml")
        if (ch / "spec.extra.yaml").exists():
            stats["extra"] += 1
            if a.strict:
                errors.append(f"{ch.name}: spec.extra.yaml запрещён в strict-режиме (свободные ключи → decisions/)")
        st = ch / "status.yaml"
        if st.exists():
            stats["status"] += 1
            check(V["status"], load_yaml(st), f"{ch.name}/status.yaml", errors)
        ev = ch / "events.jsonl"
        if ev.exists():
            seen = set()
            for i, line in enumerate(ev.read_text(encoding="utf-8").splitlines(), 1):
                if not line.strip():
                    continue
                stats["events"] += 1
                try:
                    e = json.loads(line)
                except json.JSONDecodeError as x:
                    errors.append(f"{ch.name}/events.jsonl:{i}: не JSON: {x}")
                    continue
                check(V["evidence-event"], e, f"{ch.name}/events.jsonl:{i}", errors)
                if e.get("event_id") in seen:
                    errors.append(f"{ch.name}/events.jsonl:{i}: повтор event_id {e.get('event_id')}")
                seen.add(e.get("event_id"))
                if e.get("change_id") != ch.name:
                    errors.append(f"{ch.name}/events.jsonl:{i}: change_id {e.get('change_id')} ≠ каталогу")
        for d in sorted((ch / "decisions").glob("*.md")) if (ch / "decisions").is_dir() else []:
            stats["decisions"] += 1
            m = FM.match(d.read_text(encoding="utf-8"))
            if not m:
                errors.append(f"{ch.name}/decisions/{d.name}: нет frontmatter")
                continue
            try:
                fm = jsonable(yaml.safe_load(m.group(1))) or {}
            except yaml.YAMLError as e:
                errors.append(f"{ch.name}/decisions/{d.name}: frontmatter не разбирается как YAML: {str(e).splitlines()[0]}; "
                              "строка с двоеточием внутри значения берётся в кавычки")
                continue
            check(V["decision-record"], fm, f"{ch.name}/decisions/{d.name}", errors)
            if fm.get("change") != ch.name:
                errors.append(f"{ch.name}/decisions/{d.name}: change {fm.get('change')} ≠ каталогу")
    # Подчинённые change одной story: их спеку пишет только гейт split, правка руками — ошибка.
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import split
    errors += split.check(a.knowledge)
    print("knowledge:", ", ".join(f"{k}={v}" for k, v in stats.items()))
    for w in warnings[:30]:
        print(" предупреждение:", w)
    if errors:
        print(f"ОШИБОК: {len(errors)}")
        for e in errors[:60]:
            print(" -", e)
        if len(errors) > 60:
            print(f" … ещё {len(errors) - 60}")
        return 1
    print("OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
