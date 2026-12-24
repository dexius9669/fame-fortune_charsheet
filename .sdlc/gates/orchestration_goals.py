"""Чистый расчёт готовности целей по доверенному составу и проверенным квитанциям."""
from __future__ import annotations
import copy, hashlib, json
from datetime import datetime, timedelta
from typing import Any

_GOAL_KEYS = {"owner", "scope", "composition_version", "revision", "requirements", "depends_on"}
_RECEIPT_KEYS = ("goal_id", "requirement_id", "composition_version", "revision", "source_sha", "checked_sha",
                 "input_hash", "requirement_digest", "outcome", "executor", "evidence_ref")

def canonical_digest(value: Any) -> str:
    """Возвращает канонический SHA-256 JSON-значения со строгими типами."""
    def check(v: Any) -> None:
        if v is None or type(v) in (str, bool, int):
            return
        if type(v) is float:
            if v != v or v in (float("inf"), float("-inf")):
                raise ValueError("нечисловое число")
            return
        if type(v) is list:
            for x in v:
                check(x)
            return
        if type(v) is dict:
            for k, x in v.items():
                if type(k) is not str:
                    raise ValueError("ключ JSON должен быть строкой")
                check(x)
            return
        raise ValueError(f"не JSON-тип: {type(v).__name__}")
    check(value)
    raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()

def _text(v: Any, what: str) -> str:
    """Требует непустую строку строгого типа."""
    if type(v) is not str or not v:
        raise ValueError(f"{what}: нужна непустая строка")
    return v

def _pos_int(v: Any, what: str) -> int:
    """Требует целое больше нуля, не bool."""
    if type(v) is not int or v < 1:
        raise ValueError(f"{what}: нужно целое > 0")
    return v

def _eq(a: Any, b: Any) -> bool:
    """Сравнивает JSON-значения без уравнивания bool и int."""
    return canonical_digest(a) == canonical_digest(b)

def _plan(plan: Any):
    """Проверяет доверенный план и возвращает версию, цели и топологический порядок."""
    if type(plan) is not dict:
        raise ValueError("план должен быть объектом")
    version = _text(plan.get("composition_version"), "composition_version")
    goals = plan.get("goals")
    if type(goals) is not dict or not goals:
        raise ValueError("пустой состав целей")
    norm = {}
    for gid, g in goals.items():
        _text(gid, "id цели")
        if type(g) is not dict or set(g) != _GOAL_KEYS:
            raise ValueError(f"цель {gid}: неверный набор полей")
        if _text(g["composition_version"], f"{gid}.composition_version") != version:
            raise ValueError(f"цель {gid}: чужая версия состава")
        reqs = g["requirements"]
        if type(reqs) is not list or not reqs:
            raise ValueError(f"цель {gid}: пустой обязательный набор требований")
        req_map = {}
        for r in reqs:
            if type(r) is not dict or "id" not in r or not set(r) <= {"id", "expect", "distinct"}:
                raise ValueError(f"цель {gid}: неверное требование")
            rid = _text(r["id"], f"{gid}.requirement.id")
            if rid in req_map:
                raise ValueError(f"цель {gid}: дубликат требования {rid}")
            if "expect" in r and type(r["expect"]) is not dict:
                raise ValueError(f"{gid}.{rid}: expect должен быть объектом")
            dist = r.get("distinct", [])
            if type(dist) is not list or any(type(p) is not list or len(p) != 2 or any(type(x) is not str or not x for x in p) for p in dist):
                raise ValueError(f"{gid}.{rid}: distinct задан неверно")
            req_map[rid] = r
        deps = g["depends_on"]
        if type(deps) is not list:
            raise ValueError(f"цель {gid}: depends_on должен быть списком")
        if any(type(d) is not str or not d for d in deps):
            raise ValueError(f"цель {gid}: неверная зависимость")
        if len(set(deps)) != len(deps):
            raise ValueError(f"цель {gid}: дубликат зависимости")
        if gid in deps:
            raise ValueError(f"цель {gid}: цикл")
        norm[gid] = {"owner": _text(g["owner"], f"{gid}.owner"), "scope": _text(g["scope"], f"{gid}.scope"),
                     "composition_version": version, "revision": _pos_int(g["revision"], f"{gid}.revision"),
                     "requirements": req_map, "depends_on": list(deps)}
    for gid, g in norm.items():
        if any(d not in norm for d in g["depends_on"]):
            raise ValueError(f"цель {gid}: неизвестная зависимость")
    state, order = {}, []
    def visit(gid: str) -> None:
        if state.get(gid) == 1:
            raise ValueError("цикл зависимостей целей")
        if state.get(gid) == 2:
            return
        state[gid] = 1
        for d in norm[gid]["depends_on"]:
            visit(d)
        state[gid] = 2
        order.append(gid)
    for gid in norm:
        visit(gid)
    return version, norm, order

