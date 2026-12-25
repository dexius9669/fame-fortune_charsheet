"""Срез одной операции OpenAPI с транзитивными компонентами для вставки в ТЗ.

    slice_operation(openapi: dict, path, method) -> dict    самостоятельный документ: info, одна операция, нужные components
    find_operation(openapi, operation_id) -> (path, method)
    load_contract(catalog_dir, service) -> dict               catalog/contracts/<service>/openapi.yaml

Только ссылки внутри того же файла (#/components/...). Внешние, сетевые и динамические ссылки — ошибка,
а не битый YAML. Весь контракт в документ не попадает: лишние пути и схемы отбрасываются.
"""
from __future__ import annotations

import copy
from pathlib import Path

import yaml

METHODS = ("get", "post", "put", "patch", "delete", "head", "options", "trace")
BUCKETS = {"schemas", "parameters", "responses", "requestBodies", "headers", "examples", "securitySchemes", "links", "callbacks"}


class SliceError(ValueError):
    pass


def load_contract(catalog_dir: Path, service: str) -> dict:
    p = Path(catalog_dir) / "contracts" / service / "openapi.yaml"
    if not p.is_file():
        # Путь от каталога: текст попадает в документы change, абсолютный путь менял бы их от чекаута к чекауту.
        raise SliceError(f"нет контракта {Path(catalog_dir).name}/contracts/{service}/openapi.yaml")
    data = yaml.safe_load(p.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or not isinstance(data.get("paths"), dict):
        raise SliceError(f"{p}: не OpenAPI (нет paths)")
    return data


class OperationSelectionError(SliceError):
    """Ссылка на операцию не позволяет однозначно собрать срез для ТЗ."""


def find_operation(openapi: dict, operation_id: str) -> tuple[str, str]:
    paths = openapi.get("paths") or {}
    parts = operation_id.split(maxsplit=1)
    if len(parts) == 2 and (parts[0].lower() in METHODS or parts[1].startswith("/")):
        method, path = parts[0].lower(), parts[1]
        if method not in METHODS:
            raise OperationSelectionError(f"неизвестный метод HTTP {parts[0]} для пути {path}")
        item = paths.get(path)
        if path.startswith("/") and isinstance(item, dict) and isinstance(item.get(method), dict):
            return path, method
        raise OperationSelectionError(f"в контракте отсутствует {method.upper()} {path}")

    matches = []
    for path, item in paths.items():
        if not isinstance(item, dict):
            continue
        for method in METHODS:
            operation = item.get(method)
            if isinstance(operation, dict) and operation.get("operationId") == operation_id:
                matches.append((path, method))
    if len(matches) == 1:
        return matches[0]
    if matches:
        variants = ", ".join(sorted(f"{method.upper()} {path}" for path, method in matches))
        raise OperationSelectionError(f"operationId {operation_id} неоднозначен. Укажите метод и путь: {variants}")
    raise SliceError(f"операция {operation_id} не найдена в контракте")


def _pointer(doc, ref: str):
    if not ref.startswith("#/"):
        raise SliceError(f"поддерживаются только ссылки внутри файла: {ref}")
    cur = doc
    for part in ref[2:].split("/"):
        part = part.replace("~1", "/").replace("~0", "~")
        if not isinstance(cur, dict) or part not in cur:
            raise SliceError(f"ссылка не разрешается: {ref}")
        cur = cur[part]
    return cur


def slice_operation(openapi: dict, path: str, method: str) -> dict:
    item = (openapi.get("paths") or {}).get(path)
    if not isinstance(item, dict):
        raise SliceError(f"нет пути {path}")
    if "$ref" in item:
        raise SliceError(f"path item по ссылке не поддерживается: {path}")
    op = item.get(method)
    if not isinstance(op, dict) or not isinstance(op.get("responses"), dict) or not op["responses"]:
        raise SliceError(f"операция {method.upper()} {path} без responses")
    components: dict = {}
    seen: set[str] = set()

    def collect(value):
        if isinstance(value, list):
            for v in value:
                collect(v)
        elif isinstance(value, dict):
            if any(k in value for k in ("$dynamicRef", "$recursiveRef", "$id", "$anchor", "$dynamicAnchor")):
                raise SliceError("динамические ссылки JSON Schema в срезе не поддерживаются")
            ref = value.get("$ref")
            if isinstance(ref, str):
                bits = ref.split("/")
                if len(bits) < 4 or bits[1] != "components" or bits[2] not in BUCKETS:
                    raise SliceError(f"ссылка не на компонент: {ref}")
                key = "/".join(bits[:4])
                if key not in seen:
                    seen.add(key)
                    target = _pointer(openapi, key)
                    components.setdefault(bits[2], {})[bits[3].replace("~1", "/").replace("~0", "~")] = copy.deepcopy(target)
                    collect(target)
            disc = value.get("discriminator")
            if isinstance(disc, dict):
                for name in (disc.get("mapping") or {}).values():
                    if isinstance(name, str):
                        collect({"$ref": name if name.startswith("#/") else f"#/components/schemas/{name}"})
            for k, v in value.items():
                if k != "$ref":
                    collect(v)

    scoped = {k: copy.deepcopy(v) for k, v in item.items() if k not in METHODS}
    scoped[method] = copy.deepcopy(op)
    collect(scoped)
    security = op.get("security", openapi.get("security"))
    if isinstance(security, list):
        for req in security:
            if isinstance(req, dict):
                for scheme in req:
                    collect({"$ref": f"#/components/securitySchemes/{scheme}"})
    out = {k: copy.deepcopy(openapi[k]) for k in ("openapi", "info", "servers") if k in openapi}
    if "security" in openapi and "security" not in op:
        out["security"] = copy.deepcopy(openapi["security"])
    out["paths"] = {path: scoped}
    if components:
        out["components"] = {b: dict(sorted(components[b].items())) for b in sorted(components)}

    def verify(value):
        if isinstance(value, dict):
            if "$ref" in value:
                _pointer(out, value["$ref"])
            for v in value.values():
                verify(v)
        elif isinstance(value, list):
            for v in value:
                verify(v)
    verify(out)
    return out


def to_yaml(sliced: dict) -> str:
    return yaml.safe_dump(sliced, allow_unicode=True, sort_keys=False, width=120)
