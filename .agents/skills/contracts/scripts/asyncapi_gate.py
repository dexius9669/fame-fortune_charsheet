#!/usr/bin/env python3
"""asyncapi_gate.py — B-7 (Anti-Drift Ф3): гейт Kafka-контрактов.

Проверки (exit 1 на errors; --json; --warn-only):
  1. sanity docs/spec/asyncapi.yaml: asyncapi-версия, channels непусты; у каждого канала
     address/description/x-role (consumed|produced)/x-schema.lib (классы common-components)
  2. declared-vs-config (consumed): топики x-role:consumed против union `topics:` из
     application*.y*ml — конфиг без записи = warn «declared, не сконфигурирован»;
     топик в конфиге вне asyncapi = warn «тихий новый топик»
  3. --registry registry.yaml: свертка consumed/produced каталога с asyncapi —
     рассинхрон = err (каталог и декларация обязаны совпадать)

Формат — AsyncAPI-совместимый слайс: channels[].{address, description, x-role, x-schema.lib};
полная структура operations/messages — при переходе на asyncapi-tooling (v2).
"""
import argparse
import json
import re
import sys
from pathlib import Path


def load_yaml(path: Path):
    try:
        import yaml
        return yaml.safe_load(path.read_text(encoding="utf-8")), None
    except ImportError:
        return None, "PyYAML не установлен"
    except Exception as e:  # noqa: BLE001
        return None, f"{path}: не распарсен ({e})"


def load_yaml_multi(pairs):
    """Union of topics in every YAML document/profile; unreadable input is an error."""
    merged = set()
    import yaml

    def norm(topic):
        match = re.fullmatch(r"\$\{[^}]*?:(.+)\}", topic)
        return match.group(1) if match else topic

    def walk(obj):
        if isinstance(obj, dict):
            for key, value in obj.items():
                if key == "topics":
                    # Spring accepts a comma-separated string as well as a list.
                    topics = norm(value).split(',') if isinstance(value, str) else value
                    if not isinstance(topics, list) or any(not isinstance(t, str) or not t.strip() for t in topics):
                        raise ValueError("topics must be a string or a list of nonempty strings")
                    merged.update(norm(topic.strip()) for topic in topics)
                else:
                    walk(value)
        elif isinstance(obj, list):
            for child in obj:
                walk(child)

    for path in pairs:
        try:
            for document in yaml.safe_load_all(path.read_text(encoding="utf-8")):
                if document is None:
                    continue
                if not isinstance(document, dict):
                    raise ValueError("application YAML document must be an object")
                walk(document)
        except (OSError, ValueError, yaml.YAMLError) as exc:
            raise ValueError(f"{path}: config cannot be checked: {exc}") from exc
    return merged


def config_topics(src: Path):
    files = sorted(set(list(src.rglob("application*.yml")) + list(src.rglob("application*.yaml"))))
    return load_yaml_multi(files), files