def _receipts(receipts: Any):
    """Проверяет квитанции и возвращает действующие по ключу (цель, требование)."""
    if type(receipts) not in (list, tuple):
        raise ValueError("квитанции должны быть списком")
    active, ids = {}, set()
    for rec in receipts:
        if type(rec) is not dict:
            raise ValueError("квитанция должна быть объектом")
        rid = _text(rec.get("receipt_id"), "receipt_id")
        if rid in ids:
            raise ValueError(f"дубликат квитанции {rid}")
        ids.add(rid)
        for key in _RECEIPT_KEYS:
            if key == "revision":
                continue
            _text(rec.get(key), f"квитанция {rid}.{key}")
        _pos_int(rec.get("revision"), f"квитанция {rid}.revision")
        revoked = rec.get("revoked", False)
        if type(revoked) is not bool:
            raise ValueError(f"квитанция {rid}.revoked должен быть bool")
        if revoked:
            continue
        key = (rec["goal_id"], rec["requirement_id"])
        if key in active:
            raise ValueError(f"несколько действующих квитанций для {key}")
        active[key] = rec
    return active

def _gates(gates: Any):
    """Проверяет гейты; активный запрет не зависит от разрешающих записей."""
    if gates is None:
        return []
    if type(gates) not in (list, tuple):
        raise ValueError("гейты должны быть списком")
    out, ids = [], set()
    for gate in gates:
        if type(gate) is not dict:
            raise ValueError("гейт должен быть объектом")
        gid = _text(gate.get("gate_id"), "gate_id")
        if gid in ids:
            raise ValueError(f"дубликат гейта {gid}")
        ids.add(gid)
        active, effect = gate.get("active"), gate.get("effect")
        if type(active) is not bool:
            raise ValueError(f"гейт {gid}.active должен быть bool")
        if effect not in ("deny", "allow"):
            raise ValueError(f"гейт {gid}.effect")
        goal_id, scope = gate.get("goal_id"), gate.get("scope")
        if goal_id is None and scope is None:
            raise ValueError(f"гейт {gid}: нужен goal_id или scope")
        if goal_id is not None:
            _text(goal_id, f"гейт {gid}.goal_id")
        if scope is not None:
            _text(scope, f"гейт {gid}.scope")
        out.append((gid, active, effect, goal_id, scope))
    return out

def _utc(value: Any) -> str:
    """Проверяет строку времени события: только UTC, без чтения часов."""
    _text(value, "occurred_at")
    try:
        raw = value[:-1] + "+00:00" if value.endswith("Z") else value
        dt = datetime.fromisoformat(raw)
    except ValueError as exc:
        raise ValueError("occurred_at: ожидается ISO-8601 UTC") from exc
    if dt.tzinfo is None or dt.utcoffset() != timedelta(0):
        raise ValueError("occurred_at: нужен часовой пояс UTC")
    return value

