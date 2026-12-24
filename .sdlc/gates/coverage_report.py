#!/usr/bin/env python3
"""Диагностика: контракты каталога и @ac-* теги ↔ ссылки в исходниках тестов.

    coverage_report.py --tests DIR [--tests DIR ...] [--catalog DIR] [--knowledge DIR]
                       [--service NAME] [--json] [--out FILE]

Это не гейт и не покрытие: найденная строка не доказывает запуск теста, assert или нужный метод.
Выход 0 значит, что анализ завершён; 1 — входные данные недоступны или контракт не читается.
Проценты отсюда нельзя использовать как блокирующий критерий. Гейт по AC — traceability.py.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from testbind import bindings  # noqa: E402
from textscan import C_LIKE, HASH_LINE, strip_comments  # noqa: E402

METHODS = ("get", "post", "put", "patch", "delete")
SKIP_DIRS = {".git", "build", "target", "node_modules", "vendor", "__pycache__", ".venv", ".gradle", "dist", ".spec"}
INACTIVE = {"archived", "cancelled"}


def read_yaml(path: Path):
    try:
        return yaml.safe_load(path.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as e:
        raise ValueError(f"{path}: {type(e).__name__}") from None


def rest_operations(catalog: Path) -> list[dict]:
    ops = []
    for spec_path in sorted(catalog.glob("*/openapi.yaml")):
        for path, methods in ((read_yaml(spec_path) or {}).get("paths") or {}).items():
            for method, detail in (methods.items() if isinstance(methods, dict) else ()):
                if method.lower() in METHODS and isinstance(detail, dict):
                    ops.append({"service": spec_path.parent.name, "method": method.upper(), "path": path,
                                "operation_id": detail.get("operationId", "")})
    return ops


def kafka_topics(catalog: Path) -> list[dict]:
    topics = []
    for spec_path in sorted(catalog.glob("*/asyncapi.yaml")):
        for channel, detail in ((read_yaml(spec_path) or {}).get("channels") or {}).items():
            role = detail.get("x-role", "") if isinstance(detail, dict) else ""
            topics.append({"service": spec_path.parent.name, "topic": channel, "role": role})
    return topics


def ac_tags(knowledge: Path) -> list[dict]:
    tags = []
    for change in sorted(p for p in (knowledge / "requirements").iterdir() if p.is_dir()):
        status = change / "status.yaml"
        if status.exists() and (read_yaml(status) or {}).get("status") in INACTIVE:
            continue
        for story in (read_yaml(change / "spec.yaml") or {}).get("stories") or []:
            service = story.get("service")
            for ac in story.get("acceptance") or []:
                if isinstance(ac, dict) and ac.get("tag"):
                    tags.append({"change_id": change.name, "story_id": story.get("id", ""), "tag": ac["tag"],
                                 "services": service if isinstance(service, list) else [service]})
    return tags


def test_text(roots: list[Path]) -> tuple[str, set[str]]:
    chunks, tags = [], set()
    for root in roots:
        for p in sorted(root.rglob("*")):
            if p.is_file() and p.suffix in C_LIKE | HASH_LINE | {".py"} and not SKIP_DIRS & set(p.relative_to(root).parts):
                text = p.read_text(encoding="utf-8", errors="ignore")
                chunks.append(strip_comments(p.suffix, text))
                tags |= set(bindings(p, text))
    return "\n".join(chunks), tags


def analyse(catalog: Path | None, knowledge: Path | None, roots: list[Path], service: str | None) -> dict:
    text, tags_found = test_text(roots)
    rest = [{**o, "reference_found": o["path"] in text or (bool(o["operation_id"]) and o["operation_id"] in text)}
            for o in (rest_operations(catalog) if catalog else [])]
    kafka = [{**t, "reference_found": t["topic"] in text} for t in (kafka_topics(catalog) if catalog else [])]
    ac = [{**t, "reference_found": t["tag"] in tags_found} for t in (ac_tags(knowledge) if knowledge else [])]
    if service:
        rest = [r for r in rest if r["service"] == service]
        kafka = [r for r in kafka if r["service"] == service]
        ac = [r for r in ac if service in r["services"]]
    summary = {f"{k}_{m}": (sum(x["reference_found"] for x in v) if m == "references" else len(v))
               for k, v in (("rest", rest), ("kafka", kafka), ("ac", ac)) for m in ("references", "total")}
    return {"evidence_type": "static_source_reference", "execution_coverage": "unknown",
            "rest": rest, "kafka": kafka, "ac": ac, "summary": summary}


def markdown(r: dict) -> str:
    yes = lambda x: "есть" if x["reference_found"] else "нет"  # noqa: E731
    s = r["summary"]
    lines = ["# Статические ссылки на контракты и AC", "",
             "Найденная ссылка не доказывает запуск теста, assert или проверку нужного метода.",
             "Покрытие выполненными тестами неизвестно. Отсутствие ссылки требует разбора и не доказывает отсутствие теста.", "",
             "| Источник | Найдено ссылок | Всего |", "|---|---|---|",
             f"| REST-операции | {s['rest_references']} | {s['rest_total']} |",
             f"| Kafka-топики | {s['kafka_references']} | {s['kafka_total']} |",
             f"| Теги @ac-* | {s['ac_references']} | {s['ac_total']} |", "",
             "## REST", "", "| Сервис | Метод | Путь | operationId | Ссылка |", "|---|---|---|---|---|"]
    lines += [f"| {x['service']} | {x['method']} | `{x['path']}` | `{x['operation_id']}` | {yes(x)} |" for x in r["rest"]]
    lines += ["", "## Kafka", "", "| Сервис | Топик | Роль | Ссылка |", "|---|---|---|---|"]
    lines += [f"| {x['service']} | `{x['topic']}` | {x['role']} | {yes(x)} |" for x in r["kafka"]]
    lines += ["", "## @ac-*", "", "| Тег | Change | Story | Ссылка |", "|---|---|---|---|"]
    lines += [f"| `{x['tag']}` | {x['change_id']} | {x['story_id']} | {yes(x)} |" for x in r["ac"]]
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--tests", action="append", required=True, type=Path)
    ap.add_argument("--catalog", type=Path, help="каталог контрактов <service>/{openapi,asyncapi}.yaml")
    ap.add_argument("--knowledge", type=Path)
    ap.add_argument("--service")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--out", type=Path)
    a = ap.parse_args(argv)
    for name, p in [("tests", t) for t in a.tests] + [("catalog", a.catalog), ("knowledge", a.knowledge)]:
        if p is not None and not p.is_dir():
            print(f"STOP: {name}: нет каталога {p}", file=sys.stderr)
            return 1
    if not a.catalog and not a.knowledge:
        print("STOP: укажите --catalog и/или --knowledge", file=sys.stderr)
        return 1
    try:
        result = analyse(a.catalog, a.knowledge, a.tests, a.service)
    except ValueError as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 1
    text = json.dumps(result, ensure_ascii=False, indent=2) + "\n" if a.json else markdown(result)
    if a.out:
        a.out.write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
