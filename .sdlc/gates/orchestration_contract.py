"""Строгий контракт orchestration v1 (Observation, Decision, Attempt) с каноническим JSON."""
import datetime as _dt
import hashlib
import json
import re
from pathlib import Path

import jsonschema

_SCHEMA_PATH = Path(__file__).resolve().parent.parent / "schemas" / "orchestration-v1.schema.json"
_SCHEMA = json.loads(_SCHEMA_PATH.read_text(encoding="utf-8"))
_VALIDATOR = jsonschema.Draft7Validator(_SCHEMA)

_TS_STRICT = re.compile(
    r"^([0-9]{4})-([0-9]{2})-([0-9]{2})T([0-9]{2}):([0-9]{2}):([0-9]{2})(?:\.([0-9]+))?Z\Z"
)
_SHA_STRICT = re.compile(r"^[0-9a-f]{64}\Z")
_TIMESTAMP_FIELDS = (
    "recorded_at",
    "occurred_at",
    "observed_at",
    "ready_since",
    "started_at",
    "finished_at",
)
_SHA256_FIELDS = ("content_sha256", "input_sha256", "parameters_sha256")


def _reject_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("invalid orchestration record") from None
        result[key] = value
    return result


def _reject_number(value):
    raise ValueError("invalid orchestration record") from None


def _parse_utc(value):
    match = _TS_STRICT.match(value)
    if match is None:
        raise ValueError("invalid orchestration record") from None
    year, month, day, hour, minute, second = (int(match.group(i)) for i in range(1, 7))
    try:
        base = _dt.datetime(year, month, day, hour, minute, second)
    except ValueError:
        raise ValueError("invalid orchestration record") from None
    return base, match.group(7) or ""


def _before(left, right):
    lbase, lfrac = left
    rbase, rfrac = right
    if lbase != rbase:
        return lbase < rbase
    width = max(len(lfrac), len(rfrac))
    return lfrac.ljust(width, "0") < rfrac.ljust(width, "0")


def _check_utf8(text):
    try:
        text.encode("utf-8")
    except UnicodeEncodeError:
        raise ValueError("invalid orchestration record") from None


def _scan(value):
    active = set()
    stack = [(value, False)]
    while stack:
        current, leaving = stack.pop()
        if leaving:
            active.remove(id(current))
            continue
        if current is None or isinstance(current, bool):
            continue
        if isinstance(current, float):
            raise ValueError("invalid orchestration record") from None
        if isinstance(current, str):
            _check_utf8(current)
            continue
        if isinstance(current, int):
            continue
        if isinstance(current, dict):
            ident = id(current)
            if ident in active:
                raise ValueError("invalid orchestration record") from None
            active.add(ident)
            stack.append((current, True))
            for key, item in current.items():
                if not isinstance(key, str):
                    raise ValueError("invalid orchestration record") from None
                _check_utf8(key)
                stack.append((item, False))
            continue
        if isinstance(current, list):
            ident = id(current)
            if ident in active:
                raise ValueError("invalid orchestration record") from None
            active.add(ident)
            stack.append((current, True))
            for item in current:
                stack.append((item, False))
            continue
        raise ValueError("invalid orchestration record") from None


def _validate(record):
    _scan(record)
    try:
        _VALIDATOR.validate(record)
    except jsonschema.ValidationError:
        raise ValueError("invalid orchestration record") from None
    parsed = {}
    for field in _TIMESTAMP_FIELDS:
        value = record.get(field)
        if value is not None:
            parsed[field] = _parse_utc(value)
    for field in _SHA256_FIELDS:
        value = record.get(field)
        if value is not None and _SHA_STRICT.fullmatch(value) is None:
            raise ValueError("invalid orchestration record") from None
    if record.get("type") == "Attempt":
        started = parsed.get("started_at")
        finished = parsed.get("finished_at")
        if started is not None and finished is not None and _before(finished, started):
            raise ValueError("invalid orchestration record") from None


def loads(text):
    if not isinstance(text, str):
        raise ValueError("invalid orchestration record") from None
    try:
        record = json.loads(
            text,
            object_pairs_hook=_reject_duplicates,
            parse_float=_reject_number,
            parse_constant=_reject_number,
        )
    except (ValueError, TypeError, RecursionError):
        raise ValueError("invalid orchestration record") from None
    _validate(record)
    return record


def dumps(record):
    _validate(record)
    try:
        return json.dumps(record, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    except (TypeError, ValueError, RecursionError):
        raise ValueError("invalid orchestration record") from None


def digest(record):
    return hashlib.sha256(dumps(record).encode("utf-8")).hexdigest()