def _evidence(gid, goal, rid, req, observations, active):
    """Сверяет факт с привязками плана и действующую квитанцию с фактом."""
    obs_goals = observations.get("goals")
    og = obs_goals.get(gid) if type(obs_goals) is dict else None
    if type(og) is not dict or not _eq(og.get("revision"), goal["revision"]):
        return None, f"missing_fact:{rid}"
    facts = og.get("facts")
    if type(facts) is not dict or rid not in facts:
        return None, f"missing_fact:{rid}"
    fact = facts[rid]
    if type(fact) is not dict:
        return None, f"invalid_fact:{rid}"
    binding = {"goal_id": gid, "requirement_id": rid, "composition_version": goal["composition_version"],
               "revision": goal["revision"], "owner": goal["owner"], "scope": goal["scope"]}
    for key, val in binding.items():
        if key not in fact or not _eq(fact[key], val):
            return None, f"invalid_fact:{rid}"
    source, checked = fact.get("source_sha"), fact.get("checked_sha")
    executor, ref = fact.get("executor"), fact.get("evidence_ref")
    if type(source) is not str or not source or not _eq(source, checked):
        return None, f"sha_mismatch:{rid}"
    if type(executor) is not str or not executor or type(ref) is not str or not ref:
        return None, f"invalid_fact:{rid}"
    for key, val in req.get("expect", {}).items():
        if key not in fact or not _eq(fact[key], val):
            return None, f"fact_mismatch:{rid}:{key}"
    for a, b in req.get("distinct", []):
        if a not in fact or b not in fact or _eq(fact[a], fact[b]):
            return None, f"not_distinct:{rid}:{a}:{b}"
    try:
        fact_hash = canonical_digest(fact)
    except ValueError:
        return None, f"invalid_fact:{rid}"
    rec = active.get((gid, rid))
    if rec is None:
        return None, f"unconfirmed:{rid}"
    checks = {"composition_version": goal["composition_version"], "revision": goal["revision"],
              "source_sha": source, "checked_sha": checked, "input_hash": fact_hash,
              "requirement_digest": canonical_digest(req), "outcome": "pass",
              "executor": executor, "evidence_ref": ref}
    for key, val in checks.items():
        if not _eq(rec.get(key), val):
            return None, f"receipt_mismatch:{rid}:{key}"
    return {"receipt": rec["receipt_id"], "fact_hash": fact_hash}, None

