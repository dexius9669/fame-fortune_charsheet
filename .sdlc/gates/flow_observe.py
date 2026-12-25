#!/usr/bin/env python3
"""Наблюдение за отклонениями процесса в ходе работы: очередь оркестратора и журнал change, только чтение

    flow_observe.py <knowledge> [--state-dir DIR] [--change ID]... [--json] [--log FILE]

Оператор вызывает команду коротко и периодически, пока идёт работа. Источники — существующий журнал попыток
оркестратора (orchestrator.sqlite3 в каталоге состояния: открывается только для чтения, не создаётся и не блокируется)
и дописываемый журнал change (requirements/<id>/events.jsonl). Ничего не меняет в репозитории знаний и в очереди.

Отклонение процесса отличают от предметного результата. Вердикт fail, записанный завершённой сессией, — возврат по
существу и не отклонение. Отклонения — срыв сети или внешнего сервиса, ошибка раннера, истёкший срок, непринятый результат
сессии, сессия без результата, невыполненный шаг и неразобранная попытка. Повтор завершённого шага той же ролью в том же
посещении стадии на том же предмете (спека, решения и ревизии сервисов не изменились) — только кандидат: требует
разбора, а не констатация дефекта. Повтор после изменённого предмета и повтор по resolve --outcome retry — норма.

Причина называется только по явным сведениям журнала: код HTTP или известная диагностика провайдера в завершении
раннера, структурированный исход (timeout, stalled), непустые violations при состоявшемся запуске. Ошибка без такой
диагностики — «требует разбора», а не «сеть». В выводе фиксированные коды, счётчики и ссылки (очередь, попытка,
событие, SHA, версия ядра по манифесту на коммите попытки); без текстов ролей, сообщений раннера, путей и токенов.
Полный текст причины — в orchestrate status --attempt.

У наблюдения устойчивый ключ из очереди, change, попытки или события: перезапуск и одновременный опрос дают тот же
ключ. Незавершённая попытка продолжает наблюдение: поздно записанный исход и resolve меняют тип и состояние, не ключ.
--log FILE дописывает изменение наблюдения в операторский журнал JSONL вне каталога знаний.

Время показано раздельно: работа ролей (start → finish) и ожидание (от известного finish до resolve, до следующей
попытки или до сих пор), а также число неизвестных интервалов (неизвестный, неполный или отрицательный интервал —
не ноль). Сумма работы — роль-секунды, интервалы могут перекрываться; календарное время — только длина объединения
известных интервалов работы и ожидания. Это не оценка задержки очереди и не экономия времени. Разбор и сравнение
до/после правки ядра — в конце отчёта.

Код выхода: 0 — источники прочитаны (отклонения — не ошибка команды), 2 — отчёт неполный, источник не прочитан
(перечислено в «неполных данных»), 3 — не прочитан ни один источник или неверный вход.
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import fcntl
import hashlib
import json
import re
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

KERNEL = Path(__file__).resolve().parent.parent
JOURNAL = "orchestrator.sqlite3"
LOCK_WAIT = 2  # секунд ждать занятый SQLite: писатель держит исключающую блокировку только на время записи
LOG_WAIT = 5  # секунд ждать занятый операторский журнал: другой опрос дописывает ту же строку
TORN = "torn_line_cut"  # строка-отметка об отрезанном оборванном конце операторского журнала (сумма и длина фрагмента)
FORMAT = json.loads((KERNEL / "schemas" / "evidence-event.schema.json").read_text(encoding="utf-8"))["properties"]["schema_version"]["const"]
CID = re.compile(r"[a-z0-9][a-z0-9-]*")
SAFE = re.compile(r"[A-Za-z0-9_.-]{1,64}")  # роли, стадии, исходы и коды: в вывод без изменений
REF = re.compile(r"[A-Za-z0-9][A-Za-z0-9_./-]{0,120}")  # идентификаторы событий и входа в стадию
BRANCH = re.compile(r"[A-Za-z0-9][A-Za-z0-9_./-]{0,100}")
SHA = re.compile(r"[0-9a-f]{7,64}")
# Код HTTP — только с явным контекстом (http или фраза внешнего сервиса рядом): одно число 502 в прикладной ошибке сбой не доказывает.
HTTP = re.compile(r"(?i)\bhttp\W{0,3}([45]\d\d)(?!\d)|(?<![\w.])([45]\d\d)\s+(?:bad response|too many requests|request time-?out"
                  r"|service unavailable|unavailable|overloaded)")
# Известные диагностики внешнего сервиса → устойчивый код; сама строка в вывод не попадает.
DIAGNOSTICS = (("too many requests", "rate_limit"), ("rate limit", "rate_limit"), ("bad response", "bad_response"),
               ("request time", "network_timeout"), ("service unavailable", "unavailable"), ("overloaded", "overloaded"),
               ("сервис недоступен", "network_unreachable"), ("service unreachable", "network_unreachable"),
               ("timed out", "timeout"), ("timeout", "timeout"), ("ssleof", "tls"), ("sslerror", "tls"), ("ssl error", "tls"),
               ("econnreset", "connection_reset"),
               ("connection reset", "connection_reset"), ("socket hang up", "connection_reset"),
               ("econnrefused", "connection_refused"), ("enotfound", "name_resolution"), ("getaddrinfo", "name_resolution"))
SUBJECT = ("spec", "decisions", "services", "note", "policy", "intake", "blockers")  # предмет шага: менялось — повтор обоснован
RUNNER_TYPES = ("network_failure", "runner_error", "runner_limit")
LABELS = {"network_failure": "срыв сети или внешнего сервиса", "runner_error": "ошибка раннера без явной диагностики",
          "runner_limit": "истёк срок раннера", "rejected_import": "результат сессии не принят",
          "no_progress": "сессия без результата", "step_failed": "шаг не выполнен", "unresolved": "попытка не разобрана",
          "unreadable": "запись не читается"}
WAIT = {"reconcile": "до сверки", "next_attempt": "до следующей попытки", "pending": "ждёт сверки"}
PROBLEMS = {"journal_missing": "журнал оркестратора ещё не создан", "journal_unreadable": "журнал оркестратора не читается",
            "journal_locked": "журнал оркестратора занят писателем", "journal_foreign": "журнал принадлежит другому каталогу знаний или ветке",
            "attempts_invalid": "попыток без номера или с недопустимым change", "events_missing": "change без журнала событий",
            "events_bad_line": "строк журнала не по формату", "events_incomplete": "событий без id или времени",
            "events_newer": "событий более нового ядра"}
VERSIONS: dict = {}


class Stop(Exception):
    pass


def safe(value) -> str:
    return value if isinstance(value, str) and SAFE.fullmatch(value) else "unknown"


def observer_version(kernel: Path) -> str:
    """Версия наблюдателя: VERSION при прямом запуске из core/, manifest.core.version в разложенной раскладке; иначе unknown."""
    try:
        return safe((kernel / "VERSION").read_text(encoding="utf-8").strip()) or "unknown"
    except OSError:
        pass
    try:
        return safe(json.loads((kernel / "manifest.json").read_text(encoding="utf-8"))["core"]["version"])
    except (OSError, ValueError, KeyError, TypeError):
        return "unknown"


VERSION = observer_version(KERNEL)


def ref(value) -> str | None:
    return value if isinstance(value, str) and REF.fullmatch(value) else None


def fields(event: dict, name: str) -> dict:
    value = event.get(name)
    return value if isinstance(value, dict) else {}


def moment(value) -> dt.datetime | None:
    try:
        t = dt.datetime.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None
    return t if t.tzinfo else None


def key(queue: str, cid: str, kind: str, anchor) -> str:
    """Устойчивый ключ: из данных журнала, без времени и номера опроса."""
    digest = hashlib.sha256(json.dumps([queue, cid, kind, str(anchor)], ensure_ascii=False).encode()).hexdigest()[:12]
    return f"{cid}/{digest}"


def union_seconds(spans) -> int | None:
    """Длина объединения интервалов: перекрывающиеся попытки не складываются; интервалы — время или секунды."""
    total, until = 0.0, None
    steps = sorted((s for s in spans if s[0] is not None and s[1] is not None and s[1] >= s[0]), key=lambda s: (s[0], s[1]))
    for a, b in steps:
        if until is not None and b <= until:
            continue
        length = (b - a) if until is None else (b - max(a, until))
        total += length.total_seconds() if hasattr(length, "total_seconds") else length
        until = b
    return round(total) if steps else None


# --- источники ---------------------------------------------------------------------------------------------------------

def queue(journal: Path, knowledge: Path) -> tuple[list[dict], dict, dict | None]:
    """Попытки журнала оркестратора — только чтение (mode=ro): без writer, блокировки оркестратора и инициализации."""
    if not journal.is_file():
        return [], {"journal_missing": 1}, None
    try:
        db = sqlite3.connect(journal.resolve().as_uri() + "?mode=ro", uri=True, timeout=LOCK_WAIT)
        try:
            db.row_factory = sqlite3.Row
            identity = json.loads(db.execute("SELECT value FROM metadata WHERE name='identity'").fetchone()[0])
            rows = [load(dict(r)) for r in db.execute("SELECT * FROM attempts ORDER BY id")]
        finally:
            db.close()
    except sqlite3.Error as e:
        return [], {"journal_locked" if "locked" in str(e) else "journal_unreadable": 1}, None
    except (TypeError, ValueError, IndexError):
        return [], {"journal_unreadable": 1}, None
    if not isinstance(identity, dict) or not isinstance(identity.get("knowledge"), str) \
            or Path(identity["knowledge"]).resolve() != knowledge:
        return [], {"journal_foreign": 1}, None
    return rows, {}, identity


def load(row: dict) -> dict:
    """Попытка с разобранными полями. Неполное и незнакомое отмечено, а не додумано."""
    cid, state = row.get("cid"), row.get("state")
    e = {"attempt": row.get("id") if isinstance(row.get("id"), int) else None,
         "state": state if isinstance(state, str) and SAFE.fullmatch(state) else "unknown",
         "cid": cid if isinstance(cid, str) and CID.fullmatch(cid) else None,
         "started": moment(row.get("started")), "finished": moment(row.get("finished")), "broken": []}
    for name in ("packet", "result", "resolution"):
        try:
            e[name] = json.loads(row[name]) if isinstance(row.get(name), str) and row[name] else None
        except ValueError:
            e[name] = None
            e["broken"].append(name)
        if e[name] is not None and not isinstance(e[name], dict):
            e[name] = None
            e["broken"].append(name)
    inputs = (e["packet"] or {}).get("inputs")
    e["inputs"] = inputs if isinstance(inputs, dict) else {}
    if e["packet"] is not None and not isinstance(inputs, dict):
        e["broken"].append("packet")
    runner = (e["result"] or {}).get("runner")
    e["runner"] = runner if isinstance(runner, dict) else None
    return e


def read_events(path: Path) -> tuple[list[dict], dict]:
    """Журнал change снисходительно: строка не по формату или записанная более новым ядром учитывается и читается по известным полям."""
    if not path.is_file():
        return [], {"events_missing": 1}
    events, problems = [], collections.Counter()
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        if not line.strip():
            continue
        try:
            event = json.loads(line)
        except ValueError:
            event = None
        if not isinstance(event, dict):
            problems["events_bad_line"] += 1
            continue
        if not isinstance(event.get("event_id"), str) or not moment(event.get("occurred_at")):
            problems["events_incomplete"] += 1
        if isinstance(event.get("schema_version"), int) and event["schema_version"] > FORMAT:
            problems["events_newer"] += 1
        events.append(event)
    return events, problems


def kernel_version(root: Path, head) -> str:
    """Версия ядра по манифесту раскладки на коммите, с которого шла попытка; unknown — коммита или манифеста нет."""
    if not isinstance(head, str) or not SHA.fullmatch(head):
        return "unknown"
    if (root, head) not in VERSIONS:
        try:
            r = subprocess.run(["git", "-C", str(root), "show", f"{head}:.sdlc/manifest.json"], capture_output=True, text=True, timeout=10)
            VERSIONS[(root, head)] = safe(json.loads(r.stdout)["core"]["version"]) if r.returncode == 0 else "unknown"
        except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError):
            VERSIONS[(root, head)] = "unknown"
    return VERSIONS[(root, head)]


def answered(runner: dict | None, state: Path) -> bool | None:
    """Был ли в журнале раннера завершённый шаг модели. Читается только существующий журнал внутри каталога состояния:
    путь из записи раннера вне его не открывается. Читаются только типы событий, не текст; None — журнал недоступен,
    неполон или без событий."""
    raw = (runner or {}).get("log") or (runner or {}).get("stdout")
    if not isinstance(raw, str):
        return None
    try:
        path = Path(raw).resolve()
        if not path.is_relative_to(state.resolve()) or not path.is_file():
            return None
        seen = False
        with path.open(encoding="utf-8", errors="replace") as f:
            for line in f:
                try:
                    kind = json.loads(line).get("type")
                except (ValueError, AttributeError):
                    continue
                seen = True
                if kind == "step_finish":
                    return True
    except OSError:
        return None
    return False if seen else None


# --- классификация -----------------------------------------------------------------------------------------------------

def runner_failure(runner: dict | None) -> tuple[str, str]:
    """Ошибка раннера: «сеть» — только по явному коду HTTP или известной диагностике провайдера."""
    text = str((runner or {}).get("diagnostic") or "")
    m = HTTP.search(text)
    code = next((g for g in m.groups() if g), None) if m else next((c for word, c in DIAGNOSTICS if word in text.lower()), None)
    if code:
        return "network_failure", f"http_{code}" if code.isdigit() else code
    code = (runner or {}).get("exit_code")
    return "runner_error", f"exit_{code}" if isinstance(code, int) and not isinstance(code, bool) else "exit_unknown"


def classify(e: dict) -> tuple[str, str, str] | None:
    """(Группа, тип, код) по явным сведениям попытки: deviation — отклонение процесса, subject — отрицательный вердикт
    завершённой сессии (возврат по существу), None — штатный шаг."""
    result, runner, state = e["result"] or {}, e["runner"], e["state"]
    exit_ = safe(result.get("exit"))
    violations = result.get("violations") if isinstance(result.get("violations"), list) else []
    if e["broken"]:
        return "deviation", "unreadable", "record_broken"
    if state == "leased":
        return None
    if violations and (exit_ == "completed" or runner is not None):
        return "deviation", "rejected_import", f"violations_{len(violations)}"
    if state == "no_progress":
        return "deviation", "no_progress", "no_changes"
    if exit_ in ("timeout", "stalled") or (runner or {}).get("limit_seconds") is not None:
        return "deviation", "runner_limit", exit_ if exit_ in ("timeout", "stalled") else "limit"
    if exit_ == "error" or (runner or {}).get("exit") == "error":
        return ("deviation", *runner_failure(runner))
    if state in ("stale", "blocked") or exit_ in ("stale", "blocked", "uncommitted"):
        return "deviation", "step_failed", state if state in ("stale", "blocked") else exit_
    if state in ("running", "unknown"):
        return "deviation", "unresolved", "reconciled" if e["resolution"] else "pending"
    checks = result.get("rejected_checks")
    if isinstance(checks, list) and checks:
        return "subject", "review_fail", "negative_verdict"
    return None


def verdicts_between(events: list[dict], a: int | None, b: int, role: str, stage: str) -> list[dict]:
    """Вердикты роли в диапазоне журнала попытки: от числа событий на момент плана до следующей попытки."""
    if a is None:
        return []
    return [ev for ev in events[a:b] if ev.get("kind") == "verdict" and not ev.get("gate_id") and fields(ev, "actor").get("role") == role
            and fields(ev, "stage").get("to") == stage]


def prior_result(events: list[dict], a, b: int, role: str, stage: str, checks) -> tuple[str, str | None]:
    """Исход завершённого шага: pass — фактический вердикт роли в диапазоне попытки; fail — отрицательный вердикт или
    отклонённая проверка; unknown — сведений нет. Пустой rejected_checks говорит лишь, что гейты не отклонены, а не о pass."""
    own = verdicts_between(events, a, b, role, stage)
    if own:
        return ("pass" if own[-1].get("outcome") == "pass" else "fail"), ref(own[-1].get("event_id"))
    if isinstance(checks, list) and checks:
        return "fail", None
    return "unknown", None


def subject_result(events: list[dict], a, b: int, role: str, stage: str, checks) -> tuple[str, str | None]:
    """Предметный возврат завершённой сессии: negative_verdict — отрицательный вердикт самой роли в диапазоне попытки;
    rejected_check — в квитанции есть только отклонённые проверки без личного вердикта."""
    own = verdicts_between(events, a, b, role, stage)
    if own and own[-1].get("outcome") != "pass":
        return "negative_verdict", ref(own[-1].get("event_id"))
    first = next((c for c in checks if isinstance(c, dict)), {}) if isinstance(checks, list) else {}
    return "rejected_check", ref(first.get("event_id"))


def session_of(ev: dict) -> str | None:
    """Сессия из refs, если она записана непустой строкой; иначе неизвестна."""
    value = fields(ev, "refs").get("session")
    return value if isinstance(value, str) and value.strip() else None


def mismatches(ev: dict, cid: str, role, stage, spec) -> bool:
    """Явное несовпадение события с попыткой по change, роли, стадии и спеке. Отсутствующее или повреждённое поле —
    неизвестность, а не несовпадение: оно не доказывает, что событие чужое."""
    if isinstance(ev.get("change_id"), str) and ev["change_id"] != cid:
        return True
    return any(isinstance(fields(ev, name).get(field), str) and fields(ev, name)[field] != want
               for name, field, want in (("actor", "role", role), ("stage", "to", stage), ("hashes", "spec_sha256", spec)))


def window_proved(e: dict, nxt: dict | None, evs: list[dict], a: int, b: int) -> bool:
    """Границы диапазона [a, b) подтверждены явным packet.last_event: событие №a−1 — последнее на момент плана попытки,
    №b−1 — на момент плана следующей. Неявная граница (нет поля или счётчика) не проверяется; явная неверная — диапазон
    не доказан, и приписывать события попытке нельзя."""
    for packet, count in ((e["packet"], a), (nxt["packet"] if nxt else None, b)):
        if not packet or "last_event" not in packet:
            continue
        last = packet["last_event"]
        if last is None:
            if count:
                return False
        elif not count or evs[count - 1].get("event_id") != last:
            return False
    return True


def recovered_review(e: dict, window: list[dict], state: Path, identity: dict | None) -> tuple[str, list[str]] | None:
    """Связь сверенного импорта с вердиктом: попытка → имя журнала → запуск роли → сессия в окне попытки.
    Привязывается только событие с полной идентичностью; возможный конкурент с неполными сведениями — неоднозначность,
    а не доказательство уникальности. Вне каталога состояния ничего не открывается."""
    inp, result, cid = e["inputs"], e["result"], e["cid"]
    role, stage, spec = inp.get("role"), inp.get("stage"), inp.get("spec")
    if (e["state"] != "applied" or fields(e, "resolution").get("from") != "unknown" or inp.get("action") != "run"
            or inp.get("id") != cid or result.get("id", cid) != cid or result.get("role", role) != role
            or safe(role) == "unknown" or safe(stage) == "unknown" or not isinstance(spec, str) or not re.fullmatch("[0-9a-f]{64}", spec)):
        return None
    # Раскладка очереди (поля пакета, квитанции и события) известна только для формата 1.
    if not isinstance(identity, dict) or type(identity.get("format")) is not int or identity["format"] != 1:
        return None
    repairs = result.get("repairs", 0)
    if type(repairs) is not int or repairs < 0:
        return None
    suffix = f".repair-{repairs}" if repairs else ""
    name = f"{cid}-{role}-op-{e['attempt']}{suffix}.jsonl"
    runner = fields(result, "runner")
    # dispatch пишет полный путь, role_run — basename. Сравнивается записанное имя: файл может быть ссылкой или уже отсутствовать.
    if runner.get("log") != str(state / "logs" / name) or runner.get("exit", "completed") != "completed":
        return None
    # Квитанция подтверждает возврат только на том HEAD, с которого шла попытка.
    heads = [(e["packet"] or {}).get("head"), result.get("head")]
    if all(isinstance(h, str) and h for h in heads) and heads[0] != heads[1]:
        return None

    def same_review(ev):
        kind = ev["kind"]
        return (ev.get("change_id") == cid and type(ev.get("schema_version")) is int and ev["schema_version"] == FORMAT
                and re.fullmatch(rf"{cid}/{kind}/[0-9]+", ref(ev.get("event_id")) or "") and moment(ev.get("occurred_at"))
                and fields(ev, "actor").get("role") == role and fields(ev, "actor").get("agent") is True
                and fields(ev, "stage").get("to") == stage and fields(ev, "hashes").get("spec_sha256") == spec)

    def ids(items):
        return [i for i in (ref(ev.get("event_id")) for ev in items) if i]

    runs = [ev for ev in window if ev.get("kind") == "role-run" and not mismatches(ev, cid, role, stage, spec)]
    logged = [ev for ev in runs if same_review(ev) and fields(ev, "refs").get("log") == name]
    if not logged:
        return None
    if len(logged) > 1:
        return "multiple_role_runs", ids(logged)
    run = logged[0]
    session = session_of(run)
    if fields(run, "refs").get("exit") != "completed" or session is None:
        return None
    # Другой запуск той же роли и спеки в окне — возможный конкурент, пока его сессия явно другая.
    others = [ev for ev in runs if ev is not run and session_of(ev) in (None, session)]
    if others:
        return ("shared_session" if any(session_of(ev) == session for ev in others) else "competing_run"), ids([run, *others])
    verdicts = [ev for ev in window if ev.get("kind") == "verdict" and not mismatches(ev, cid, role, stage, spec)
                and "gate_id" not in ev and "carried_from" not in fields(ev, "refs")
                and (fields(ev, "actor").get("agent") is None or fields(ev, "actor").get("agent") is True)
                and session_of(ev) in (None, session)]
    if len(verdicts) > 1:
        return "multiple_verdicts", ids([run, *verdicts])
    if verdicts and not (same_review(verdicts[0]) and session_of(verdicts[0]) == session):
        return "unidentified_verdict", ids([run, *verdicts])  # сведение о сессии или идентичности потеряно — вердикт может быть чужим
    if verdicts and verdicts[0].get("outcome") == "fail":
        return "negative_verdict", ids([run, *verdicts])
    return None


def history_ambiguity(events: list[dict], ranges):
    """Два вердикта pass подряд той же ролью в одном посещении стадии на одной спеке. По одному журналу change число
    запусков не установить: события в разных попытках — решение за очередью; иначе это неоднозначность истории
    (два вердикта одной попытки или события вне известных диапазонов), а не повтор. ranges — (a, b, попытка) запусков."""
    last, entry = {}, None
    for idx, ev in enumerate(events):
        kind, actor, refs = ev.get("kind"), fields(ev, "actor"), fields(ev, "refs")
        if kind == "status-transition":
            last, entry = {}, ref(ev.get("event_id"))
        # Перенесённый переходом carry вердикт и решение человека — не повтор ревью.
        if kind != "verdict" or ev.get("gate_id") or actor.get("agent") is not True or refs.get("carried_from"):
            continue
        spec = fields(ev, "hashes").get("spec_sha256")
        k = (actor.get("role"), fields(ev, "stage").get("to"), refs.get("service"), spec)
        if (ev.get("refs") is not None and not isinstance(ev["refs"], dict)
                or not all(isinstance(v, str) for v in (k[0], k[1], spec))
                or k[2] is not None and not isinstance(k[2], str)):
            continue
        prev = last.get(k)
        if prev and prev[0].get("outcome") == "pass" and ev.get("outcome") == "pass" and spec:
            owners = [owner(ranges, i, actor.get("role")) for i in (prev[1], idx)]
            if owners[0] is None or owners[1] is None or owners[0] is owners[1]:  # вне известных попыток или одна попытка — не два запуска
                yield idx, prev[0], ev, entry, owners
        last[k] = (ev, idx)


def owner(ranges, idx: int, role) -> dict | None:
    """Попытка запуска, в диапазоне событий которой лежит событие; None — диапазон неизвестен или попытки нет."""
    return next((e for a, b, e in ranges if a is not None and a <= idx < b and e["inputs"].get("role") == role), None)


# --- наблюдение --------------------------------------------------------------------------------------------------------

def timing(e: dict, nxt, now) -> tuple[dict, tuple | None, tuple | None]:
    """Затраченное и ожидание — раздельно; неизвестный, неполный или отрицательный интервал посчитан, а не приравнен нулю.
    Ожидание идёт от известного finished: пока конец работы не записан, его начало неизвестно (считать от started нельзя)."""
    start, finish = e["started"], e["finished"]
    at = moment((e["resolution"] or {}).get("at"))
    kind, until = ("reconcile", at) if at else ("pending", now) if e["state"] in ("running", "unknown") else ("next_attempt", nxt)
    worked = (finish - start).total_seconds() if start and finish and finish >= start else None
    wait = (until - finish).total_seconds() if until and finish and until >= finish else None
    # Неизвестных интервалов — два вида (работа, ожидание); пропуск поля не превращается в 0.
    unknown = (worked is None) + (wait is None)
    facts = {"worked_s": round(worked) if worked is not None else None, "wait_s": round(wait) if wait is not None else None,
             "wait_kind": kind if wait is not None else None, "unknown_intervals": unknown}
    return facts, ((start, finish) if worked is not None else None), ((finish, until) if wait is not None else None)


def observe(knowledge: Path, journal: Path, selected=(), now=None) -> dict:
    now = now or dt.datetime.now(dt.timezone.utc)
    # Нормализуется каталог состояния (записанный в квитанции путь к журналу роли — канонический); сама ссылка
    # на журнал роли не разыменовывается.
    knowledge = knowledge.resolve()
    journal = Path(journal)
    journal = journal.parent.resolve() / journal.name
    attempts, problems, identity = queue(journal, knowledge)
    problems = collections.Counter(problems)
    branch = identity.get("branch") if identity and isinstance(identity.get("branch"), str) and BRANCH.fullmatch(identity["branch"]) else None
    # Очередь опознают ветка и каталог знаний журнала; сам путь в вывод не попадает.
    qid = hashlib.sha256(json.dumps([identity.get("knowledge"), branch] if identity else ["events"]).encode()).hexdigest()[:8]
    scope = {c for c in selected if CID.fullmatch(c)}
    ok = [e for e in attempts if e["cid"] and e["attempt"] is not None]
    problems["attempts_invalid"] += len(attempts) - len(ok)
    # Фильтр выбирает только указанные истории: попытки и события чужих change в отчёт не попадают.
    valid = [e for e in ok if not scope or e["cid"] in scope]
    cids = sorted(scope if scope else {e["cid"] for e in valid})
    events, events_with_bad_lines = {}, set()
    for cid in cids:
        events[cid], found = read_events(knowledge / "requirements" / cid / "events.jsonl")
        if found.get("events_bad_line"):
            events_with_bad_lines.add(cid)  # после пропуска строки индексы событий больше не доказывают окно
        problems.update(found)
    root, deviations, candidates, subject, waits, spent, active, ambiguity = knowledge.parent, [], [], [], [], [], [], []
    retries = 0
    for cid in cids:
        evs, entries = events[cid], [e for e in valid if e["cid"] == cid]

        def count(n: int) -> tuple[int | None, int | None]:
            """Диапазон журнала попытки n: от числа событий на момент её плана до того же у следующей; неизвестный счётчик даёт пустой диапазон."""
            def at(i: int) -> int | None:
                c = (entries[i]["packet"] or {}).get("event_count") if i < len(entries) else len(evs)
                return c if isinstance(c, int) and not isinstance(c, bool) and 0 <= c <= len(evs) else None
            a = at(n)
            end = at(n + 1)
            return a, (end if end is not None else a)

        done, retry_after, ranges = {}, {}, []  # done: последний завершённый шаг роли в посещении; retry_after: номер попытки с resolve retry
        for n, e in enumerate(entries):
            inp, head, (a, b) = e["inputs"], (e["packet"] or {}).get("head"), count(n)
            head_ok = head if isinstance(head, str) and SHA.fullmatch(head) else None
            # В JSON и журнале — полные подтверждённые SHA попытки (для привязки CI и последующих изменений); сокращение только в консоли.
            fact = {"cid": cid, "attempt": e["attempt"], "event": None, "stage": safe(inp.get("stage")), "entry": ref(inp.get("stage_entry")),
                    "role": safe(inp.get("role")), "head": head_ok, "spec": ref(inp.get("spec")),
                    "kernel": kernel_version(root, head), "state": e["state"], "resolution": e["state"] if e["resolution"] else None}
            found = classify(e)
            if e["state"] == "running":
                # Идущая роль — штатный шаг: отдельный список без клейма отклонения. Ключ тот же, что продолжит наблюдение.
                active.append({**fact, "key": key(qid, cid, "attempt", e["attempt"]),
                               "elapsed_s": round((now - e["started"]).total_seconds()) if e["started"] and now >= e["started"] else None})
                continue
            if found and found[0] == "deviation":
                facts, work, wait = timing(e, entries[n + 1]["started"] if n + 1 < len(entries) else None, now)
                if wait:
                    waits.append((facts["wait_kind"], *wait))
                if work:
                    spent.append(work)
                first_answer = answered(e["runner"], journal.parent) if found[1] in RUNNER_TYPES else None
                # Отказ до первого ответа — факт журнала раннера; без журнала — неизвестно.
                deviations.append({**fact, "key": key(qid, cid, "attempt", e["attempt"]), "group": "deviation", "type": found[1], "code": found[2], **facts,
                                   "evidence": [f"{JOURNAL}#attempts/{e['attempt']}"],
                                   "before_first_answer": None if first_answer is None else not first_answer})
                nxt = entries[n + 1] if n + 1 < len(entries) else None
                if found[1] == "rejected_import" and cid not in events_with_bad_lines and a is not None and b > a:
                    if not window_proved(e, nxt, evs, a, b):
                        # Границы окна не подтверждены: события диапазона нельзя приписать попытке; прежние записи не меняются.
                        marks = [ref(p["last_event"]) for p in (e["packet"], nxt["packet"] if nxt else None) if p and ref(p.get("last_event"))]
                        ambiguity.append({**fact, "key": key(qid, cid, "recovery_ambiguity", e["attempt"]), "group": "ambiguity",
                                          "type": "history_ambiguous", "code": "event_window_mismatch", "event": None, "earlier": None,
                                          "attempts": [e["attempt"]], "evidence": [f"events.jsonl#{i}" for i in marks]})
                    else:
                        recovered = recovered_review(e, evs[a:b], journal.parent, identity)
                        if recovered:
                            code, ids = recovered
                            evidence = [f"events.jsonl#{i}" for i in ids]
                            if code == "negative_verdict":
                                subject.append({**fact, "key": key(qid, cid, "subject", e["attempt"]), "group": "subject",
                                                "type": "review_fail", "code": code, "event": ids[-1], "evidence": evidence})
                            else:
                                ambiguity.append({**fact, "key": key(qid, cid, "recovery_ambiguity", e["attempt"]), "group": "ambiguity",
                                                  "type": "history_ambiguous", "code": code, "event": ids[0], "earlier": None,
                                                  "attempts": [e["attempt"]], "evidence": evidence})
            elif found:
                code, event = subject_result(evs, a, b, fact["role"], fact["stage"], e["result"].get("rejected_checks"))
                subject.append({**fact, "key": key(qid, cid, "subject", e["attempt"]), "group": "subject", "type": found[1], "code": code, "event": event})
            k = (fact["role"], fact["entry"])
            if inp.get("action") != "run" or k[1] is None:
                continue
            ranges.append((a, b, e))
            p = done.get(k)
            if (p is not None and e["state"] not in ("leased", "blocked", "stale") and not (e["packet"] or {}).get("prior_failure")
                    and not entries[p]["attempt"] < retry_after.get(k, -1)):
                old = entries[p]
                old_head = (old["packet"] or {}).get("head")  # SHA прежней попытки — из её же пакета, не текущий
                old_head = old_head if isinstance(old_head, str) and SHA.fullmatch(old_head) else None
                changed = sorted(name for name in set(old["inputs"]) | set(inp) if SAFE.fullmatch(str(name)) and old["inputs"].get(name) != inp.get(name))
                if (old["packet"] or {}).get("head") != (e["packet"] or {}).get("head"):
                    changed.append("head")  # HEAD — служебное поле пакета, предметом не является
                if not set(SUBJECT) & set(changed):
                    outcome, event = prior_result(evs, *count(p), fact["role"], fact["stage"], (old["result"] or {}).get("rejected_checks"))
                    # Показатель «повтор после PASS» — только подтверждённый pass прежней попытки; неизвестный или
                    # отрицательный прежний исход — обособленная диагностика, в показатель не входит.
                    code = "after_pass" if outcome == "pass" else "prior_" + outcome
                    candidates.append({**fact, "key": key(qid, cid, "repeat", e["attempt"]), "group": "candidate", "type": "repeat_review", "code": code,
                                       "prior": {"attempt": old["attempt"], "result": outcome, "event": event,
                                                 "head": old_head, "spec": ref(old["inputs"].get("spec"))},
                                       "same": sorted(name for name in SUBJECT if name not in changed), "changed": changed,
                                       "evidence": [f"{JOURNAL}#attempts/{old['attempt']}", f"{JOURNAL}#attempts/{e['attempt']}"]})
            if e["state"] == "retry":
                retries += 1
                retry_after[k] = e["attempt"]
            if e["state"] == "completed" and safe((e["result"] or {}).get("exit")) == "completed" and not (e["result"] or {}).get("violations"):
                done[k] = n
        for idx, earlier, event, entry, owners in history_ambiguity(evs, ranges):
            # Два pass подряд без доказанных двух запусков: неоднозначность истории вне счётчика повторов.
            actor, later = event.get("actor") or {}, owners[1]
            later_head = (later["packet"] or {}).get("head") if later else None  # SHA той попытки, где записан второй вердикт
            later_head = later_head if isinstance(later_head, str) and SHA.fullmatch(later_head) else None
            ambiguity.append({"cid": cid, "attempt": later["attempt"] if later else None, "event": ref(event.get("event_id")),
                              "earlier": ref(earlier.get("event_id")), "stage": safe((event.get("stage") or {}).get("to")),
                              "entry": entry or (ref(later["inputs"].get("stage_entry")) if later else None), "role": safe(actor.get("role")),
                              "head": later_head, "spec": ref((event.get("hashes") or {}).get("spec_sha256")),
                              "kernel": kernel_version(root, later_head),
                              "state": later["state"] if later else None, "resolution": None,
                              "key": key(qid, cid, "ambiguity", event.get("event_id")), "group": "ambiguity", "type": "history_ambiguous",
                              "code": "same_attempt" if later is not None and owners[0] is later else "unattributed",
                              "attempts": sorted({o["attempt"] for o in owners if o}),
                              "evidence": [f"events.jsonl#{ref(event.get('event_id'))}", f"events.jsonl#{ref(earlier.get('event_id'))}"]})
    deviations.sort(key=lambda o: (o["cid"], o["attempt"]))
    ambiguity.sort(key=lambda o: (o["cid"], o["event"] or ""))
    active.sort(key=lambda o: (o["cid"], o["attempt"]))
    candidates.sort(key=lambda o: (o["cid"], o["attempt"] or 0, o["event"] or ""))
    by_type = {}
    for o in deviations:
        row = by_type.setdefault(o["type"], {"count": 0, "codes": {}, "worked_sum_s": 0, "worked_known": 0, "wait_sum_s": 0, "wait_known": 0})
        row["count"] += 1
        row["codes"][o["code"]] = row["codes"].get(o["code"], 0) + 1
        for prefix, field in (("worked", "worked_s"), ("wait", "wait_s")):
            row[f"{prefix}_sum_s"] += o[field] or 0
            row[f"{prefix}_known"] += o[field] is not None
    return {"observer": safe(VERSION), "generated_at": now.isoformat(timespec="seconds"),
            "queue": {"id": qid, "branch": branch} if identity else None,
            "sources": {"changes": len(cids), "attempts": len(valid), "events": sum(len(v) for v in events.values())},
            "deviations": deviations, "candidates": candidates, "subject": subject, "approved_retries": retries, "in_flight": active, "ambiguity": ambiguity,
            "repeat_after_pass": sum(1 for c in candidates if c["code"] == "after_pass"),
            "by_type": by_type, "unknown_intervals": sum(o["unknown_intervals"] for o in deviations),
            "worked_covered_s": union_seconds(spent),  # календарное время работы — только объединение известных интервалов
            "wait_covered_s": union_seconds([(a, b) for _, a, b in waits]),
            "problems": {name: n for name, n in sorted(problems.items()) if n}}


def render(r: dict) -> str:
    dev, cand, q, s = r["deviations"], r["candidates"], r["queue"] or {}, r["sources"]
    L = [f"Наблюдение за процессом — ядро наблюдателя {r['observer']}: change {s['changes']}, попыток {s['attempts']}, событий {s['events']}; "
         f"очередь {q.get('id', '—')}" + (f", ветка {q['branch']}" if q.get("branch") else "")]
    kinds = [f"{LABELS[t]} {v['count']} (" + ", ".join(f"{c} ×{k}" for c, k in sorted(v["codes"].items())) + ")"
             f" — длительность известна: работа у {v['worked_known']}, ожидание у {v['wait_known']} из {v['count']}" for t, v in sorted(r["by_type"].items())]
    L.append(f"Отклонения процесса — уникальных {len(dev)}: " + ("; ".join(kinds) or "нет"))
    for o in dev:
        L.append("  " + describe(o))
    L.append(f"Идущая роль (in-flight — штатный шаг, не отклонение) — {len(r['in_flight'])}")
    for o in r["in_flight"]:
        L.append("  " + describe(o))
    L.append(f"Неоднозначность истории (вне счётчика повторов) — {len(r['ambiguity'])}")
    for o in r["ambiguity"]:
        L.append("  " + describe(o))
    L.append(f"Кандидаты на повтор завершённого шага (требуют разбора, не дефект) — {len(cand)}: " + ("; ".join(sorted({c["code"] for c in cand})) or "нет") +
              f"; из них после подтверждённого pass — {r['repeat_after_pass']}, с неизвестным или отрицательным прежним исходом — {len(cand) - r['repeat_after_pass']} (обособленная диагностика)")
    for o in cand:
        L.append("  " + describe(o))
    L.append(f"Предметные возвраты (отрицательный вердикт завершённой сессии — не отклонение процесса) — {len(r['subject'])}; "
             f"шагов повторено по resolve --outcome retry — {r['approved_retries']}")
    for o in r["subject"]:
        L.append("  " + describe(o))
    worked = [o["worked_s"] for o in dev if o["worked_s"] is not None]
    L.append(f"Время по отклонениям: работа ролей — затрачено суммарно {fmt(sum(worked) if worked else None)} (известно у {len(worked)} из {len(dev)}; "
             f"это сумма роль-секунд, интервалы одной или разных ролей могут перекрываться), "
             f"работа в объединении {fmt(r['worked_covered_s'])}, ожидание отдельно в объединении {fmt(r['wait_covered_s'])}, "
             f"неизвестных, неполных или отрицательных интервалов {r['unknown_intervals']} — "
             "календарное время только по объединению известных интервалов; не оценка задержки очереди, экономия времени не измеряется")
    if r.get("log"):
        L.append("Операторский журнал: " + (f"не дописан ({r['log']['error']})" if r["log"].get("error") else
                 f"дописано {r['log']['written']}, отрезано оборванных записей {r['log']['cut_torn']}, "
                 f"завершено переводом строки {r['log']['terminated']}, нечитаемых строк {r['log']['unreadable']}"))
    L.append("Неполные данные: " + ("; ".join(f"{PROBLEMS.get(code, code)} — {n}" for code, n in r["problems"].items()) or "нет"))
    L += ["Разбор и сравнение:", "  bash .sdlc/gates/run orchestrate status <knowledge> --attempt N --json — полная квитанция попытки с текстом причины",
          "  bash .sdlc/gates/run metrics <knowledge> <id> --json — базовая линия change: возвраты, вердикты, прогоны ролей",
          "  предложение — в notes/retro.md (скилл retro): сигнал → доказательство (ссылка выше) → адрес; повторы разбери по change до правки ядра",
          "  до/после правки ядра: та же команда на том же журнале и очереди; качество — прежние гейты core/check и полный регресс"]
    return "\n".join(L)


def describe(o: dict) -> str:
    where = f"{o['cid']} · {o['role']} · {o['stage']} · попытка {o['attempt']}" + (f" · событие {o['event']}" if o.get("event") else "")
    times = f"работал {fmt(o['worked_s'])}" + (f" · ожидание {fmt(o['wait_s'])} ({WAIT[o['wait_kind']]})" if o.get("wait_kind") else "") if "worked_s" in o else ""
    extra = []
    if o.get("prior"):
        extra.append(f"прежний исход {o['prior']['result']}" + (f" (попытка {o['prior']['attempt']})" if o["prior"].get("attempt") else "") +
                     (f", изменились только {', '.join(o['changed']) or 'служебные поля'}" if o["changed"] else ", входы совпадают"))
    if o.get("before_first_answer"):
        extra.append("отказ до первого ответа")
    if o.get("resolution"):
        extra.append(f"resolve → {o['resolution']}")
    if o.get("state") == "unknown":
        extra.append("нужна сверка")
    if "elapsed_s" in o:
        extra.append("идёт " + fmt(o["elapsed_s"]))
    if o.get("earlier"):
        extra.append(f"прежний pass — событие {o['earlier']}" + (f"; попытки {', '.join(map(str, o['attempts']))}" if o.get("attempts") else "; запуск не привязан"))
    return " · ".join(x for x in [where, f"{o['type']}:{o['code']}" if o.get("type") else None, times, *extra, f"HEAD {(o['head'] or '—')[:12]} · ядро {o['kernel']}", " · ".join(o.get("evidence", []))] if x)


def fmt(seconds) -> str:
    if seconds is None:
        return "—"
    return f"{seconds // 60} мин" if seconds < 5400 else f"{seconds / 3600:.1f} ч"


def signature(o: dict) -> str:
    """Фактическое состояние наблюдения без того, что меняется при каждом опросе: отметка времени и ожидание до сих пор."""
    return json.dumps({k: v for k, v in o.items() if k not in ("observed_at", "wait_s", "elapsed_s")}, ensure_ascii=False, sort_keys=True)


def parse(line: bytes):
    """Строка журнала: словарь, None — пустая строка, False — нечитаемая (неполный JSON или оборванный многобайтовый символ)."""
    if not line.strip():
        return None
    try:
        return json.loads(line.decode("utf-8"))
    except ValueError:
        return False

def append_log(path: Path, records: list[dict], now: dt.datetime) -> tuple[int, int, int, int]:
    """Дописать изменения наблюдений под короткой блокировкой самого журнала.

    Чтение, восстановление и дописывание — одна критическая секция на flock операторского файла (не на журнале
    оркестратора): одновременные опросы дописывают одну строку на неизменное наблюдение. Файл читается и пишется
    побайтно, поэтому предыдущие строки сохраняются в исходных байтах. Оборванный конец (неполный JSON или
    многобайтовый символ) отрезается: от фрагмента остаются контрольная сумма и длина в строке-отметке, запись
    дописывается заново, и файл снова валидный JSONL. Нормальная последняя строка без перевода лишь завершается.
    Нечитаемая строка в середине — дефект журнала: не режется, считается и попадает в отчёт. Запись сбрасывается
    на диск до снятия блокировки, поэтому сосед после разблокировки видит её целиком.
    Возвращает (дописано строк, отрезано оборванных, завершено переводом строки, нечитаемых строк)."""
    if not records and not path.is_file():
        return 0, 0, 0, 0
    seen, written, cut, terminated, unreadable = {}, 0, 0, 0, 0
    with path.open("a+b") as f:
        deadline = time.monotonic() + LOG_WAIT
        while True:
            try:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if time.monotonic() >= deadline:
                    raise Stop("операторский журнал занят другим опросом, запись не выполнена") from None
                time.sleep(0.05)
        try:
            f.seek(0)
            data = f.read()
            *lines, tail = data.split(b"\n")  # tail непустой — последняя строка без завершающего перевода
            for obj in [parse(line) for line in lines]:
                if obj is False:
                    unreadable += 1  # дефект в середине файла: не режется, обозначается в отчёте
                elif isinstance(obj, dict) and isinstance(obj.get("key"), str):
                    seen[obj["key"]] = signature(obj)
            last = parse(tail) if tail else None
            if tail:
                if last is False:
                    f.flush()
                    f.truncate(len(data) - len(tail))
                    f.write(json.dumps({"record": TORN, "sha256": hashlib.sha256(tail).hexdigest(), "bytes": len(tail),
                                        "observed_at": now.isoformat(timespec="seconds")}).encode("utf-8") + b"\n")
                    cut += 1
                else:
                    if isinstance(last, dict) and isinstance(last.get("key"), str):
                        seen[last["key"]] = signature(last)
                    f.write(b"\n")
                    terminated += 1
            for o in records:
                if seen.get(o["key"]) != signature(o):
                    f.write(json.dumps({**o, "observed_at": now.isoformat(timespec="seconds")}, ensure_ascii=False, sort_keys=True).encode("utf-8") + b"\n")
                    f.flush()
                    seen[o["key"]] = signature(o)
                    written += 1
        finally:
            try:
                f.flush()  # сосед видит запись сразу после разблокировки, до закрытия буфера
            finally:
                fcntl.flock(f, fcntl.LOCK_UN)
    return written, cut, terminated, unreadable



def default_state(knowledge: Path) -> Path:
    """Каталог состояния тот же, что у orchestrate run/status: --state-dir или SDLC_DISPATCH_STATE."""
    try:
        import dispatch
    except ImportError as e:
        raise Stop("каталог состояния по умолчанию не найден: команде нужен Python с pyyaml и jsonschema (gates/run)") from e
    try:
        return dispatch.state_dir(knowledge, None)
    except dispatch.Stop as e:
        raise Stop(str(e)) from e


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("knowledge", type=Path)
    ap.add_argument("--state-dir", type=Path, help="каталог состояния оркестратора (по умолчанию — тот же, что у orchestrate)")
    ap.add_argument("--change", action="append", metavar="ID", help="наблюдать только указанные change; можно повторять")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--log", type=Path, metavar="FILE", help="дописывать изменения наблюдений в операторский журнал JSONL вне каталога знаний")
    a = ap.parse_args(argv)
    knowledge = a.knowledge.resolve()
    if not (knowledge / "requirements").is_dir() or [c for c in a.change or [] if not CID.fullmatch(c)]:
        print("STOP: нужен каталог knowledge с requirements/ и допустимые change-id", file=sys.stderr)
        return 3
    try:
        state = (a.state_dir or default_state(knowledge)).resolve()
        # Назначение журнала проверяется до любой записи: источники наблюдения журналом не становятся.
        if a.log and any(a.log.resolve().is_relative_to(p) for p in (knowledge, state)):
            raise Stop("операторский журнал ведётся вне каталога знаний и каталога состояния")
        report = observe(knowledge, state / JOURNAL, a.change or [])
    except Stop as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 3
    now = dt.datetime.fromisoformat(report["generated_at"])
    if a.log:
        # В журнал идут все наблюдения с ключом по группам; предметные результаты и неоднозначность — сами по себе.
        try:
            written, cut, terminated, unreadable = append_log(a.log, [o for name in ("deviations", "candidates", "subject", "ambiguity") for o in report[name]], now)
            report["log"] = {"written": written, "cut_torn": cut, "terminated": terminated, "unreadable": unreadable}
        except Stop as e:
            print(f"STOP: {e}", file=sys.stderr)
            report["log"] = {"written": 0, "error": "locked"}
        except OSError as e:
            print(f"STOP: операторский журнал не дописан ({type(e).__name__})", file=sys.stderr)
            report["log"] = {"written": 0, "error": "unwritable"}
    print(json.dumps(report, ensure_ascii=False, indent=1) if a.json else render(report))
    read = report["sources"]["attempts"] + report["sources"]["events"]
    state = report.get("log") or {}
    return 3 if not read else 2 if report["problems"] or state.get("error") or state.get("unreadable") else 0


if __name__ == "__main__":
    sys.exit(main())