def main():
    ap = argparse.ArgumentParser(description="Kafka-контракт гейт (Ф3)")
    ap.add_argument("--spec", default="docs/spec/asyncapi.yaml")
    ap.add_argument("--src", default="src/main/resources")
    ap.add_argument("--registry", default=None, help="registry.yaml для свертки каталог↔декларация")
    ap.add_argument("--warn-only", action="store_true")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    errs, warns = [], []
    spec_p = Path(args.spec)
    spec, note = load_yaml(spec_p)
    if not isinstance(spec, dict):
        errs.append(note or "spec must be an object")
        spec = {}
    checked = {"spec": not errs, "config": False, "registry": None}

    ver = str(spec.get("asyncapi", ""))
    if not ver.startswith("3."):
        errs.append(f"asyncapi: ожидается 3.x, получено '{ver or '—'}'")
    channels = spec.get("channels") or {}
    if not isinstance(channels, dict) or not channels:
        errs.append("channels: пуст/невалиден")
        channels = {}
    declared = {"consumed": set(), "produced": set()}
    for name, ch in channels.items():
        if not isinstance(ch, dict):
            errs.append(f"канал '{name}': не объект")
            continue
        addr = ch.get("address", name)
        if not isinstance(addr, str) or not addr.strip():
            errs.append(f"канал '{name}': address must be a nonempty string")
            continue
        raw_role = ch.get("x-role", "")
        roles = raw_role if isinstance(raw_role, list) else [raw_role]
        if not roles or any(r not in ("consumed", "produced") for r in roles):
            errs.append(f"канал '{addr}': x-role должен быть consumed|produced или список этих значений (получено '{raw_role or '—'}')")
            continue
        for role in roles:
            declared[role].add(addr)
        if not str(ch.get("description", "")).strip():
            warns.append(f"канал '{addr}': нет description (семантика обязательна)")
        xs = ch.get("x-schema") or {}
        if not (isinstance(xs, dict) and xs.get("lib")):
            warns.append(f"канал '{addr}': нет x-schema.lib (классы common-components)")

    # Missing/unparseable inputs cannot produce a successful mandatory gate.
    cfg_dir = Path(args.src)
    try:
        if not cfg_dir.is_dir():
            raise ValueError(f"{cfg_dir}: config directory not found")
        cfg_topics, files = config_topics(cfg_dir)
        if not files:
            raise ValueError(f"{cfg_dir}: application*.y*ml not found")
        checked["config"] = True
        for topic in sorted(cfg_topics - declared["consumed"] - declared["produced"]):
            warns.append(f"ТИХИЙ ТОПИК: '{topic}' в конфиге, но отсутствует в asyncapi ({args.spec})")
        for topic in sorted(declared["consumed"] - cfg_topics):
            warns.append(f"канал '{topic}': declared consumed, но не найден ни в одном application*.y*ml (env-зависимый?)")
    except (ValueError, ImportError) as exc:
        errs.append(str(exc))

    # A requested registry check is mandatory, including its presence and shape.
    if args.registry:
        checked["registry"] = False
        reg, note = load_yaml(Path(args.registry))
        try:
            if not isinstance(reg, dict):
                raise ValueError(note or "registry must be an object")
            info = spec.get("info")
            svc = info.get("title") if isinstance(info, dict) else None
            if not isinstance(svc, str) or not svc.strip():
                raise ValueError("info.title must identify the registry service")
            aliases = reg.get("aliases", {})
            if not isinstance(aliases, dict):
                raise ValueError("registry.aliases must be an object")
            svc = aliases.get(svc, svc)
            if not isinstance(svc, str) or svc in aliases:
                raise ValueError("registry alias must target a canonical service, not another alias")
            contracts = reg.get("contracts")
            entry = contracts.get(svc) if isinstance(contracts, dict) else None
            kafka = entry.get("kafka") if isinstance(entry, dict) else None
            if not isinstance(kafka, dict):
                raise ValueError(f"registry: service '{svc}' has no contracts.kafka object")
            for role in ("consumed", "produced"):
                topics = kafka.get(role, [])
                if not isinstance(topics, list) or any(not isinstance(t, str) or not t.strip() for t in topics):
                    raise ValueError(f"registry: {svc}.{role} must be an array of topic names")
                registered = set(topics)
                for topic in sorted(registered - declared[role]):
                    errs.append(f"registry↔asyncapi: '{topic}' {role} в каталоге, нет в asyncapi")
                for topic in sorted(declared[role] - registered):
                    errs.append(f"registry↔asyncapi: '{topic}' {role} в asyncapi, нет в каталоге")
            checked["registry"] = True
        except ValueError as exc:
            errs.append(str(exc))

    report = {"channels": len(channels), "consumed": len(declared["consumed"]),
              "produced": len(declared["produced"]), "errors": errs, "warnings": warns,
              "checked": checked, "mode": "advisory" if args.warn_only else "required"}
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        for w in warns:
            print(f"WARN: {w}")
        for e in errs:
            print(f"ERROR: {e}")
        print(f"asyncapi_gate: {report['channels']} каналов "
              f"(c={report['consumed']}, p={report['produced']}), errors={len(errs)} warnings={len(warns)}")
    return 1 if (errs and not args.warn_only) else 0


if __name__ == "__main__":
    sys.exit(main())
