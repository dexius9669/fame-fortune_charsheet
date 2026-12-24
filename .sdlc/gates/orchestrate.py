"""Долгоживущий диспетчер v4. Состояние задачи восстанавливается из Git и журнала попыток SQLite."""
import argparse
import contextlib
import datetime as dt
import fcntl
import hashlib
import json
import os
import sqlite3
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import dispatch as D
from changelib import Change


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(encode(value).encode()).hexdigest()


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat()


@contextlib.contextmanager
def writer(state):
    state.mkdir(parents=True, exist_ok=True)
    with (state / "orchestrator.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise D.Stop("в этом каталоге состояния уже работает оркестратор") from None
        yield


def initialize(db, identity):
    db.executescript("""
        CREATE TABLE IF NOT EXISTS metadata (name TEXT PRIMARY KEY, value TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS attempts (
            id INTEGER PRIMARY KEY, cid TEXT NOT NULL, stage_entry TEXT NOT NULL, basis TEXT NOT NULL,
            state TEXT NOT NULL, started TEXT NOT NULL, finished TEXT, packet TEXT NOT NULL, result TEXT, resolution TEXT);
        CREATE INDEX IF NOT EXISTS change_attempt ON attempts(cid, stage_entry, basis);
    """)
    with db:
        db.execute("INSERT OR IGNORE INTO metadata VALUES ('identity', ?)", (encode(identity),))
    verify(db, identity)


def verify(db, identity):
    row = db.execute("SELECT value FROM metadata WHERE name='identity'").fetchone()
    if not row or json.loads(row[0]) != identity:
        raise D.Stop("журнал принадлежит другой версии, ветке или каталогу знаний: нужен его исходный checkout")


def save(db, name, value):
    with db:
        db.execute("INSERT OR REPLACE INTO metadata VALUES (?,?)", (name, encode(value)))


def failure_receipt(attempt, state, packet, result):
    """Факты на момент завершения. Для старого журнала доступны только ранее записанные поля."""
    runner = result.get("runner") or {}
    checks = result.get("rejected_checks") or []
    evidence = [f"orchestrator.sqlite3#attempts/{attempt}"]
    if state == "completed" and checks:
        reason = "; ".join(f"{c['event_id']} ({c['outcome']}): {c.get('reason') or 'причина в событии не указана'}" for c in checks)
        root = f"{result['observed_head']}:{packet['change']}"
        for c in checks:
            evidence.append(f"{root}/events.jsonl#{c['event_id']}")
            if c.get("report"):
                evidence.append(f"{root}/{c['report']}")
        retry = "Устранить замечания из перечисленных событий и предъявить изменённый вход для повторной проверки."
    elif state in ("running", "unknown"):
        reason = "; ".join(result.get("violations") or []) or result.get("message")
        exit_ = result.get("exit")
        if not reason and exit_ in ("timeout", "stalled"):
            label = "истёк срок работы" if exit_ == "timeout" else "истёк срок ожидания активности"
            limit = runner.get("limit_seconds")
            reason = f"Раннер остановлен: {label}" + (f" ({limit} с)" if limit is not None else "")
        if not reason and exit_ == "error":
            reason = "Раннер завершился с ошибкой"
            if runner.get("exit_code") is not None:
                reason += f" (код {runner['exit_code']})"
            if runner.get("diagnostic"):
                reason += f": {runner['diagnostic']}"
        reason = reason or "Исход попытки не зафиксирован; требуется сверка."
        retry = "Сверить возможные записи и коммиты; повтор разрешается через resolve --outcome retry с доказательством."
    elif state in ("blocked", "stale", "no_progress"):
        reason = result.get("message") or {"stale": "Входы изменились перед запуском.", "blocked": "Условия перехода не выполнены.",
                                           "no_progress": "Роль завершилась без изменений, событий и смены следующего шага."}[state]
        retry = ("Перепланировать шаг на актуальном снимке." if state == "stale" else
                 "Изменить входы, устранив указанную причину, либо зафиксировать основание через resolve --outcome retry.")
    else:
        return None
    evidence.extend(runner[k] for k in ("log", "stdout") if runner.get(k))
    observation = {key: result[key] for key in ("exit", "runner", "violations", "message", "observed_head", "rejected_checks") if key in result}
    return {"attempt": attempt, "stage": packet["inputs"]["stage"], "role": packet["inputs"]["role"],
            "input_head": packet["head"], "reason": reason, "evidence": evidence, "retry_condition": retry,
            "observation": observation}


def read_attempt(row):
    entry = dict(row)
    for key in ("packet", "result", "resolution"):
        if entry[key] is not None:
            entry[key] = json.loads(entry[key])
    resolution = entry["resolution"] or {}
    result = entry["result"] or {}
    original = resolution.get("from", entry["state"])
    failure = result.get("failure") or failure_receipt(entry["id"], original, entry["packet"], result)
    if not failure and resolution and (resolution.get("reason") or entry["state"] == "retry"):
        failure = {"attempt": entry["id"], "input_head": entry["packet"]["head"],
                   "stage": entry["packet"]["inputs"]["stage"], "role": entry["packet"]["inputs"]["role"],
                   "reason": resolution.get("reason") or "После сверки оператор назначил повтор завершённого шага.",
                   "evidence": [f"orchestrator.sqlite3#attempts/{entry['id']}"]}
    if failure and resolution:
        condition = ("Оператор подтвердил применение; повтор этой попытки закрыт." if entry["state"] == "applied"
                     else resolution.get("retry_condition") or "Оператор разрешил повтор после сверки; действуют гейты и бюджет стадии.")
        failure = {**failure, "resolution": entry["state"], "retry_condition": condition,
                   "evidence": [*failure["evidence"], resolution["evidence"]]}
        if resolution.get("reason"):
            failure["reason"] = resolution["reason"]
    entry["failure"] = failure
    return entry


def prior_failure(db, cid):
    # Аренда и успешный переход стадии не доставляют информацию роли.
    for row in db.execute("SELECT * FROM attempts WHERE cid=? AND state != 'leased' ORDER BY id DESC", (cid,)):
        entry = read_attempt(row)
        if entry["failure"]:
            return entry["failure"]
        if entry["packet"]["inputs"]["action"] == "run":
            break
    return None


def scope_predicate(selected):
    if selected is None:
        return "1", ()
    return "cid IN (" + ",".join("?" for _ in selected) + ")", tuple(sorted(selected))


def checkpoint_key(a):
    if a.epic is None and not a.change:
        return "checkpoint"
    return "checkpoint:" + encode([a.epic, sorted(set(a.change or []))])


def report(db, attempt_id=None, selected=None, checkpoint="checkpoint"):
    saved = dict(db.execute("SELECT name, value FROM metadata WHERE name IN ('identity',?)", (checkpoint,)))
    where, params = scope_predicate(selected)
    total = db.execute(f"SELECT COUNT(*) FROM attempts WHERE {where}", params).fetchone()[0]
    if attempt_id is not None:
        rows = db.execute(f"SELECT * FROM attempts WHERE id=? AND {where}", (attempt_id, *params))
    else:
        rows = db.execute(f"SELECT * FROM (SELECT * FROM attempts WHERE {where} ORDER BY id DESC LIMIT 20) ORDER BY id", params)
    attempts = [read_attempt(r) for r in rows]
    unresolved = [dict(r) for r in db.execute(
        f"SELECT id,cid,state FROM attempts WHERE {where} AND state IN ('running','unknown') ORDER BY id", params)]
    if attempt_id is not None and not attempts:
        raise D.Stop(f"попытка {attempt_id} отсутствует в выбранной очереди")
    current = json.loads(saved.get(checkpoint, "null"))
    if selected is not None and current is not None:
        current["queue"] = [row for row in current["queue"] if row["id"] in selected]
    return {"unresolved": unresolved, "identity": json.loads(saved["identity"]), "checkpoint": current,
            "attempts": attempts, "total_attempts": total}


def packet(root, knowledge, row, head, policy, a):
    ch = Change(knowledge, row["id"])
    events = ch.events()
    entry = next((e["event_id"] for e in reversed(events) if e["kind"] == "status-transition"
                  and e["stage"]["to"] == row["stage"]), row["stage"])
    inputs = {key: row.get(key) for key in ("id", "route", "stage", "target", "role", "action", "waiting", "blockers")}
    decisions = D.git(root, "ls-tree", "-r", head, "--", str(ch.decisions_dir.relative_to(root)))
    # Расход и идентификаторы отдельных запусков не открывают той же роли новый раунд.
    evidence = {}
    for event in events:
        if event.get("kind") == "role-run":
            continue
        fact = {k: event[k] for k in ("kind", "actor", "stage", "outcome", "refs", "hashes", "reason") if k in event}
        evidence[(fact["kind"], encode(fact.get("actor")), encode(fact.get("stage")))] = digest(fact)
    handoff = row.get("role") == "dev" and any(b.startswith(D.T.DEV_FIX) for b in row["blockers"])
    try:
        services = D.service_revisions(root, ch, a.target, verifier=row.get("role") == "verifier" and row["action"] == "run",
                                       required=not handoff and getattr(a, "require_review_pins", False), handoff=handoff)
    except D.revisions.Stop:
        if not handoff:
            raise
        services = {}  # Ошибка ревизий уже в задании Dev; недостоверный SHA в квитанцию не попадёт.
    inputs.update(evidence=digest(sorted(evidence.items())), stage_entry=entry, spec=ch.spec_sha256(), intake=ch.intake_sha256(), decisions=digest(decisions),
                  services=services, policy=policy, note=hashlib.sha256(D.operator_note(a.note, row.get("role")).encode()).hexdigest())
    _, return_stamp = D.selected_return(a, row)
    if return_stamp:
        inputs["return_plan"] = return_stamp
    return {"head": head, "branch": a.branch, "change": str(ch.dir.relative_to(root)), "last_event": events[-1]["event_id"] if events else None,
            "event_count": len(events), "inputs": inputs, "basis": digest(inputs)}



def observe(db, a, state):
    root = D.repo_root(a.knowledge)
    head = D.git(root, "rev-parse", "HEAD")
    policy = digest(D.git(root, "ls-tree", "-r", head, "--", *D.POLICY_PATHS))
    rows = D.plan(a.knowledge, a.routes, a.roles, a.budget_runs, state, a.human_queue, a.remind_after,
                  a.escalate_after, fetch_age=a.fetch_age, advance=a.advance, selected=a.selected)
    eligible = []
    for row in sorted(rows, key=lambda r: r["id"]):
        cid = row["id"]
        try:
            p = packet(root, a.knowledge, row, head, policy, a)
        except D.revisions.Stop as exc:
            row.update(action="stopped", why=str(exc))
            continue
        row["context"] = {"change": p["change"], "spec": p["inputs"]["spec"], "intake": p["inputs"]["intake"],
                          "event": p["last_event"], "services": p["inputs"]["services"]}
        row["prior_failure"] = prior_failure(db, cid)
        pending = db.execute("SELECT id FROM attempts WHERE cid=? AND state IN ('running','unknown') ORDER BY id DESC LIMIT 1",
                             (cid,)).fetchone()
        if pending:
            row.update(action="reconcile", why=f"сверьте результат попытки {pending[0]} и выполните resolve")
            continue
        if row["action"] not in ("run", "advance"):
            continue
        previous = db.execute("SELECT id,state FROM attempts WHERE cid=? AND basis=? AND state != 'leased' ORDER BY id DESC LIMIT 1",
                              (cid, p["basis"])).fetchone()
        count = db.execute("SELECT COUNT(*) FROM attempts WHERE cid=? AND stage_entry=? AND state != 'leased'",
                           (cid, p["inputs"]["stage_entry"])).fetchone()[0]
        if previous and previous["state"] != "retry":
            row.update(action="stopped", why=f"входы и следующий шаг совпадают с попыткой {previous['id']}; требуется новое основание")
        elif row["action"] == "run" and count >= a.budget_runs:
            row.update(action="escalate", why=f"исчерпан бюджет {a.budget_runs} попыток на этом входе в стадию")
        else:
            eligible.append((row, p))
    return {"head": head, "queue": rows, "health": []}, eligible


def perform(db, a, state, row, p):
    prior = db.execute("SELECT id,state,packet,result FROM attempts WHERE cid=? ORDER BY id DESC LIMIT 1", (row["id"],)).fetchone()
    previous = None
    if prior:
        prior_inputs = json.loads(prior["packet"])["inputs"]
        last = json.loads(prior["result"] or "{}")
        previous = {"id": prior["id"], "stage": prior_inputs["stage"], "role": prior_inputs["role"], "state": prior["state"],
                    "head": last.get("observed_head"), "files": last.get("moved", []), "next": last.get("next")}
    if row["action"] == "run" and row.get("prior_failure"):
        p = {**p, "prior_failure": row["prior_failure"]}
    with db:
        attempt = db.execute("""INSERT INTO attempts(cid,stage_entry,basis,state,started,packet)
                                VALUES (?,?,?,'running',?,?)""",
                             (row["id"], p["inputs"]["stage_entry"], p["basis"], now(), encode(p))).lastrowid
    # После фиксации намерения обрыв оставляет running: следующему процессу запрещено повторять действие.
    if row["action"] == "advance":
        outcome, message = D.advance_result(a.knowledge, row, state, a.commit, expected=p, fallback=a.target)
        result = {"exit": outcome, "message": message}
    else:
        row = {**row, "attempt": f"op-{attempt}", "expected": p, "previous": previous}
        result = D.session(a.knowledge, row, a.runner, state, a, out=lambda *args: print(*args, file=sys.stderr))
        outcome = result["exit"]
    if outcome == "completed" and not result.get("violations"):
        status = ("no_progress" if row["action"] == "run" and not result.get("moved") and not result.get("events")
                  and result.get("next") == row["waiting"] else "completed")
    elif outcome in ("leased", "blocked", "stale"):
        status = outcome
    else:
        status = "unknown"
    if not result.get("observed_head"):
        result["observed_head"] = D.git(a.knowledge, "rev-parse", "HEAD")
    result["failure"] = failure_receipt(attempt, status, p, result)
    with db:
        db.execute("UPDATE attempts SET state=?, finished=?, result=? WHERE id=?",
                   (status, now(), encode(result), attempt))
    return status


def supervise(db, a, state, identity):
    steps = 0
    while True:
        with writer(state):
            rc, polling = cycle(db, a, state, identity, steps)
        if rc is not None:
            return rc
        if polling:
            time.sleep(a.watch)
        else:
            steps += 1


def cycle(db, a, state, identity, steps):
    if D.git(a.knowledge, "symbolic-ref", "--short", "-q", "HEAD", check=False) != identity["branch"]:
        raise D.Stop("текущая ветка сменилась во время работы")
    a.selected = D.selected_changes(a.knowledge, a.change, a.epic)
    checkpoint = checkpoint_key(a)
    errors = D.health(a.knowledge, a.runner, a.health_cmd)
    if D.git(D.repo_root(a.knowledge), "status", "--porcelain", "--", *D.POLICY_PATHS):
        errors.append("входные настройки диспетчера или каталог изменены в рабочем дереве: зафиксируйте изменения")
    if errors:
        saved = db.execute("SELECT value FROM metadata WHERE name=?", (checkpoint,)).fetchone()
        last = json.loads(saved[0]) if saved else {"queue": []}
        save(db, checkpoint, {**last, "health": errors, "health_checked": now()})
        return 3, False
    current, eligible = observe(db, a, state)
    within_limit = a.max_steps is None or steps < a.max_steps
    save(db, checkpoint, current)
    if within_limit and eligible:
        row, p = eligible[0]
        if row["action"] == "run" and not a.runner:
            raise D.Stop(f"{row['id']}: для роли {row['role']} укажите --runner или SDLC_DISPATCH_RUNNER")
        state_after = perform(db, a, state, row, p)
        if state_after != "leased":
            return None, False
    where, params = scope_predicate(a.selected)
    pending = db.execute(f"SELECT 1 FROM attempts WHERE {where} AND state IN ('unknown','running') LIMIT 1", params).fetchone()
    if pending:
        return 1, False
    if a.watch and within_limit:
        return None, True
    if any(row["action"] in ("stopped", "escalate") for row in current["queue"]):
        return 4, False
    return 0, False


def resolve(db, a):
    where, params = scope_predicate(a.selected)
    entry = db.execute(f"SELECT state FROM attempts WHERE id=? AND {where}", (a.attempt, *params)).fetchone()
    if not entry or entry["state"] not in ("running", "unknown", "completed", "no_progress", "blocked", "stale"):
        raise D.Stop("попытка отсутствует или уже разобрана")
    if not a.evidence.strip():
        raise D.Stop("укажите основание сверки")
    resolution = {"at": now(), "evidence": a.evidence.strip(), "from": entry["state"]}
    if a.reason is not None:
        if not a.reason.strip():
            raise D.Stop("--reason требует непустую причину")
        resolution["reason"] = a.reason.strip()
    if a.retry_condition is not None:
        if not a.retry_condition.strip():
            raise D.Stop("--retry-condition требует непустое условие")
        if a.outcome != "retry":
            raise D.Stop("--retry-condition применяется только к исходу retry")
        resolution["retry_condition"] = a.retry_condition.strip()
    with db:
        db.execute("UPDATE attempts SET state=?, resolution=? WHERE id=?",
                   (a.outcome, encode(resolution), a.attempt))


def main(argv=None):
    args = sys.argv[1:] if argv is None else list(argv)
    if args[:1] == ["report-copy"]:
        import report_copy
        return report_copy.cli("orchestrate", args[1:])
    cli = argparse.ArgumentParser(description=__doc__)
    subs = cli.add_subparsers(dest="cmd", required=True)
    for name in ("run", "status", "resolve"):
        p = subs.add_parser(name)
        p.add_argument("knowledge", type=Path)
        p.add_argument("--state-dir", type=Path)
        D.scope_options(p)
        if name == "run":
            D.plan_options(p)
            D.runner_options(p)
            p.set_defaults(commit=True)
            p.add_argument("--max-steps", type=int, help="предел действий за запуск (без --watch по умолчанию 16)")
            p.add_argument("--watch", type=int, default=0, metavar="SECONDS", help="ждать изменения входов между тактами")
        else:
            p.add_argument("--json", action="store_true")
            if name == "status":
                p.add_argument("--attempt", type=int, help="вывести указанную попытку вместо последних 20")
            if name == "resolve":
                p.add_argument("--attempt", type=int, required=True)
                p.add_argument("--outcome", choices=["applied", "retry"], required=True)
                p.add_argument("--evidence", required=True)
                p.add_argument("--reason", help="уточнённая при сверке причина")
                p.add_argument("--retry-condition", help="проверенное оператором основание для повтора")
    a = cli.parse_args(argv)
    a.knowledge = a.knowledge.resolve()
    try:
        root = D.repo_root(a.knowledge)
        state = D.state_dir(a.knowledge, a.state_dir).resolve()
        if state == root or root in state.parents:
            raise D.Stop("укажите каталог состояния за пределами рабочего дерева Git")
        identity = {"format": 1, "knowledge": str(a.knowledge),
                    "branch": D.git(root, "symbolic-ref", "--short", "-q", "HEAD", check=False)}
        if not identity["branch"]:
            raise D.Stop("для оркестратора нужна именованная ветка")
        a.branch = identity["branch"]
        a.selected = D.selected_changes(a.knowledge, a.change, a.epic)
        journal = state / "orchestrator.sqlite3"
        if a.cmd != "run" and not journal.is_file():
            raise D.Stop("журнал оркестратора ещё не создан")
        if a.cmd == "run":
            a.roles, a.routes = set(a.roles.split(",")), set(a.routes.split(","))
            if a.max_steps is None and not a.watch:
                a.max_steps = 16
            if (a.roles - set(D.RUNNABLE) or a.max_steps is not None and a.max_steps < 1
                    or min(a.budget_runs, a.timeout, a.idle) < 1 or min(a.watch, a.repairs) < 0 or a.poll <= 0):
                raise D.Stop("проверьте роли, интервал и бюджеты запуска")
        if a.cmd == "run":
            state.mkdir(parents=True, exist_ok=True)
        with contextlib.closing(sqlite3.connect(journal)) as db:
            db.row_factory = sqlite3.Row
            rc = 0
            if a.cmd == "run":
                with writer(state):
                    initialize(db, identity)
                rc = supervise(db, a, state, identity)
            else:
                verify(db, identity)
                if a.cmd == "resolve":
                    with writer(state):
                        resolve(db, a)
            with db:
                db.execute("BEGIN")
                data = report(db, getattr(a, "attempt", None), a.selected, checkpoint_key(a))
        if a.json:
            print(json.dumps(data, ensure_ascii=False, indent=1))
        else:
            current = data["checkpoint"] or {}
            print(D.render(current.get("queue", [])))
            for error in current.get("health", []):
                print(f"STOP: {error}")
            for entry in data["unresolved"]:
                print(f"{entry['cid']}, попытка {entry['id']}: {entry['state']}")
            if data["attempts"]:
                last = data["attempts"][-1]
                print(f"Попыток: {data['total_attempts']}. Последняя: {last['id']} {last['cid']} {last['state']}")
        return rc
    except (OSError, sqlite3.Error, D.Stop, ValueError) as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
