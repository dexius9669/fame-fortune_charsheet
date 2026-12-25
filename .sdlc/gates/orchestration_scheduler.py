"""Теневая политика W05 v1: выбор совместимых действий без исполнения.

snapshot (только JSON): tick_id, now, policy_version='1', limit, capacity,
used, aliases и tasks. Ресурсы задач и used нормализуются через прямые
aliases; capacity и reserved используют канонические имена. Ответ:
selected, decisions для всех задач, reserved (новые слоты), executable=False
и state. state — компактная JSON-память: tick_id, digest нормализованного
входа, now и история групп {misses, last_project}. Повтор того же tick_id и
digest не даёт новых назначений; иной digest при том же tick_id, регресс now
и неверный prior — ValueError. Исполняет назначения только W09.
"""
import hashlib
import json

_SCHEMA = "w05.scheduler.state/1"
_STATES = {"ready", "active", "blocked", "done", "withdrawn", "unknown"}
_FIELDS = ("id", "project", "group", "state", "eligible", "urgent", "priority",
           "ready_since", "resources", "deps", "owner", "recheck_at")
_SNAP = ("tick_id", "now", "policy_version", "limit", "capacity", "used", "aliases", "tasks")

def _text(x, name):
    if type(x) is not str or not x.strip():
        raise ValueError(f"{name}: требуется непустая строка")
    return x

def _int(x, name, lo=None):
    if type(x) is not int or (lo is not None and x < lo):
        raise ValueError(f"{name}: требуется целое" + (f" >= {lo}" if lo is not None else ""))
    return x

def _flag(x, name):
    if type(x) is not bool:
        raise ValueError(f"{name}: требуется bool")
    return x

def _canon(name, capacity, aliases):
    """Возвращает каноническое имя ресурса или None для неизвестного."""
    return name if name in capacity else aliases.get(name)

def _normalize(s):
    """Проверяет снимок, нормализует ресурсы и возвращает копию без мутаций."""
    if type(s) is not dict:
        raise ValueError("снимок: нужен объект")
    for k in _SNAP:
        if k not in s:
            raise ValueError(f"снимок: нет поля {k}")
    tick, now = _text(s["tick_id"], "tick_id"), _int(s["now"], "now")
    if type(s["policy_version"]) is not str or s["policy_version"] != "1":
        raise ValueError("policy_version: поддерживается только '1'")
    limit = _int(s["limit"], "limit", 1)
    rc, ra, ru = s["capacity"], s["aliases"], s["used"]
    if type(rc) is not dict or type(ra) is not dict or type(ru) is not dict:
        raise ValueError("capacity/aliases/used: нужны объекты")
    cap = {_text(n, "capacity"): _int(v, f"capacity[{n}]", 0) for n, v in rc.items()}
    aliases = {}
    for a, b in ra.items():
        a, b = _text(a, "aliases"), _text(b, "aliases")
        if a in cap or b not in cap:
            raise ValueError(f"aliases[{a}]: недопустимый или цепочечный псевдоним")
        aliases[a] = b
    used = {}
    for n, v in ru.items():
        n, v = _text(n, "used"), _int(v, f"used[{n}]", 0)
        c = _canon(n, cap, aliases)
        if c is None:
            raise ValueError(f"used[{n}]: неизвестный ресурс")
        if v:
            used[c] = used.get(c, 0) + v
    if type(s["tasks"]) is not list:
        raise ValueError("tasks: нужен список")
    tasks, ids = [], set()
    for raw in s["tasks"]:
        if type(raw) is not dict:
            raise ValueError("задача: нужен объект")
        for k in _FIELDS:
            if k not in raw:
                raise ValueError(f"задача: нет поля {k}")
        tid = _text(raw["id"], "task.id")
        if tid in ids:
            raise ValueError(f"дубликат id задачи: {tid}")
        st = raw["state"]
        if type(st) is not str or st not in _STATES:
            raise ValueError(f"state[{tid}]: недопустимое состояние")
        prio = _int(raw["priority"], f"priority[{tid}]", 0)
        rs = raw["ready_since"]
        if rs is not None and _int(rs, f"ready_since[{tid}]") > now:
            raise ValueError(f"ready_since[{tid}] > now")
        rr = _int(raw["recheck_at"], f"recheck_at[{tid}]")
        rrres = raw["resources"]
        if type(rrres) is not dict:
            raise ValueError(f"resources[{tid}]: нужен объект")
        res, unknown = {}, set()
        for n, q in rrres.items():
            n = _text(n, f"resources[{tid}]")
            q = _int(q, f"resources[{tid}][{n}]", 1)
            c = _canon(n, cap, aliases)
            if c is None:
                unknown.add(n)
            else:
                res[c] = res.get(c, 0) + q
        rd = raw["deps"]
        if type(rd) is not list:
            raise ValueError(f"deps[{tid}]: нужен список")
        deps, seen = [], set()
        for d in rd:
            d = _text(d, f"deps[{tid}]")
            if d in seen:
                raise ValueError(f"deps[{tid}]: дубликат {d}")
            seen.add(d)
            deps.append(d)
        t = {"id": tid, "project": _text(raw["project"], f"project[{tid}]"),
             "group": _text(raw["group"], f"group[{tid}]"), "state": st,
             "eligible": _flag(raw["eligible"], f"eligible[{tid}]"),
             "urgent": _flag(raw["urgent"], f"urgent[{tid}]"), "priority": prio,
             "ready_since": rs, "resources": dict(sorted(res.items())),
             "unknown": sorted(unknown), "deps": sorted(deps),
             "owner": _text(raw["owner"], f"owner[{tid}]"), "recheck_at": rr}
        tasks.append(t)
        ids.add(tid)
    by_id = {t["id"]: t for t in tasks}
    for t in tasks:
        for d in t["deps"]:
            if d not in by_id:
                raise ValueError(f"deps[{t['id']}]: неизвестная задача {d}")
    indeg = {t["id"]: len(t["deps"]) for t in tasks}
    kids = {t["id"]: [] for t in tasks}
    for t in tasks:
        for d in t["deps"]:
            kids[d].append(t["id"])
    stack = [i for i, n in indeg.items() if n == 0]
    seen = 0
    while stack:
        i = stack.pop()
        seen += 1
        for k in kids[i]:
            indeg[k] -= 1
            if indeg[k] == 0:
                stack.append(k)
    if seen != len(tasks):
        raise ValueError("deps: обнаружен цикл зависимостей")
    tasks.sort(key=lambda t: t["id"])
    return {"tick_id": tick, "now": now, "policy_version": "1", "limit": limit,
            "capacity": dict(sorted(cap.items())), "used": dict(sorted(used.items())),
            "aliases": dict(sorted(aliases.items())), "tasks": tasks}