def project_readiness(previous, event_id, occurred_at, plan, observations, receipts, gates=()):
    """Чисто пересчитывает проекцию готовности с историей.

    previous — прошлая проекция или None; event_id и occurred_at (UTC) задают событие.
    Публикация запрещена всегда: результат содержит may_publish=False и effects=[].
    """
    _text(event_id, "event_id")
    _utc(occurred_at)
    if previous is not None and type(previous) is not dict:
        raise ValueError("previous должен быть проекцией или None")
    if type(plan) is not dict or type(observations) is not dict:
        raise ValueError("план и наблюдения должны быть объектами")
    receipt_list = list(receipts) if type(receipts) in (list, tuple) else receipts
    gate_list = list(gates) if type(gates) in (list, tuple) else gates
    request_digest = canonical_digest({"event_id": event_id, "occurred_at": occurred_at, "plan": plan,
                                       "observations": observations, "receipts": receipt_list, "gates": gate_list})
    version, goals, order = _plan(plan)
    active, gate_rules = _receipts(receipts), _gates(gates)
    processed = previous.get("processed") if previous is not None else []
    if type(processed) is not list:
        processed = []
    else:
        processed = list(processed)
    for entry in processed:
        if type(entry) is dict and entry.get("event_id") == event_id:
            if entry.get("inputs_digest") == request_digest:
                return previous
            raise ValueError("повтор event_id с другими входами")
    if previous is not None and datetime.fromisoformat(occurred_at) < datetime.fromisoformat(previous.get("occurred_at")):
        late = copy.deepcopy(previous)
        late_processed = late.get("processed")
        if type(late_processed) is not list:
            late_processed = []
        late_processed.append({"event_id": event_id, "inputs_digest": request_digest,
                               "ignored_late": True})
        late["processed"] = late_processed
        return late
    prev_goals = previous.get("goals") if previous is not None else {}
    if type(prev_goals) is not dict:
        prev_goals = {}
    current, bases = {}, {}
    for gid in order:
        goal = goals[gid]
        reasons, grounds = [], {"receipts": {}, "facts": {}}
        for gate_id, active_flag, effect, gate_goal, gate_scope in gate_rules:
            if active_flag and effect == "deny" and (gate_goal is None or gate_goal == gid) and (gate_scope is None or gate_scope == goal["scope"]):
                reasons.append(f"gate_denied:{gate_id}")
        for rid, req in goal["requirements"].items():
            ev, reason = _evidence(gid, goal, rid, req, observations, active)
            if reason is not None:
                reasons.append(reason)
            else:
                grounds["receipts"][rid] = ev["receipt"]
                grounds["facts"][rid] = ev["fact_hash"]
        dep_basis = {}
        for dep in goal["depends_on"]:
            if not current[dep]["ready"]:
                reasons.append(f"dependency_not_ready:{dep}")
            dep_basis[dep] = bases[dep]
        ready = not reasons
        basis = canonical_digest({"composition_version": version, "revision": goal["revision"],
                                  "owner": goal["owner"], "scope": goal["scope"],
                                  "requirements": goal["requirements"], "depends_on": goal["depends_on"],
                                  "reasons": reasons, "grounds": grounds if ready else {}, "dependencies": dep_basis})
        bases[gid] = basis
        old = prev_goals.get(gid)
        old = old if type(old) is dict else None
        hist = copy.deepcopy(old.get("history", [])) if old else []
        old_ready = old.get("ready") if old else None
        kind = None
        if old is None:
            kind = "ready" if ready else "not_ready"
        elif ready and (old_ready is not True or old.get("basis") != basis):
            kind = "ready"
        elif not ready and old_ready is True:
            kind = "revoked"
        if kind is not None:
            hist.append({"kind": kind, "event_id": event_id, "occurred_at": occurred_at,
                         "composition_version": version, "revision": goal["revision"], "ready": ready,
                         "reasons": list(reasons), "grounds": copy.deepcopy(grounds) if ready else {}})
        current[gid] = {"owner": goal["owner"], "scope": goal["scope"], "composition_version": version,
                        "revision": goal["revision"], "state": "ready" if ready else "not_ready",
                        "ready": ready, "reasons": reasons, "grounds": grounds if ready else {},
                        "basis": basis, "history": hist}
    for gid, old in prev_goals.items():
        if gid not in current and type(old) is dict:
            kept = copy.deepcopy(old)
            if old.get("ready") is True:
                kept["ready"] = False
                kept["state"] = "not_ready"
                kept["reasons"] = ["removed_from_scope"]
                kept["grounds"] = {}
                kept["basis"] = canonical_digest({"basis": old.get("basis"),
                                                  "reasons": ["removed_from_scope"]})
                hist = kept.get("history")
                if type(hist) is not list:
                    hist = []
                hist.append({"kind": "revoked", "event_id": event_id, "occurred_at": occurred_at,
                             "composition_version": old.get("composition_version"),
                             "revision": old.get("revision"), "ready": False,
                             "reasons": ["removed_from_scope"], "grounds": {}})
                kept["history"] = hist
            current[gid] = kept
    processed.append({"event_id": event_id, "inputs_digest": request_digest})
    return {"event_id": event_id, "occurred_at": occurred_at, "composition_version": version,
            "inputs_digest": request_digest, "may_publish": False, "effects": [], "goals": current,
            "processed": processed}
