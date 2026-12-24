"""Теневой расчёт интервалов и исходов поставки по журналу событий.

Чистая функция timeline: без I/O и часов, не меняет вход. Длительности —
секунды по occurred_at; при нехватке фактов интервал равен None.
"""
from copy import deepcopy
from datetime import datetime, timezone
import json
import re

_KINDS = frozenset(("scope", "ready", "started", "finished", "wait_start",
                     "wait_end", "returned", "accepted", "withdrawn", "revoked"))
_TS = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$")
_REQ = ("event_id", "delivery_id", "item_id", "scope_version", "evidence_ref")
def _str(value):
    return isinstance(value, str) and bool(value)
def _time(value, field):
    if not isinstance(value, str) or not _TS.fullmatch(value):
        raise ValueError(f"{field}: нужен строгий UTC ISO8601 Z")
    try: return datetime.fromisoformat(value[:-1]).replace(tzinfo=timezone.utc)
    except ValueError as exc: raise ValueError(f"{field}: некорректное время") from exc
def _duration(start, end):
    if start is None or end is None: return None, False
    return (None, True) if end < start else (round((end - start).total_seconds(), 6), False)
def _usable(ready, ev, cycle):
    return bool(ready) and ready["scope_version"] == ev["scope_version"] and ready["cycle"] == cycle
def _gap(gaps, reason, ev, start_id=None, start_ref=None):
    ids = ([start_id] if start_id else []) + [ev["event_id"]]
    refs = ([start_ref] if start_ref else []) + [ev["evidence_ref"]]
    gaps.append({"reason": reason, "item_id": ev["item_id"], "scope_version": ev["scope_version"],
                 "duration": None, "event_id": ev["event_id"], "evidence_ref": ev["evidence_ref"],
                 "event_ids": ids, "evidence_refs": refs})
def _record(ev, attempt=None):
    rec = {"item_id": ev["item_id"], "scope_version": ev["scope_version"],
           "start_event_id": ev["event_id"], "start_observed_at": ev["observed_at"],
           "start_occurred_at": ev["occurred_at"], "start_evidence_ref": ev["evidence_ref"],
           "end_event_id": None, "end_observed_at": None, "end_occurred_at": None,
           "end_evidence_ref": None, "duration": None, "status": "open"}
    if attempt is not None: rec["attempt_id"] = attempt
    return rec
def _close(rec, ev, duration):
    rec.update(end_event_id=ev["event_id"], end_observed_at=ev["observed_at"],
               end_occurred_at=ev["occurred_at"], end_evidence_ref=ev["evidence_ref"],
               duration=duration, status="finished")
def _span(ev, ready, duration):
    return {"item_id": ev["item_id"], "scope_version": ev["scope_version"],
            "start_event_id": ready["event_id"], "end_event_id": ev["event_id"],
            "start_evidence_ref": ready["evidence_ref"], "end_evidence_ref": ev["evidence_ref"],
            "start_occurred_at": ready["occurred_at"], "end_occurred_at": ev["occurred_at"],
            "duration": duration}
def _outcome(kind, ev):
    return {"kind": kind, "item_id": ev["item_id"], "scope_version": ev["scope_version"],
            "event_id": ev["event_id"], "occurred_at": ev["occurred_at"],
            "observed_at": ev["observed_at"], "evidence_ref": ev["evidence_ref"]}