def _digest(norm):
    raw = json.dumps(norm, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()

def _prior(p):
    """Проверяет JSON-память прошлого такта или прошлый ответ целиком."""
    if p is None:
        return None
    if type(p) is not dict:
        raise ValueError("неверный prior")
    if "state" in p and "schema" not in p:
        p = p["state"]
    if type(p) is not dict or p.get("schema") != _SCHEMA:
        raise ValueError("неверный prior: schema")
    dg = p.get("digest")
    if type(dg) is not str or len(dg) != 64 or any(c not in "0123456789abcdef" for c in dg):
        raise ValueError("неверный prior: digest")
    rg = p.get("groups")
    if type(rg) is not dict:
        raise ValueError("неверный prior: groups")
    groups = {}
    for g, gs in rg.items():
        g = _text(g, "prior.groups")
        if type(gs) is not dict or type(gs.get("misses")) is not int or not 0 <= gs["misses"] <= 3:
            raise ValueError("неверный prior: группа")
        lp = gs.get("last_project")
        if lp is not None:
            lp = _text(lp, "prior.last_project")
        groups[g] = {"misses": gs["misses"], "last_project": lp}
    rs = p.get("seen")
    if type(rs) is not dict:
        raise ValueError("неверный prior: seen")
    seen = {}
    for k, v in rs.items():
        k = _text(k, "prior.seen")
        if type(v) is not str or len(v) != 64 or any(c not in "0123456789abcdef" for c in v):
            raise ValueError("неверный prior: seen.digest")
        seen[k] = v
    tick_id = _text(p.get("tick_id"), "prior.tick_id")
    if seen.get(tick_id) != dg:
        raise ValueError("неверный prior: seen не содержит последний такт")
    return {"schema": _SCHEMA, "tick_id": tick_id,
            "digest": dg, "now": _int(p.get("now"), "prior.now"), "groups": groups,
            "seen": seen}

def _age(v):
    return (1, 0) if v is None else (0, v)

def _normal(t):
    return (t["priority"], _age(t["ready_since"]), t["id"])

def _forced(ords, last):
    oldest = min(_age(t["ready_since"]) for t in ords)
    tied = [t for t in ords if _age(t["ready_since"]) == oldest]
    projects = sorted({t["project"] for t in tied})
    proj = next((p for p in projects if last is None or p > last), projects[0])
    return min((t for t in tied if t["project"] == proj), key=_normal)

def _best_ordinary(ords, last):
    best = min((t["priority"], _age(t["ready_since"])) for t in ords)
    tied = [t for t in ords if (t["priority"], _age(t["ready_since"])) == best]
    projects = sorted({t["project"] for t in tied})
    proj = next((p for p in projects if last is None or p > last), projects[0])
    return min((t for t in tied if t["project"] == proj), key=_normal)

def _fit(t, cap, used, reserved):
    return all(used.get(r, 0) + reserved.get(r, 0) + q <= cap[r]
               for r, q in t["resources"].items())

def _cand_key(c):
    t, mode, _, _ = c
    if mode == "forced":
        return (0, _age(t["ready_since"]), t["priority"], t["id"])
    return (1 if mode == "urgent" else 2, t["priority"], _age(t["ready_since"]), t["id"])

def schedule(snapshot, prior=None):
    """Делает теневой выбор на такт; ничего не исполняет и не мутирует входы."""
    n = _normalize(snapshot)
    tick, now, limit = n["tick_id"], n["now"], n["limit"]
    cap, used, tasks = n["capacity"], n["used"], n["tasks"]
    digest, old = _digest(n), _prior(prior)
    if old and now < old["now"]:
        raise ValueError("регресс now относительно prior")
    seen = dict(old["seen"]) if old and now == old["now"] else {}
    if tick in seen:
        if digest != seen[tick]:
            raise ValueError("конфликт tick_id: изменено нормализованное содержимое")
        dec = {t["id"]: {"code": "duplicate", "reason": "повтор такта: новых назначений нет",
                         "owner": t["owner"], "recheck_at": t["recheck_at"]} for t in tasks}
        return {"selected": [], "decisions": dec, "reserved": {}, "executable": False,
                "state": {**old, "groups": {g: dict(v) for g, v in old["groups"].items()}}}
    seen[tick] = digest
    groups = {g: dict(v) for g, v in old["groups"].items()} if old else {}
    by_group, done = {}, {t["id"] for t in tasks if t["state"] == "done"}
    for t in tasks:
        by_group.setdefault(t["group"], []).append(t)

    def ready(t):
        return (t["state"] == "ready" and t["eligible"] and not t["unknown"]
                and all(d in done for d in t["deps"]))

    selected, chosen, reserved = [], set(), {}
    while len(selected) < limit:
        cands = []
        for g in sorted(by_group):
            comp = [t for t in by_group[g]
                    if t["id"] not in chosen and ready(t) and _fit(t, cap, used, reserved)]
            if not comp:
                continue
            urg = [t for t in comp if t["urgent"]]
            ords = [t for t in comp if not t["urgent"]]
            gs = groups.setdefault(g, {"misses": 0, "last_project": None})
            if urg and ords and gs["misses"] >= 3:
                cands.append((_forced(ords, gs["last_project"]), "forced", True, g))
            elif urg:
                cands.append((min(urg, key=_normal), "urgent", bool(ords), g))
            else:
                cands.append((_best_ordinary(ords, gs["last_project"]), "ordinary", True, g))
        if not cands:
            break
        t, mode, has_ord, g = min(cands, key=_cand_key)
        selected.append(t["id"])
        chosen.add(t["id"])
        for r, q in t["resources"].items():
            reserved[r] = reserved.get(r, 0) + q
        gs = groups[g]
        if mode == "urgent":
            if has_ord:
                gs["misses"] += 1
        else:
            gs["misses"] = 0
            gs["last_project"] = t["project"]

    selected_ids, decisions = set(selected), {}
    for t in tasks:
        tid = t["id"]
        unmet = [d for d in t["deps"] if d not in done]
        if tid in selected_ids:
            code, reason = "selected", "назначена в текущем такте"
        elif t["state"] != "ready":
            code, reason = "not_ready", f"состояние: {t['state']}"
        elif not t["eligible"]:
            code, reason = "ineligible", "нет внешнего допуска"
        elif t["unknown"]:
            code, reason = "unknown_resource", "неизвестный ресурс: " + ", ".join(t["unknown"])
        elif unmet:
            code, reason = "dependency", "не завершены зависимости: " + ", ".join(unmet)
        elif not _fit(t, cap, used, reserved):
            short = sorted(r for r, q in t["resources"].items()
                           if used.get(r, 0) + reserved.get(r, 0) + q > cap[r])
            code, reason = "capacity", "не хватает ёмкости: " + ", ".join(short)
        elif len(selected) >= limit:
            code, reason = "limit", "исчерпан лимит такта"
        else:
            code, reason = "deferred", "не выбран по приоритету или очереди"
        decisions[tid] = {"code": code, "reason": reason,
                          "owner": t["owner"], "recheck_at": t["recheck_at"]}
    state = {"schema": _SCHEMA, "tick_id": tick, "digest": digest, "now": now,
             "seen": {k: seen[k] for k in sorted(seen)},
             "groups": {g: dict(groups[g]) for g in sorted(groups)}}
    return {"selected": selected, "decisions": decisions,
            "reserved": {r: reserved[r] for r in sorted(reserved)},
            "executable": False, "state": state}
