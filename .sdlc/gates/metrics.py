#!/usr/bin/env python3
"""Метрики процесса из журнала событий: базовая линия, с которой сравнивают правки ядра.

    metrics.py <knowledge> [<id> ...] [--all] [--json]

Только чтение: ничего не записывает и решений не принимает. По каждому change считает время по стадиям, возвраты,
раунды ревью, вердикты ролей и долю pass с первой попытки, ожидание решений людей, STOP, результаты гейтов, ADR и
расход токенов (поле usage событий), прогоны ролей (события role-run гейта role_run) и сколько входов в in-test после
pass Verifier закончились возвратом. Время считается только между записанными переходами: события с
trust=reconstructed восстановлены из git при миграции с v3, их моменты неточны, поэтому в длительности они не входят
и показаны отдельным числом. Текущая стадия показана отдельно, в сумму по стадиям не входит.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import statistics
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change  # noqa: E402

# Порядок стадий нужен только чтобы отличить возврат от движения вперёд.
ORDER = ["draft", "sa-review", "qa-review", "arch-review", "ready-for-dev", "in-delivery", "in-dev", "in-test",
         "in-release", "released", "archived"]
RANK = {s: i for i, s in enumerate(ORDER)}


def moment(e: dict) -> dt.datetime | None:
    try:
        t = dt.datetime.fromisoformat(str(e.get("occurred_at")))
    except ValueError:
        return None
    return t if t.tzinfo else None


def hours(a: dt.datetime | None, b: dt.datetime | None) -> float | None:
    return round((b - a).total_seconds() / 3600, 2) if a and b and b >= a else None


def is_return(frm: str | None, to: str) -> bool:
    if to == "rework":
        return True
    return frm in RANK and to in RANK and RANK[to] < RANK[frm]


def collect(ch: Change, now: dt.datetime | None = None) -> dict:
    now = now or dt.datetime.now(dt.timezone.utc)
    events = ch.events()
    status = ch.status()
    transitions = [(i, e) for i, e in enumerate(events) if e.get("kind") == "status-transition"]
    recorded = lambda e: e.get("trust") != "reconstructed"  # noqa: E731

    stage_hours: dict[str, float] = {}
    visits: dict[str, int] = {}
    returns: dict[str, int] = {}
    for n, (_, e) in enumerate(transitions):
        st = e.get("stage") or {}
        frm, to = st.get("from"), st.get("to")
        visits[to] = visits.get(to, 0) + 1
        if is_return(frm, to):
            key = f"{frm} → {to}"
            returns[key] = returns.get(key, 0) + 1
        if n + 1 < len(transitions):
            nxt = transitions[n + 1][1]
            spent = hours(moment(e), moment(nxt)) if recorded(e) and recorded(nxt) else None
            if spent is not None:
                stage_hours[to] = round(stage_hours.get(to, 0) + spent, 2)

    # Вердикты: визит стадии — от перехода до следующего перехода; первая попытка — первый вердикт роли за визит.
    verdicts: dict[str, dict] = {}
    first_seen: set[tuple] = set()
    human_waits: list[float] = []
    anchor: dt.datetime | None = None  # последний шаг процесса, после которого ждут человека
    visit = -1
    for e in events:
        kind = e.get("kind")
        actor = e.get("actor") or {}
        if kind == "status-transition":
            visit += 1
            anchor = moment(e)
            continue
        if kind != "verdict":
            continue
        human = actor.get("agent") is False
        role = f"{actor.get('role')}{' (человек)' if human else ''}"
        row = verdicts.setdefault(role, {"total": 0, "pass": 0, "fail": 0, "unknown": 0, "stop": 0, "first": 0, "first_pass": 0})
        out = e.get("outcome") or "unknown"
        row["total"] += 1
        row[out] = row.get(out, 0) + 1
        key = (role, (e.get("stage") or {}).get("to"), (e.get("refs") or {}).get("service"), visit)
        if key not in first_seen and not (e.get("refs") or {}).get("carried_from"):
            first_seen.add(key)
            row["first"] += 1
            row["first_pass"] += out == "pass"
        if human:
            waited = hours(anchor, moment(e)) if recorded(e) else None
            if waited is not None:
                human_waits.append(waited)
        elif out == "pass":
            anchor = moment(e) or anchor

    runs: dict[str, dict] = {}
    for e in events:
        if e.get("kind") == "role-run":
            r = runs.setdefault((e.get("actor") or {}).get("role") or "?", {"runs": 0, "not_completed": 0, "seconds": 0, "input_tokens": 0,
                                                                         "output_tokens": 0, "cached_tokens": 0})
            refs, u = e.get("refs") or {}, e.get("usage") or {}
            r["runs"] += 1
            r["not_completed"] += refs.get("exit") != "completed"
            r["seconds"] += refs.get("seconds") or 0
            for k in ("input_tokens", "output_tokens", "cached_tokens"):
                r[k] += u.get(k) or 0

    gates: dict[str, dict] = {}
    usage = {"events": 0, "input_tokens": 0, "output_tokens": 0, "cached_tokens": 0, "cost": 0.0}
    for e in events:
        if e.get("kind") == "gate-result":
            g = gates.setdefault(e.get("gate_id") or "?", {"pass": 0, "fail": 0, "unknown": 0, "stop": 0})
            g[e.get("outcome") or "unknown"] = g.get(e.get("outcome") or "unknown", 0) + 1
        u = e.get("usage")
        if u:
            usage["events"] += 1
            for k in ("input_tokens", "output_tokens", "cached_tokens", "cost"):
                usage[k] += u.get(k) or 0

    decisions = ch.decisions()
    first_in = lambda stage: next((moment(e) for _, e in transitions if (e.get("stage") or {}).get("to") == stage and recorded(e)), None)  # noqa: E731
    last_t = transitions[-1][1] if transitions else None
    return {
        "id": ch.id,
        "route": status.get("route") or (ch.spec().get("route") if ch.exists() else None),
        "status": status.get("status"),
        "events": len(events),
        "reconstructed": sum(1 for e in events if not recorded(e)),
        "transitions": len(transitions),
        "returns": returns,
        "returns_total": sum(returns.values()),
        "visits": visits,
        "stage_hours": stage_hours,
        "current_stage_hours": hours(moment(last_t), now) if last_t and recorded(last_t) else None,
        "review_rounds": status.get("review_rounds", 0),
        "arch_rounds": status.get("arch_rounds", 0),
        "loop_rounds": sum(1 for e in events if e.get("kind") == "review-round"),
        "verdicts": verdicts,
        "human_decisions": len(human_waits),
        "human_wait_hours": round(sum(human_waits), 2),
        "human_wait_max_hours": max(human_waits) if human_waits else None,
        "stops": sum(1 for e in events if e.get("kind") == "stop"),
        "gates": gates,
        "adr": len(decisions),
        "adr_human": sum(1 for d in decisions if d.get("decider")),
        "adr_open": sum(1 for d in decisions if d.get("status") in ("open", "proposed")),
        "usage": usage,
        "runs": runs,
        # Калибровка Verifier по истории: вход в in-test требует его pass; возврат оттуда — дефект, который pass не удержал.
        "in_test_entries": sum(1 for _, e in transitions if (e.get("stage") or {}).get("to") == "in-test" and recorded(e)),
        "in_test_returns": sum(1 for _, e in transitions if (e.get("stage") or {}).get("from") == "in-test" and recorded(e)
                               and is_return("in-test", (e.get("stage") or {}).get("to"))),
        "hours_ready_to_test": hours(first_in("ready-for-dev"), first_in("in-test")),
        "hours_total": hours(next((moment(e) for e in events if recorded(e) and moment(e)), None),
                             next((moment(e) for e in reversed(events) if recorded(e) and moment(e)), None)),
    }


def fmt_h(h: float | None) -> str:
    if h is None:
        return "—"
    return f"{h:.1f} ч" if h < 48 else f"{h / 24:.1f} дн"


def render(m: dict) -> str:
    lines = [f"{m['id']}: маршрут {m['route']}, стадия {m['status']}, событий {m['events']}"
             + (f" (восстановлено из v3: {m['reconstructed']})" if m["reconstructed"] else "")]
    lines.append(f"  переходов {m['transitions']}, возвратов {m['returns_total']}"
                 + (": " + ", ".join(f"{k} ×{v}" for k, v in sorted(m["returns"].items())) if m["returns"] else ""))
    if m["stage_hours"]:
        lines.append("  время по стадиям: " + ", ".join(f"{s} {fmt_h(h)}" for s, h in sorted(m["stage_hours"].items(), key=lambda x: RANK.get(x[0], 99))))
    lines.append(f"  текущая стадия длится {fmt_h(m['current_stage_hours'])}; от первого события до последнего {fmt_h(m['hours_total'])}; "
                 f"от ready-for-dev до in-test {fmt_h(m['hours_ready_to_test'])}")
    lines.append(f"  раунды ревью: qa-review {m['review_rounds']}, arch-review {m['arch_rounds']}, петля между агентами {m['loop_rounds']}; STOP {m['stops']}")
    for role, v in sorted(m["verdicts"].items()):
        share = f", pass с первой попытки {v['first_pass']} из {v['first']}" if v["first"] else ""
        lines.append(f"  вердикты {role}: всего {v['total']}, pass {v['pass']}, fail {v['fail']}, unknown {v['unknown']}{share}")
    if m["in_test_entries"]:
        lines.append(f"  входов в in-test после pass verifier: {m['in_test_entries']}, из них закончились возвратом: {m['in_test_returns']}")
    lines.append(f"  решения людей в журнале: {m['human_decisions']}, ожидание суммарно {fmt_h(m['human_wait_hours'] if m['human_decisions'] else None)}, "
                 f"максимум {fmt_h(m['human_wait_max_hours'])}")
    lines.append(f"  ADR: {m['adr']}, из них решает человек {m['adr_human']}, открыто {m['adr_open']}")
    if m["gates"]:
        lines.append("  гейты: " + ", ".join(f"{g} pass {r['pass']} / fail {r['fail']}" + (f" / unknown {r['unknown']}" if r["unknown"] else "")
                                             for g, r in sorted(m["gates"].items())))
    u = m["usage"]
    lines.append(f"  токены: событий с usage {u['events']} из {m['events']}"
                 + (f", вход {u['input_tokens']}, выход {u['output_tokens']}, стоимость {u['cost']}" if u["events"] else " — расход не учитывается"))
    for role, r in sorted(m["runs"].items()):
        lines.append(f"  прогоны {role}: {r['runs']}, не завершено {r['not_completed']}, {r['seconds'] // 60} мин, "
                     f"вход {r['input_tokens']}, выход {r['output_tokens']}, из кеша {r['cached_tokens']}")
    return "\n".join(lines)


def summary(rows: list[dict]) -> str:
    med = lambda xs: fmt_h(statistics.median(xs)) if xs else "—"  # noqa: E731
    return (f"итого change: {len(rows)}; возвратов {sum(r['returns_total'] for r in rows)}; STOP {sum(r['stops'] for r in rows)}; "
            f"медиана от ready-for-dev до in-test {med([r['hours_ready_to_test'] for r in rows if r['hours_ready_to_test'] is not None])}; "
            f"медиана ожидания решения человека на change {med([r['human_wait_hours'] for r in rows if r['human_decisions']])}")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("knowledge", type=Path)
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--all", action="store_true", help="все change с журналом событий")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    ids = list(a.ids)
    if a.all or not ids:
        root = a.knowledge / "requirements"
        ids = sorted(p.name for p in root.iterdir() if (p / "events.jsonl").is_file()) if root.is_dir() else []
    rows = []
    for cid in ids:
        ch = Change(a.knowledge, cid)
        if not ch.events_path.is_file():
            print(f"STOP: у {cid} нет {ch.events_path}", file=sys.stderr)
            return 1
        rows.append(collect(ch))
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
        return 0
    for r in rows:
        print(render(r))
    if len(rows) > 1:
        print(summary(rows))
    return 0


if __name__ == "__main__":
    sys.exit(main())