def timeline(events):
    """Рассчитать интервалы и исходы исторического журнала поставки."""
    if not isinstance(events, (list, tuple)): raise ValueError("events: ожидается список событий")
    scopes, attempts, waits, r2s, r2a, outcomes, gaps, primary = [], [], [], [], [], [], [], []
    seen, states, by_start, by_identity, meta = {}, {}, {}, {}, {}
    versions, delivery, last_obs = {}, None, None
    for ev in events:
        if not isinstance(ev, dict): raise ValueError("событие должно быть словарём")
        eid = ev.get("event_id")
        if not _str(eid): raise ValueError("event_id: непустая строка")
        if eid in seen:
            if seen[eid] != json.dumps(ev, sort_keys=True): raise ValueError("конфликт event_id")
            continue
        for field in _REQ:
            if not _str(ev.get(field)): raise ValueError(f"{field}: непустая строка")
        kind = ev.get("kind")
        if kind not in _KINDS: raise ValueError("неизвестный вид события")
        if kind in ("started", "finished") and not _str(ev.get("attempt_id")): raise ValueError("attempt_id: непустая строка")
        members = ev.get("members")
        if kind == "scope":
            if not isinstance(members, (list, tuple)) or any(not _str(x) for x in members):
                raise ValueError("members: список непустых строк")
            if len(set(members)) != len(members):
                raise ValueError("members: дубликаты членов")
        if "occurred_at" not in ev: raise ValueError("occurred_at: обязательное поле")
        obs = _time(ev.get("observed_at"), "observed_at")
        occ = None if ev["occurred_at"] is None else _time(ev["occurred_at"], "occurred_at")
        if delivery is not None and ev["delivery_id"] != delivery: raise ValueError("событие чужой поставки")
        delivery = delivery or ev["delivery_id"]
        if last_obs is not None and obs < last_obs: raise ValueError("обратное время чтения")
        if occ is not None and occ > obs: raise ValueError("факт из будущего")
        last_obs, seen[eid] = obs, json.dumps(ev, sort_keys=True)
        primary.append(deepcopy(ev))
        item = ev["item_id"]
        st = states.setdefault(item, {"cycle": 0, "version": None, "ready": None, "accepted": False,
                                      "waits": [], "accepted_versions": set()})
        if kind == "scope":
            known = versions.setdefault(item, {})
            if ev["scope_version"] in known and known[ev["scope_version"]] != list(members):
                raise ValueError("конфликт состава под тем же номером версии")
            known[ev["scope_version"]] = list(members)
            scopes.append({"item_id": item, "scope_version": ev["scope_version"],
                           "members": list(members), "event_id": eid,
                           "occurred_at": ev["occurred_at"], "observed_at": ev["observed_at"],
                           "evidence_ref": ev["evidence_ref"]})
            st.update(cycle=st["cycle"] + 1, version=ev["scope_version"],
                      ready=None, accepted=False, waits=[])
            continue
        foreign = st["version"] is not None and ev["scope_version"] != st["version"]
        if kind == "ready":
            if not foreign:
                st["ready"] = {"event_id": eid, "evidence_ref": ev["evidence_ref"],
                               "scope_version": ev["scope_version"], "cycle": st["cycle"],
                               "occurred_at": ev["occurred_at"], "time": occ}
            continue
        if kind == "started":
            if foreign:
                continue
            key = (item, ev["attempt_id"], ev["scope_version"], st["cycle"])
            if key in by_start:
                old = by_start[key]
                _gap(gaps, "attempt_already_started", ev, old["start_event_id"], old["start_evidence_ref"])
            else:
                rec = _record(ev, ev["attempt_id"])
                by_start[key] = rec
                by_identity[(item, ev["attempt_id"], ev["scope_version"])] = rec
                attempts.append(rec)
                meta[key] = occ
                ready = st["ready"]
                if _usable(ready, ev, st["cycle"]):
                    dur, bad = _duration(ready["time"], occ)
                    r2s.append(_span(ev, ready, dur))
                    if bad:
                        _gap(gaps, "inverted_ready_to_start", ev, ready["event_id"], ready["evidence_ref"])
            continue
        if kind == "finished":
            key = (item, ev["attempt_id"], ev["scope_version"], st["cycle"])
            rec = by_start.get(key)
            if rec is None:
                other = by_identity.get((item, ev["attempt_id"], ev["scope_version"]))
                if other is None:
                    _gap(gaps, "finished_without_start", ev)
                else:
                    _gap(gaps, "finished_for_other_version_or_cycle", ev,
                         other["start_event_id"], other["start_evidence_ref"])
            elif rec["status"] != "open":
                _gap(gaps, "attempt_already_finished", ev, rec["start_event_id"], rec["start_evidence_ref"])
            else:
                dur, bad = _duration(meta[key], occ)
                _close(rec, ev, dur)
                if bad:
                    _gap(gaps, "inverted_attempt", ev, rec["start_event_id"], rec["start_evidence_ref"])
            continue
        if kind == "wait_start":
            if foreign:
                continue
            rec = _record(ev); waits.append(rec)
            st["waits"].append((ev["scope_version"], rec, occ))
            continue
        if kind == "wait_end":
            if foreign:
                continue
            pos = next((i for i in range(len(st["waits"]) - 1, -1, -1) if st["waits"][i][0] == ev["scope_version"]), None)
            if pos is None:
                _gap(gaps, "wait_end_without_start", ev)
            else:
                _, rec, start_time = st["waits"].pop(pos)
                dur, bad = _duration(start_time, occ)
                _close(rec, ev, dur)
                if bad:
                    _gap(gaps, "inverted_wait", ev, rec["start_event_id"], rec["start_evidence_ref"])
            continue
        if kind == "accepted":
            if foreign:
                continue
            ready = st["ready"]
            usable = _usable(ready, ev, st["cycle"])
            dur, bad = _duration(ready["time"], occ) if usable else (None, False)
            if st["accepted"]:
                _gap(gaps, "acceptance_already_used", ev)
            elif not usable:
                _gap(gaps, "acceptance_without_ready", ev)
            elif ev["scope_version"] in st["accepted_versions"]:
                _gap(gaps, "acceptance_already_used", ev)
            elif bad:
                _gap(gaps, "acceptance_before_ready", ev, ready["event_id"], ready["evidence_ref"])
            else:
                r2a.append(_span(ev, ready, dur))
                outcomes.append({**_outcome("accepted", ev), "ready_event_id": ready["event_id"],
                                 "ready_evidence_ref": ready["evidence_ref"]})
                st["accepted"] = True
                st["accepted_versions"].add(ev["scope_version"])
            continue
        if foreign:
            continue
        outcomes.append(_outcome(kind, ev))
        st["accepted_versions"].discard(ev["scope_version"])
        st.update(ready=None, accepted=False, cycle=st["cycle"] + 1, waits=[])
    return {"delivery_id": delivery, "scope_history": scopes, "attempts": attempts,
            "waits": waits, "ready_to_start": r2s, "ready_to_accept": r2a,
            "outcomes": outcomes, "gaps": gaps, "events": primary}
