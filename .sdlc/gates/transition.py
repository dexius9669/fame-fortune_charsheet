#!/usr/bin/env python3
"""Машина состояний change: проверка условий и фиксация перехода событием.

    transition.py check  <knowledge> <id> <target>            условия без записи (exit 0/1)
    transition.py apply  <knowledge> <id> <target> --actor ROLE[:id] [--human] [--reason ...]
    transition.py record <knowledge> <id> --kind verdict|gate-result|note --actor ROLE[:id] [--human]
                         [--outcome pass|fail|unknown|stop] [--gate GATE_ID] [--stage STAGE]
                         [--ref k=v ...] [--reason ...]
    transition.py carry  <knowledge> <id> --service SVC --commit SHA --actor ROLE[:id] [--reason ...]
                         перенести вердикт verifier и трассировку сервиса, чей код не менялся, через возврат в in-dev
    transition.py replay <knowledge> [<id> | --all]            проверить, что events.jsonl — легальный путь

Возвраты ограничены (RETURN_LIMITS): сверх лимита переход требует личного решения TL —
    transition.py record <knowledge> <id> --kind verdict --gate return-limit --actor tl:<логин> --human
                         --stage rework|in-dev --outcome pass --ref decision_ref=<ссылка на решение>

Единственный способ сменить status.yaml. Условия входа — только детерминированные:
схема, открытые ADR, наличие событий-вердиктов на текущем SHA спеки, срезы. Решение человека
представлено событием `verdict` с `actor.agent: false`, логином в `actor.id` и ссылкой на решение.
Его требуют ready-for-dev (TL), in-release (QA) и released (TL).
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import re
import sys
from pathlib import Path

import jsonschema

sys.path.insert(0, str(Path(__file__).resolve().parent))
import consumer  # noqa: E402
from changelib import INTAKE, Change, TERMINAL_ADR, load_yaml  # noqa: E402
from slice import build_slice, render as render_slice  # noqa: E402

SCHEMAS = Path(__file__).resolve().parent.parent / "schemas"

# Граф переходов проверен на реальных change.
LIFECYCLE = {
    "ready-for-dev": ("in-dev", "rework", "in-delivery"),
    "in-delivery": ("released", "rework"),  # эпик разделён на story (гейт split): работа идёт в подчинённых change
    "in-dev": ("in-test", "rework"),
    "in-test": ("in-dev", "in-release", "rework"),
    "in-release": ("in-test", "released", "rework", "rolled-back"),
    "released": ("archived", "rework", "rolled-back"),
    "rolled-back": ("rework", "cancelled"),
    "cancelled": ("archived",),
    "archived": (),
}
TRANSITIONS = {
    "full": {"draft": ("sa-review",), "sa-review": ("qa-review", "draft"),
             "qa-review": ("arch-review", "sa-review"),
             "arch-review": ("rework", "ready-for-dev"),
             "rework": ("sa-review", "arch-review"), **LIFECYCLE},
    "standard": {"draft": ("sa-review",), "sa-review": ("qa-review", "draft"),
                 "qa-review": ("ready-for-dev", "sa-review", "rework"),
                 "rework": ("sa-review", "qa-review"), **LIFECYCLE},
    "fast": {"draft": ("qa-review",), "qa-review": ("ready-for-dev", "draft", "rework"),
             "rework": ("qa-review", "draft"), **LIFECYCLE},
    # Подчинённый change одной story: требования утверждены в эпике, поэтому ревью нет. В ready-for-dev его вводит
    # и возвращает после правки спеки эпика гейт split; делить его дальше нельзя.
    "story": {"draft": ("ready-for-dev",), "rework": ("ready-for-dev",),
              **{k: tuple(t for t in v if t != "in-delivery") for k, v in LIFECYCLE.items() if k != "in-delivery"}},
}
for _r in TRANSITIONS.values():
    for _s in list(_r):
        _r.setdefault(_s, ())
    _r["cancelled"] = ("archived",)
    for _s in list(_r):
        if _s not in ("archived", "cancelled"):
            _r[_s] = tuple(dict.fromkeys(_r[_s] + ("cancelled",)))

RECOVERY = {"draft", "sa-review", "rework", "cancelled", "rolled-back"}
# Лимит возвратов. Петля «проверка → правка» сама не сходится: пока роли запускает человек, он это видит,
# автоматический запуск — нет. Сверх лимита каждый следующий возврат требует личного решения TL.
# Ключ — стадия назначения или пара «откуда>куда».
RETURN_LIMITS = {"rework": 3, "in-test>in-dev": 2}
RETURN_GATE = "return-limit"
DRIFT_GATE = "target-drift"  # личное решение TL принять fail гейта target_drift при слиянии
RELEASE_GATE = "release-tag"  # личное решение TL принять fail гейта release_tag (тег без коммита слияния)
SPEC_GATE = "spec-change"  # личное решение TL принять правку спеки после утверждения scope без rework
AUTONOMY_GATE = "autonomy"  # личное решение TL вести change в профиле самостоятельности (sdlc.config.json: autonomy)
SHADOW_GATE = "autonomy-shadow"  # вердикт гейта рядом с решением человека: измерение, ничего не блокирует
# Стадии после утверждения scope: спека заморожена на SHA входа в ready-for-dev (ревью 18.11.2026, H1).
FROZEN = ("in-dev", "in-delivery", "in-test", "in-release", "released")
# Результат этих гейтов пишет только сам гейт: он выводит его из состояния репозитория. Запись через `transition record`
# отклоняется, а переходы берут только события с источником гейта — иначе pass после fail записывал любой актор.
GATE_SOURCES = {"traceability": ("gates/traceability", "gates/carry"), "target-drift": ("gates/target_drift",),
                "release-tag": ("gates/release_tag",), "verifier-ac-map": ("gates/ac_map",),
                "floor-guard": ("gates/floor_guard",), "slice": ("gates/slice",)}


def own_result(e: dict, gate: str) -> bool:
    """Событие — результат гейта `gate`, записанный самим гейтом."""
    return e.get("kind") == "gate-result" and e.get("gate_id") == gate and e.get("source") in GATE_SOURCES[gate]
# Срок действия вердикта qa-auto (решение TL 13.11.2026): не дольше 7 суток от прогона; новая запись срок не продлевает.
QA_VERDICT_TTL_DAYS = 7
STAGE_VERDICT = {  # вход в стадию требует вердикт по предыдущей стадии на текущем SHA
    "arch-review": ("qa-reviewer", "qa-review"),
    "ready-for-dev": None,  # зависит от маршрута, см. conditions()
    "in-test": ("verifier", "in-dev"),
    "in-release": ("qa-auto", "in-test"),
    "released": ("tl", "in-release"),
}


class Stop(Exception):
    pass


def _validator(name: str) -> jsonschema.Draft7Validator:
    return jsonschema.Draft7Validator(json.loads((SCHEMAS / f"{name}.schema.json").read_text(encoding="utf-8")))


def schema_errors(name: str, data) -> list[str]:
    v = _validator(name)
    return [f"{'/'.join(map(str, e.path)) or '<root>'}: {e.message[:140]}" for e in sorted(v.iter_errors(data), key=lambda e: list(e.path))]


def validate_actor(actor: dict | None) -> None:
    """Проверить участника перехода до записи статуса или события отказа."""
    if actor is None:
        return
    event_validator = _validator("evidence-event")
    validator = event_validator.evolve(schema=event_validator.schema["properties"]["actor"])
    error = next(validator.iter_errors(actor), None)
    if error is not None:
        raise Stop(f"--actor: {error.message}")


def is_personal(e: dict) -> bool:
    """Личное решение человека: записано командой с --human. Запись с trust: reconstructed — восстановленная история
    v3, её пишет экспортёр, а не человек: решением она не считается (ревью 18.11.2026, H4)."""
    return (e.get("actor") or {}).get("agent") is False and e.get("trust") != "reconstructed"


def verdict_after(ch: Change, role: str, stage: str, sha: str, since_index: int, human: bool = False,
                  service: str | None = None) -> dict | None:
    """Последний verdict роли `role` за стадию `stage` на спеке `sha`, записанный после входа в стадию.

    human=True учитывает только решения людей: запись агента от той же роли их не отменяет и не заменяет.
    service — только вердикты с refs.service этого сервиса (change нескольких сервисов).
    """
    for e in stage_verdicts(ch, role, stage, sha, since_index):
        if service is not None and (e.get("refs") or {}).get("service") != service:
            continue
        if not human or is_personal(e):
            return e
    return None


def stage_verdicts(ch, role, stage, sha, since):
    """Вердикты стадии от новых к старым, только по текущему снимку требований."""
    for e in reversed(ch.events_since(since)):
        if (e.get("kind") == "verdict" and not e.get("gate_id") and (e.get("actor") or {}).get("role") == role
                and (e.get("stage") or {}).get("to") == stage and (e.get("hashes") or {}).get("spec_sha256") == sha):
            yield e


DEV_FIX = "Нужна правка Dev"


def verifier_exceptions(verdict):
    refs = verdict.get("refs") or {}
    return [refs[key] for key in ("ac_map_accepted", "floor_accepted") if isinstance(refs.get(key), str)]


def verifier_rework(ch, sha, since, *, require_pass=False):
    """Отказ действует на проверенную реализацию своего сервиса в текущем посещении стадии."""
    verdicts = list(stage_verdicts(ch, "verifier", "in-dev", sha, since))
    if not any(v.get("outcome") == "fail" or verifier_exceptions(v) for v in verdicts):
        return []
    findings = {d["id"]: d.get("status") for d in ch.decisions() if d.get("kind") == "verifier-finding"}
    rejected = {v["event_id"]: ref for v in verdicts for ref in verifier_exceptions(v)
                if findings.get(ref) == "rejected" and v.get("outcome") == "pass"}
    heads = {}
    services = ch.spec().get("services") or []
    default_service = services[0] if len(services) == 1 else None
    errors = []
    for svc in services or [None]:
        outcomes = [v for v in verdicts if v.get("outcome") in ("pass", "fail")
                    and ((v.get("refs") or {}).get("service") or default_service) == svc]
        if not outcomes:
            continue
        latest = outcomes[0]
        commit = latest["hashes"].get("producer_commit") or ""
        head = heads.get(svc)
        checked_sha = head or commit
        refused = next((v for v in outcomes if v["event_id"] in rejected
                        and _same_commit(v["hashes"].get("producer_commit"), checked_sha)), None)
        if refused:
            errors.append(f"{DEV_FIX} ({svc or ch.id}, {refused['event_id']}): исключение "
                          f"{rejected[refused['event_id']]} отклонено. Предъявите новый SHA реализации вместо {checked_sha}.")
            continue
        if require_pass and latest["outcome"] == "pass":
            for ref in verifier_exceptions(latest):
                if findings.get(ref) not in ("accepted", "open", "proposed"):
                    errors.append(f"{svc or ch.id}: исключение {ref} не принято, нужен новый вердикт verifier.")
            if head and not _same_commit(commit, head):
                errors.append(f"{svc or ch.id}: нужен вердикт verifier на предъявленном SHA {head}.")
        if head and re.fullmatch(r"[0-9a-f]{7,40}", commit):
            # Возврат на уже отклонённый SHA также возвращает работу Dev.
            latest = next((v for v in outcomes if (checked := v["hashes"].get("producer_commit"))
                           and head.startswith(checked)), None)
        if latest and latest["outcome"] == "fail":
            commit = latest["hashes"].get("producer_commit")
            reason = latest.get("reason") or "см. вердикт"
            retry = (f"предъявите новый SHA реализации вместо {commit}" if commit else
                     "уточните producer_commit прежнего отказа и предъявите исправленный SHA")
            errors.append(f"{DEV_FIX} ({svc or ch.id}, {latest['event_id']}): {reason}. Для повтора {retry}.")
    return errors


def entry_verdict(ch: Change, role: str, stage: str, entered: int, service: str | None = None) -> dict | None:
    """Вердикт, по которому change вышел из стадии `stage`: последний pass роли за эту стадию, записанный до события
    выхода `entered` и после входа в неё. «Последняя запись в журнале» здесь не годится: вердикт, дописанный после
    выхода из стадии, подменял проверенный коммит и сборку (ревью 18.11.2026, H5–H7)."""
    evs = ch.events()
    if entered < 0:
        return None
    start = max((i for i in range(entered) if evs[i].get("kind") == "status-transition"
                 and (evs[i].get("stage") or {}).get("to") == stage), default=-1)
    for e in reversed(evs[start + 1:entered]):
        if (e.get("kind") == "verdict" and (e.get("actor") or {}).get("role") == role and not e.get("gate_id")
                and (e.get("stage") or {}).get("to") == stage and e.get("outcome") == "pass"
                and (service is None or (e.get("refs") or {}).get("service") == service)):
            return e
    return None


def approved_spec(ch: Change) -> str | None:
    """SHA спеки, с которым change последний раз вошёл в ready-for-dev; None — такого входа в журнале ядра нет."""
    i = ch.last_transition_index("ready-for-dev")
    if i < 0:
        return None
    e = ch.events()[i]
    return None if e.get("trust") == "reconstructed" else (e.get("hashes") or {}).get("spec_sha256")


def frozen_spec_errors(ch: Change, sha: str) -> list[str]:
    """После утверждения scope спека не меняется без rework: ревью и TL видели другую версию.

    Правку, не меняющую требований (опечатка, уточнение формулировки), принимает TL личным решением на новом SHA.
    """
    approved = approved_spec(ch)
    if not approved or approved == sha:
        return []
    what = "правка спеки после утверждения scope"
    for e in reversed(ch.events_since(ch.last_transition_index("ready-for-dev"))):
        if (e.get("kind") == "verdict" and e.get("gate_id") == SPEC_GATE and is_personal(e)
                and (e.get("hashes") or {}).get("spec_sha256") == sha):
            return [f"{what}: решение TL {e.get('outcome')}"] if e.get("outcome") != "pass" else person_errors(ch, e, "tl", what)
    return [f"спека менялась после утверждения scope: утверждена {approved[:12]}, сейчас {sha[:12]}. Ревью и TL видели другую "
            f"версию — нужен rework и повторное ревью. Правку, не меняющую требований, принимает TL личным решением: "
            f"transition record <knowledge> {ch.id} --kind verdict --gate {SPEC_GATE} --actor tl:<логин> --human "
            f"--stage {ch.status().get('status')} --outcome pass --ref approved_spec={approved[:12]} --ref decision_ref=<ссылка на решение>"]


def qa_signature(ch: Change, verdict: dict) -> tuple[dict | None, int]:
    """Личная подпись QA под вердиктом qa-auto: записана после него и на тот же SHA манифеста."""
    evs = ch.events()
    at = next((i for i, e in enumerate(evs) if e.get("event_id") == verdict.get("event_id")), len(evs))
    manifest = (verdict.get("hashes") or {}).get("producer_commit")
    for i in range(len(evs) - 1, at, -1):
        e = evs[i]
        if (e.get("kind") == "verdict" and (e.get("actor") or {}).get("role") == "qa-reviewer" and not e.get("gate_id")
                and is_personal(e) and e.get("outcome") == "pass"
                and manifest and (e.get("hashes") or {}).get("producer_commit") == manifest):
            return e, i
    return None, -1


def effective_qa(ch: Change, service: str | None = None) -> tuple[dict | None, list[str]]:
    """Действующий вердикт qa-auto для выпуска и причины, по которым его нет.

    До входа в in-release — последний вердикт. В in-release — вердикт, по которому вошли в стадию; более поздний
    действует, только если это pass с личной подписью QA, а fail останавливает выпуск. Раньше брался последний вердикт:
    запись qa-auto pass на коммите тега без прогона делала fail гейта release_tag зелёным, а fail QA после записи
    release-tag выпуск не останавливал (ревью 18.11.2026, H7 и F02).
    """
    services = ch.spec().get("services") or []
    multi = len(services) > 1

    def mine(e: dict) -> bool:
        if e.get("kind") != "verdict" or (e.get("actor") or {}).get("role") != "qa-auto" or e.get("gate_id"):
            return False
        try:
            m = manifest_of(e.get("refs"))
        except ValueError:
            return False
        return not multi or service is None or service in m or not m
    evs = ch.events()
    where = f" по сервису {service}" if service else ""
    entered = ch.last_transition_index("in-release") if ch.status().get("status") == "in-release" else -1
    if entered < 0:
        found = [e for e in evs if mine(e)]
        if not found:
            return None, [f"нет вердикта qa-auto{where}"]
        return found[-1], ([] if found[-1].get("outcome") == "pass" else
                           [f"последний вердикт qa-auto {found[-1].get('event_id')} — {found[-1].get('outcome')}"])
    start = max((i for i in range(entered) if evs[i].get("kind") == "status-transition"
                 and (evs[i].get("stage") or {}).get("to") == "in-test"), default=-1)
    base = next((e for e in reversed(evs[start + 1:entered]) if mine(e) and e.get("outcome") == "pass"), None)
    later = [e for e in evs[entered + 1:] if mine(e)]
    if not later:
        return (base, []) if base else (None, [f"нет вердикта qa-auto{where}, по которому change вошёл в in-release"])
    last = later[-1]
    if last.get("outcome") != "pass":
        return None, [f"после входа в in-release вердикт qa-auto {last.get('event_id')} — {last.get('outcome')}: выпуск остановлен, "
                      "вернитесь в in-test"]
    sign, _ = qa_signature(ch, last)
    if not sign:
        return None, [f"вердикт qa-auto {last.get('event_id')} записан после входа в in-release и не подписан QA: новая сборка "
                      f"действует только с личной подписью — transition record <knowledge> {ch.id} --kind verdict "
                      f"--actor qa-reviewer:<логин> --human --stage in-test --outcome pass "
                      f"--ref producer_commit={(last.get('hashes') or {}).get('producer_commit')} --ref decision_ref=<ссылка на решение>"]
    problems = person_errors(ch, sign, "qa", f"подпись QA под {last.get('event_id')}")
    return (None, problems) if problems else (last, [])


def qa_build(verdict: dict, service: str | None, multi: bool) -> str | None:
    """SHA сборки сервиса в вердикте qa-auto: из manifest, у change одного сервиса — producer_commit."""
    try:
        m = manifest_of(verdict.get("refs"))
    except ValueError:
        m = {}
    return m.get(service) or (None if multi else (verdict.get("hashes") or {}).get("producer_commit"))


def autonomy_config(ch: Change) -> tuple[dict, list[str]]:
    try:
        return consumer.autonomy(ch.knowledge.parent), []
    except consumer.ConfigError as e:
        return {"shadow": None, "profiles": {}}, [str(e)]


def autonomy_profile(ch: Change) -> tuple[str | None, dict | None, list[str]]:
    """Профиль самостоятельности change: имя, настройки и причины, по которым он не действует.

    Включается только личным решением TL с --gate autonomy, действует последнее такое решение (fail — отзыв). Без
    решения change идёт основным потоком: все решения людей обязательны.
    """
    decided = [e for e in ch.events() if e.get("kind") == "verdict" and e.get("gate_id") == AUTONOMY_GATE and is_personal(e)]
    if not decided or decided[-1].get("outcome") != "pass":
        return None, None, []
    last = decided[-1]
    name = (last.get("refs") or {}).get("profile")
    what = f"профиль самостоятельности {name}"
    cfg, errors = autonomy_config(ch)
    profile = cfg["profiles"].get(name)
    if errors:
        return name, None, errors
    if not profile:
        return name, None, [f"{what}: такого профиля нет в {consumer.NAME} (autonomy.profiles)"]
    errors = person_errors(ch, last, "tl", what)
    outside = [s for s in ch.spec().get("services") or [] if profile["services"] is not None and s not in profile["services"]]
    if outside:
        errors.append(f"{what}: не разрешён для сервисов {', '.join(outside)}")
    return name, (None if errors else profile), errors


def auto_errors(ch: Change, name: str, gates: list[str], since: int, build: str | None, target: str) -> list[str]:
    """Доказательства, заменяющие личное решение на переходе: последняя запись каждого названного гейта после входа в
    стадию — pass, записана самим гейтом и снята на проверенной сборке."""
    errors = []
    evs = ch.events_since(since)
    for gate in gates:
        own = [e for e in evs if e.get("kind") == "gate-result" and e.get("gate_id") == gate
               and str(e.get("source") or "").startswith("gates/") and e.get("source") != "gates/record"]
        if not own:
            errors.append(f"{target} в профиле {name}: нет записи гейта {gate} после входа в стадию — без неё нужно личное решение")
        elif own[-1].get("outcome") != "pass":
            errors.append(f"{target} в профиле {name}: гейт {gate} — {own[-1].get('outcome')}")
        elif not build or not _same_commit((own[-1].get("hashes") or {}).get("producer_commit"), build):
            errors.append(f"{target} в профиле {name}: гейт {gate} снят на {str((own[-1].get('hashes') or {}).get('producer_commit'))[:12]}, "
                          f"а проверенная сборка — {str(build)[:12]}")
    return errors


def shadow(ch: Change, human: dict) -> dict | None:
    """Теневой вердикт: что решил бы гейт на месте человека. Пишется рядом с личным вердиктом стадии и ничего не
    блокирует — по парам «гейт — человек» видно, можно ли на этом переходе обойтись без решения."""
    cfg, errors = autonomy_config(ch)
    name = cfg.get("shadow")
    # Решение, которое заменяет профиль: подпись QA за in-test открывает in-release.
    target = {("qa-reviewer", "in-test"): "in-release"}.get(((human.get("actor") or {}).get("role"), (human.get("stage") or {}).get("to")))
    if errors or not name or not target or target not in cfg["profiles"][name]["auto"]:
        return None
    since = ch.last_transition_index(ch.status().get("status", "draft"))
    problems = auto_errors(ch, name, cfg["profiles"][name]["auto"][target], since, (human.get("hashes") or {}).get("producer_commit"), target)
    return ch.append_event({"event_id": ch.next_event_id("gate-result"), "kind": "gate-result", "gate_id": SHADOW_GATE,
                            "outcome": "fail" if problems else "pass", "actor": {"role": "system", "agent": True},
                            "stage": {"to": target},
                            "refs": {"profile": name, "human": human.get("event_id"), "human_outcome": human.get("outcome"),
                                     "missing": [p.split(": ", 1)[-1][:160] for p in problems] or None},
                            "hashes": {"spec_sha256": ch.spec_sha256()}, "source": "gates/transition"})


def traceability_errors(ch: Change, commit: str | None, sha: str, since: int, service: str | None = None) -> list[str]:
    """Последний результат трассировки: pass на том же коммите и на той же спеке. Более ранний pass не считается.

    service — только результаты среза этого сервиса (refs.service пишет гейт traceability по CHECKSUM среза).
    """
    gates = [e for e in ch.events_since(since) if own_result(e, "traceability")
             and (service is None or (e.get("refs") or {}).get("service") == service)]
    if not gates:
        where = f" по срезу {service}" if service else ""
        return [f"нет gate-result traceability{where} после входа в стадию: запустите гейт с --commit и --record"]
    last = gates[-1]
    if last.get("outcome") != "pass":
        return [f"последний gate-result traceability: {last.get('outcome')}"]
    hashes = last.get("hashes") or {}
    errors = []
    if hashes.get("spec_sha256") != sha:
        errors.append("traceability получен на другой версии спеки")
    got = hashes.get("producer_commit")
    if not commit:
        errors.append("у вердикта нет producer_commit: укажите --ref producer_commit=<SHA>")
    elif not got or not (got.startswith(commit) or commit.startswith(got)):
        errors.append(f"traceability получен на {str(got)[:12]}, а проверяется {commit[:12]}")
    return errors


def drift_errors(ch: Change, since: int) -> list[str]:
    """Перед выпуском: влита проверенная версия, и целевая ветка к моменту слияния не задела файлы change.

    Нужен gate-result target-drift, снятый после слияния (`target_drift merged`, есть refs.merge_commit), после входа
    в in-test, на том же коммите, что проверял verifier. Запись `check` до слияния не годится: она устаревает, как только
    в цель вливают следующую задачу (proul-898, note/001). fail принимает только TL личным решением с --gate target-drift
    на тот же коммит слияния.
    """
    services = ch.spec().get("services") or []
    targets = services if len(services) > 1 else [None]
    errors = []
    evs = ch.events_since(since)
    for svc in targets:
        label = f"{svc}: " if svc else ""
        own = [e for e in evs if own_result(e, DRIFT_GATE)
               and (e.get("refs") or {}).get("merge_commit")
               and (svc is None or (e.get("refs") or {}).get("service") == svc)]
        if not own:
            errors.append(f"{label}нет gate-result target-drift после слияния: запись check до слияния устаревает, как только "
                          f"в цель вливают следующую задачу. После слияния MR: git fetch, затем target_drift merged "
                          f"<репозиторий сервиса> --target origin/<целевая ветка> --merge <коммит слияния> --commit <SHA, проверенный verifier> "
                          f"--record <knowledge> --change {ch.id}" + (f" --service {svc}" if svc else ""))
            continue
        last = own[-1]
        refs = last.get("refs") or {}
        # Проверенный коммит — из вердикта, по которому вошли в in-test, а не из последнего в журнале: вердикт fail на
        # другом коммите, дописанный позже, делал непроверенный коммит «проверенным» (ревью 18.11.2026, H6).
        entry = entry_verdict(ch, "verifier", "in-dev", since, svc)
        if since < 0:  # входа в in-test в журнале нет (история не из ядра): последний pass verifier по сервису
            entry = next((e for e in reversed(ch.events()) if e.get("kind") == "verdict" and e.get("outcome") == "pass"
                          and (e.get("actor") or {}).get("role") == "verifier" and not e.get("gate_id")
                          and (svc is None or (e.get("refs") or {}).get("service") == svc)), None)
        checked = (entry.get("hashes") or {}).get("producer_commit") if entry else None
        got = (last.get("hashes") or {}).get("producer_commit")
        if not checked and since >= 0:
            errors.append(f"{label}нет вердикта verifier pass с producer_commit, по которому change вошёл в in-test: "
                          "проверенный коммит не с чем сверить")
            continue
        if checked and not _same_commit(got, checked):
            errors.append(f"{label}target-drift снят на {str(got)[:12]}, а verifier проверял {checked[:12]}")
            continue
        if last.get("outcome") == "pass":
            continue
        files = (refs.get("conflicts") or []) + (refs.get("overlap") or []) + (refs.get("unverified") or [])
        what = f"{label}слияние {str(refs.get('merge_commit'))[:12]}"
        accepted = [e for e in evs[evs.index(last) + 1:]
                    if e.get("kind") == "verdict" and e.get("gate_id") == DRIFT_GATE and is_personal(e)
                    and _same_commit((e.get("refs") or {}).get("merge_commit"), refs.get("merge_commit"))
                    and (svc is None or (e.get("refs") or {}).get("service") == svc)]
        if accepted:
            if accepted[-1].get("outcome") != "pass":
                errors.append(f"{what}: решение TL {accepted[-1].get('outcome')}")
            else:
                errors += person_errors(ch, accepted[-1], "tl", what)
            continue
        errors.append(f"{what}: влита не та версия, что проверена — цель к моменту слияния задела файлы change или в "
                      f"слияние попал непроверенный код ({', '.join(files[:5])}{' …' if len(files) > 5 else ''}). "
                      f"Проверка заново на результате слияния либо личное решение TL: transition record <knowledge> {ch.id} "
                      f"--kind verdict --gate {DRIFT_GATE} --actor tl:<логин> --human --stage in-test --outcome pass "
                      f"--ref merge_commit={refs.get('merge_commit')}" + (f" --ref service={svc}" if svc else "")
                      + " --ref decision_ref=<ссылка на решение>")
    return errors


def release_errors(ch: Change, since: int) -> list[str]:
    """Перед released: тег релиза содержит коммит слияния change и снят с ветки, из которой собирают прод.

    Нужен gate-result release-tag после входа в in-release на том же коммите слияния, что в последней записи
    target_drift merged по сервису. Прод собирают из тега на master, а change вливают в dev: без сверки решение TL
    о released принимало выпуск, в котором change могло не быть. Та же запись сверяет, что тег содержит сборку,
    проверенную QA-auto (manifest вердикта): в proul-898 QA проверил релизную ветку от dev-migration, а прод собирают
    из master без её коммитов. fail принимает только TL личным решением с --gate release-tag на тот же тег и коммит
    слияния, а если сборка QA не в теге — ещё и с --ref manifest_commit=<SHA сборки QA>: TL принимает именно эту разницу.
    """
    services = ch.spec().get("services") or []
    targets = services if len(services) > 1 else [None]
    errors = []
    evs = ch.events_since(since)
    for svc in targets:
        label = f"{svc}: " if svc else ""

        def mine(e: dict) -> bool:
            return svc is None or (e.get("refs") or {}).get("service") == svc
        # Коммит слияния — из записи target_drift merged, по которой вошли в in-release, а не из последней в журнале:
        # запись, снятая после входа, подменяла слияние тем, что есть в теге (ревью 18.11.2026, H5).
        merges = [(e.get("refs") or {}).get("merge_commit") for e in ch.events()[:max(since, 0)]
                  if own_result(e, DRIFT_GATE) and (e.get("refs") or {}).get("merge_commit") and mine(e)]
        # Change, вошедший в in-release до записи target_drift merged (ядро < 4.6, proul-898): коммит слияния — из --merge гейта.
        merge = merges[-1] if merges else None
        moved = [e for e in evs if own_result(e, DRIFT_GATE) and mine(e) and merge
                 and (e.get("refs") or {}).get("merge_commit") and not _same_commit((e.get("refs") or {}).get("merge_commit"), merge)]
        if moved:
            errors.append(f"{label}после входа в in-release записан target-drift на другом слиянии "
                          f"({str((moved[-1].get('refs') or {}).get('merge_commit'))[:12]} вместо {merge[:12]}): слияние изменилось — "
                          "вернитесь в in-test и пройдите условия выпуска на нём")
            continue
        qa, qa_problems = effective_qa(ch, svc)
        if qa_problems:
            errors += [f"{label}{x}" for x in qa_problems]
            continue
        own = [e for e in evs if own_result(e, RELEASE_GATE) and mine(e)
               and (merge is None or _same_commit((e.get("refs") or {}).get("merge_commit"), merge))]
        if not own:
            errors.append(f"{label}нет gate-result release-tag" + (f" на коммите слияния {merge[:12]}" if merge else "")
                          + " после входа в стадию: "
                          f"git fetch --tags в репозитории сервиса, затем release_tag check <репозиторий сервиса> --tag <тег релиза> "
                          f"--config <catalog/release/<сервис>.yaml> --record <knowledge> --change {ch.id}"
                          + (f" --service {svc}" if svc else "") + ("" if merge else " --merge <коммит слияния>"))
            continue
        last = own[-1]
        refs = last.get("refs") or {}
        if not refs.get("manifest_commit"):
            # Запись ядра до 4.14.0 сверяла только коммит слияния: сборку, проверенную QA, с тегом не сравнивали (ретро proul-898, п. 5).
            errors.append(f"{label}запись release-tag {last.get('event_id')} без сверки сборки, проверенной QA: перезапустите "
                          f"release_tag check с --record (ядро 4.14.0+)")
            continue
        # Запись гейта сверяла действующую сборку QA и снята после вердикта: иначе её сделали до fail QA или до
        # новой подписанной сборки, и pass относится не к тому, что проверено.
        built = qa_build(qa, svc, len(services) > 1) if qa else None
        if built and not _same_commit(refs.get("manifest_commit"), built):
            errors.append(f"{label}запись release-tag {last.get('event_id')} сверяла сборку {str(refs.get('manifest_commit'))[:12]}, а "
                          f"действующий вердикт QA {qa.get('event_id')} — на {built[:12]}: перезапустите release_tag check с --record")
            continue
        order = [e.get("event_id") for e in ch.events()]
        if qa and qa.get("event_id") in order and order.index(last.get("event_id")) < order.index(qa.get("event_id")):
            errors.append(f"{label}запись release-tag {last.get('event_id')} снята до действующего вердикта QA {qa.get('event_id')}: "
                          "перезапустите release_tag check с --record")
            continue
        if last.get("outcome") == "pass":
            continue
        merge = merge or refs.get("merge_commit")
        what = f"{label}тег {refs.get('tag')}"
        untested = bool(refs.get("manifest_dropped"))

        def covers(e: dict) -> bool:
            # Проверенная QA сборка не в теге: TL принимает именно эту разницу — решение называет SHA сборки QA.
            return not untested or _same_commit((e.get("refs") or {}).get("manifest_commit"), refs.get("manifest_commit"))
        accepted = [e for e in evs[evs.index(last) + 1:]
                    if e.get("kind") == "verdict" and e.get("gate_id") == RELEASE_GATE and is_personal(e)
                    and (e.get("refs") or {}).get("tag") == refs.get("tag")
                    and _same_commit((e.get("refs") or {}).get("merge_commit"), merge) and covers(e) and mine(e)]
        if accepted:
            if accepted[-1].get("outcome") != "pass":
                errors.append(f"{what}: решение TL {accepted[-1].get('outcome')}")
            else:
                errors += person_errors(ch, accepted[-1], "tl", what)
            continue
        errors.append(f"{what}: {'; '.join(refs.get('problems') or ['коммита слияния нет в теге'])}. Дождитесь тега с вливанием "
                      + ("или повторите QA-auto на сборке из тега " if untested else "")
                      + f"либо личное решение TL: transition record <knowledge> {ch.id} --kind verdict --gate {RELEASE_GATE} "
                      f"--actor tl:<логин> --human --stage in-release --outcome pass --ref tag={refs.get('tag')} "
                      f"--ref merge_commit={merge}" + (f" --ref manifest_commit={refs.get('manifest_commit')}" if untested else "")
                      + (f" --ref service={svc}" if svc else "") + " --ref decision_ref=<ссылка на решение>")
    return errors


def finding_errors(ch: Change) -> list[str]:
    """Находки Verifier, требующие решения человека (ADR verifier-finding): до in-test все решены."""
    found = [d for d in ch.decisions() if d.get("kind") == "verifier-finding"]
    errors = []
    waiting = [d["id"] for d in found if d.get("status") in ("open", "proposed")]
    if waiting:
        errors.append(f"находки Verifier без решения человека: {', '.join(waiting)}: решение с decided_by и decision_ref")
    ids = {d["id"] for d in found}
    errors += [e for e in ch.decision_errors() if e.split(":", 1)[0] in ids]
    return errors


def human_decision(ch: Change, role: str, team_role: str, stage: str, sha: str, since: int, what: str) -> tuple[dict | None, list[str]]:
    """Решение человека: личный verdict `pass` со ссылкой на решение, логин и роль сверяются с team.yaml."""
    v = verdict_after(ch, role, stage, sha, since, human=True)
    if not v:
        return None, [f"{what} требует личного решения: verdict {role} с actor.agent=false за {stage} на текущем SHA спеки"]
    if v.get("outcome") != "pass":
        return v, [f"{what}: решение человека {v.get('outcome')}"]
    return v, person_errors(ch, v, team_role, what)


def person_errors(ch: Change, v: dict, team_role: str, what: str) -> list[str]:
    """Личное решение: ссылка на решение и активный участник team.yaml с нужной ролью."""
    errors = []
    if not (v.get("refs") or {}).get("decision_ref"):
        errors.append(f"{what}: нет refs.decision_ref, ссылки на решение")
    who = (v.get("actor") or {}).get("id")
    team = ch.team()
    if not who:
        errors.append(f"{what}: в решении нет логина, укажите --actor {team_role}:<логин>")
    elif team is None:
        errors.append(f"{what}: нет team.yaml, роль {who} не проверить")
    else:
        member = (team.get("members") or {}).get(who) or {}
        if not member.get("active") or team_role not in (member.get("roles") or []):
            errors.append(f"{what}: {who} не активный участник с ролью {team_role}")
    return errors


def return_limit_errors(ch: Change, route: str | None, current: str, target: str) -> list[str]:
    """Возврат сверх лимита — только по личному решению TL, принятому после входа в текущую стадию.

    Считаются записанные переходы: история v3, восстановленная из git, в счёт не идёт. Story возвращает в rework
    гейт split после правки спеки эпика — она уже прошла ревью и решение TL, поэтому этот возврат не ограничен.
    """
    key = "rework" if target == "rework" else f"{current}>{target}"
    limit = RETURN_LIMITS.get(key)
    if limit is None or (key == "rework" and route == "story"):
        return []
    done = sum(1 for e in ch.events() if e.get("kind") == "status-transition" and e.get("trust") != "reconstructed"
               and (e.get("stage") or {}).get("to") == target and (key == "rework" or (e.get("stage") or {}).get("from") == current))
    if done < limit:
        return []
    what = f"возврат {current} → {target}"
    sha = ch.spec_sha256()
    for e in reversed(ch.events_since(ch.last_transition_index(current))):
        actor = e.get("actor") or {}
        if (e.get("kind") == "verdict" and e.get("gate_id") == RETURN_GATE and actor.get("role") == "tl"
                and is_personal(e) and (e.get("stage") or {}).get("to") == target
                and (e.get("hashes") or {}).get("spec_sha256") == sha):
            if e.get("outcome") != "pass":
                return [f"{what}: решение TL {e.get('outcome')}"]
            return person_errors(ch, e, "tl", what)
    return [f"{what}: таких возвратов уже {done} при лимите {limit}. Дальше — личное решение TL: продолжать, сузить объём или "
            f"отменить change. Затем: transition record <knowledge> {ch.id} --kind verdict --gate {RETURN_GATE} "
            f"--actor tl:<логин> --human --stage {target} --outcome pass --ref decision_ref=<ссылка на решение>"]


def conditions(ch: Change, target: str) -> list[str]:
    """Детерминированные условия входа в `target`. Пустой список — можно."""
    errors = stage_conditions(ch, target)
    if target in FROZEN and ch.exists():
        errors = frozen_spec_errors(ch, ch.spec_sha256()) + errors
    return errors


def stage_conditions(ch: Change, target: str) -> list[str]:
    errors: list[str] = []
    # Возврат в sa-review (из qa-review, rework) условий не имеет; вход из draft — первый показ спеки ревьюеру.
    first_review = target == "sa-review" and ch.status().get("status", "draft") == "draft"
    if target in RECOVERY and not first_review:
        return errors
    if first_review and ch.is_seed():
        return [f"черновик спеки не написан: в spec.yaml нет story; SA пишет его по пакету входа requirements/{ch.id}/{INTAKE}"]
    spec = ch.spec()
    errors += [f"spec.yaml: {e}" for e in schema_errors("requirement-package", spec)]
    if errors:
        return errors
    status = ch.status()
    route = spec.get("route")
    sha = ch.spec_sha256()
    current = status.get("status", "draft")
    since = ch.last_transition_index(current)
    open_q = ch.open_decisions("qa-question")
    open_a = ch.open_decisions("arch-finding")

    if route == "story":
        # Спеку подчинённого change пишет только split; ревью и решение TL получены в эпике.
        import split
        errors += split.guard(ch)
        if errors or target == "ready-for-dev":
            return errors
        if current == "ready-for-dev" and target == "in-dev":
            errors += split.start_errors(ch)
        if target == "in-release":
            errors += split.dependency_errors(ch)
    elif target == "in-delivery":
        import split
        return split.sync_errors(ch)
    elif target == "released" and current == "in-delivery":
        import split
        return split.release_errors(ch)
    elif target == "in-dev":
        import split
        split_into = [c.id for c in split.children(ch.knowledge, ch.id)]
        if split_into:
            return [f"change разделён на story ({', '.join(split_into)}): реализация идёт в них, сам он переходит в in-delivery"]
    if target == "sa-review":
        return errors
    if target == "qa-review":
        if open_q:
            errors.append(f"открытые вопросы QA должны быть отвечены перед повторным ревью: {', '.join(d['id'] for d in open_q)}")
        return errors
    if target == "arch-review":
        if open_q:
            errors.append(f"открытые [Qn]: {', '.join(d['id'] for d in open_q)}")
        if not verdict_after(ch, "qa-reviewer", "qa-review", sha, since):
            errors.append("нет вердикта qa-reviewer (pass) на текущем SHA спеки после входа в qa-review")
        else:
            v = verdict_after(ch, "qa-reviewer", "qa-review", sha, since)
            if v.get("outcome") != "pass":
                errors.append(f"вердикт qa-reviewer: {v.get('outcome')}")
        for it in spec.get("integrations", []) or []:
            if not it.get("api"):
                errors.append(f"интеграция {it.get('from')}→{it.get('to')}: нет привязки `api` к контракту каталога")
        return errors
    if target == "ready-for-dev":
        if open_q:
            errors.append(f"открытые [Qn]: {', '.join(d['id'] for d in open_q)}")
        if open_a:
            errors.append(f"открытые [An]: {', '.join(d['id'] for d in open_a)}")
        unchecked = [d["id"] for d in ch.decisions() if d.get("status") == "proposed" and d.get("kind") in ("qa-question", "arch-finding")]
        if unchecked:
            errors.append(f"ответ не принят проверяющим: {', '.join(unchecked)}")
        errors += ch.decision_errors()
        other = [d for d in ch.open_decisions() if d.get("kind") not in ("qa-question", "arch-finding")]
        if other:
            errors.append(f"открытые решения: {', '.join(d['id'] for d in other)}: решение нужно до реализации, иначе вынесите вопрос в отдельный change")
        role, stage = ("arch", "arch-review") if route == "full" else ("qa-reviewer", "qa-review")
        v = verdict_after(ch, role, stage, sha, since)
        if not v:
            errors.append(f"нет вердикта {role} за {stage} на текущем SHA спеки")
        elif v.get("outcome") != "pass":
            errors.append(f"вердикт {role}: {v.get('outcome')}")
        errors += human_decision(ch, "tl", "tl", stage, sha, since, "ready-for-dev")[1]
        if route == "full" and not spec.get("phases"):
            errors.append("full: обязательны phases с отдельно поставляемым MVP")
        return errors
    if target == "in-dev":
        services = set(spec.get("services", []))
        have = {s.get("service") for s in status.get("slices", []) if s.get("checksum")}
        missing = sorted(services - have)
        if missing:
            errors.append(f"нет среза (.spec/<id>/<phase>/, CHECKSUM в status.slices) для: {', '.join(missing)}")
        for rec in status.get("slices", []):
            try:
                fresh = hashlib.sha256(render_slice(build_slice(spec, rec.get("phase"), rec.get("service")))).hexdigest()
            except (ValueError, KeyError) as e:
                errors.append(f"срез {rec.get('service')}/{rec.get('phase')} не пересобирается: {e}")
                continue
            recorded = str(rec.get("checksum"))
            if fresh != recorded and not (16 <= len(recorded) < 64 and fresh.startswith(recorded)):
                errors.append(f"срез {rec.get('service')}/{rec.get('phase')} устарел: записан {recorded[:12]}, по текущей спеке {fresh[:12]}")
        return errors
    if target == "in-test":
        errors += finding_errors(ch)
        errors += verifier_rework(ch, sha, since, require_pass=True)
    if target == "in-test" and len(spec.get("services") or []) > 1:
        # Несколько сервисов: у каждого свой код и свой SHA, поэтому вердикт и трассировка — по каждому сервису.
        role, stage = STAGE_VERDICT[target]
        for svc in spec["services"]:
            v = verdict_after(ch, role, stage, sha, since, service=svc)
            if not v:
                earlier = any(e.get("kind") == "verdict" and (e.get("actor") or {}).get("role") == role
                              and (e.get("refs") or {}).get("service") == svc for e in ch.events())
                hint = (f"; если код и срез сервиса не менялись после возврата: transition carry --service {svc} --commit <SHA>"
                        if earlier else "")
                errors.append(f"{svc}: нет вердикта {role} за {stage} (--ref service={svc}) после входа в {stage}{hint}")
            elif v.get("outcome") != "pass":
                errors.append(f"{svc}: вердикт {role}: {v.get('outcome')}")
            else:
                errors += [f"{svc}: {e}" for e in traceability_errors(ch, (v.get("hashes") or {}).get("producer_commit"), sha, since, svc)]
        return errors
    if target in ("in-test", "in-release", "released"):
        role, stage = STAGE_VERDICT[target]
        if target == "released":
            return human_decision(ch, role, "tl", stage, sha, since, "released")[1] + release_errors(ch, since)
        v = verdict_after(ch, role, stage, sha, since)
        if not v:
            errors.append(f"нет вердикта {role} за {stage} после входа в {stage}")
        elif v.get("outcome") != "pass":
            errors.append(f"вердикт {role}: {v.get('outcome')}")
        else:
            if target == "in-release":
                until = (v.get("refs") or {}).get("valid_until")
                if not until:
                    errors.append("вердикт qa-auto без refs.valid_until (TTL)")
                else:
                    try:
                        moment = dt.datetime.fromisoformat(until)
                        if moment.tzinfo is None:
                            errors.append(f"refs.valid_until без часового пояса: {until}")
                        elif moment < dt.datetime.now(dt.timezone.utc):
                            errors.append(f"вердикт qa-auto истёк: {until}")
                    except ValueError:
                        errors.append(f"refs.valid_until не ISO-8601: {until}")
                manifest = (v.get("hashes") or {}).get("producer_commit")
                if not manifest:
                    errors.append("вердикт qa-auto без hashes.producer_commit (SHA манифеста)")
                # Профиль самостоятельности change (личное решение TL --gate autonomy): подпись QA заменяют записи гейтов,
                # названных профилем, на той же сборке. Без профиля — основной поток: подпись обязательна.
                pname, profile, perrors = autonomy_profile(ch)
                errors += perrors
                gates = (profile or {}).get("auto", {}).get("in-release")
                if gates:
                    errors += auto_errors(ch, pname, gates, since, manifest, "in-release")
                    sign, sign_errors = None, []
                else:
                    sign, sign_errors = human_decision(ch, "qa-reviewer", "qa", stage, sha, since, "in-release")
                errors += sign_errors
                if sign and (sign.get("hashes") or {}).get("producer_commit") != manifest:
                    errors.append(f"in-release: QA подписал другой SHA манифеста, вердикт qa-auto на {manifest}")
                elif sign and not sign_errors:
                    # Подпись относится к вердикту, записанному до неё: повторная запись qa-auto после подписи продлевала
                    # срок и меняла состав сборки без человека (ревью 18.11.2026, H7).
                    order = [e.get("event_id") for e in ch.events()]
                    if order.index(sign.get("event_id")) < order.index(v.get("event_id")):
                        errors.append(f"in-release: вердикт qa-auto {v.get('event_id')} записан после подписи QA "
                                      f"{sign.get('event_id')} — подпись его не видела, нужна новая подпись этой записи")
                services = spec.get("services") or []
                try:
                    built = manifest_of(v.get("refs"))
                except ValueError as e:
                    built = {s: "" for s in services}
                    errors.append(f"вердикт qa-auto: {e}")
                missing = [s for s in services if s not in built] if len(services) > 1 else []
                if missing:
                    errors.append(f"вердикт qa-auto без проверенной сборки сервисов {', '.join(missing)}: --ref manifest="
                                  + ",".join(f"{s}@<sha>" for s in services) + " (по нему release_tag сверяет прод-тег)")
        if target == "in-test" and v:
            errors += traceability_errors(ch, (v.get("hashes") or {}).get("producer_commit"), sha, since)
        if target == "in-release":
            errors += drift_errors(ch, since)
        return errors
    if target == "archived":
        if current == "cancelled":
            return errors
        bad = [d["id"] for d in ch.decisions() if d.get("status") not in TERMINAL_ADR]
        if bad:
            errors.append(f"ADR не в терминальном статусе: {', '.join(bad)}")
        if ch.memory_facts() < 3:
            errors.append(f"knowledge/memory/{ch.id}.md: нужно ≥3 фактов (есть {ch.memory_facts()})")
        retro = ch.dir / "notes" / "retro.md"
        if route in ("standard", "full") and not (retro.is_file() and retro.read_text(encoding="utf-8").strip()):
            errors.append(f"нет requirements/{ch.id}/notes/retro.md: перед архивацией — ретроспектива (скилл retro), "
                          "предложения с доказательством и адресом доставки либо «Предложений нет» с причиной")
        elif route in ("standard", "full"):
            import retro_delivery
            errors += retro_delivery.errors(ch)
        return errors
    return errors


def check(ch: Change, target: str) -> list[str]:
    if not ch.exists():
        return [f"нет {ch.spec_path}"]
    status = ch.status()
    route = status.get("route") or ch.spec().get("route")
    current = status.get("status", "draft")
    if route not in TRANSITIONS:
        return [f"неизвестный маршрут: {route!r}"]
    allowed = TRANSITIONS[route].get(current, ())
    if target not in allowed:
        return [f"{route}: переход {current} → {target} не разрешён (можно: {', '.join(allowed) or '—'})"]
    return return_limit_errors(ch, route, current, target) + conditions(ch, target)


def parse_actor(s: str | None, human: bool) -> dict | None:
    if not s:
        return None
    role, _, ident = s.partition(":")
    a = {"role": role, "agent": not human}
    if ident:
        a["id"] = ident
    return a


def apply(ch: Change, target: str, actor: dict | None, reason: str | None) -> dict:
    validate_actor(actor)
    errors = check(ch, target)
    status = ch.status()
    current = status.get("status", "draft")
    if errors:
        ch.append_event({"event_id": ch.next_event_id("transition"), "kind": "stop", "actor": actor,
                         "stage": {"from": current, "to": target}, "outcome": "stop",
                         "reason": "; ".join(errors)[:2000], "hashes": {"spec_sha256": ch.spec_sha256() if ch.exists() else None},
                         "source": "gates/transition"})
        raise Stop("\n".join(errors))
    status["status"] = target
    status.setdefault("route", ch.spec().get("route"))
    if target == "qa-review":
        status["review_rounds"] = int(status.get("review_rounds", 0)) + 1
    if target == "arch-review":
        status["arch_rounds"] = int(status.get("arch_rounds", 0)) + 1
    errs = schema_errors("status", status)
    if errs:  # до записи события: журнал не должен обгонять состояние
        raise Stop("status.yaml после перехода не проходит схему: " + "; ".join(errs))
    ev = ch.append_event({"event_id": ch.next_event_id("transition"), "kind": "status-transition", "actor": actor,
                          "stage": {"from": current, "to": target}, "reason": reason,
                          "hashes": {"spec_sha256": ch.spec_sha256()}, "source": "gates/transition"})
    ch.write_status(status)
    refresh_docs(ch)
    return ev


def refresh_docs(ch: Change) -> bool:
    """Производные документы change собираются из спеки; без сборщика документов переход их не трогает."""
    return False

def record(ch: Change, kind: str, actor: dict | None, outcome: str | None, gate: str | None,
           stage: str | None, refs: dict | None, reason: str | None) -> dict:
    validate_actor(actor)
    if kind == "verdict" and (not actor or not outcome):
        raise Stop("verdict требует --actor и --outcome")
    if kind == "gate-result" and (not gate or not outcome):
        raise Stop("gate-result требует --gate и --outcome")
    if kind == "gate-result" and (gate in GATE_SOURCES or gate.startswith("verifier-")):
        raise Stop(f"результат гейта {gate} записывает сам гейт с --record: он выводит его из состояния репозитория. "
                   "Запись через transition record не принимается; fail принимает человек вердиктом с --gate, если гейт это допускает")
    if gate == AUTONOMY_GATE and (kind != "verdict" or (actor or {}).get("role") != "tl" or (actor or {}).get("agent") is not False
                                  or not (refs or {}).get("profile") or not (refs or {}).get("decision_ref")):
        raise Stop(f"{AUTONOMY_GATE} — личное решение TL вести change в профиле самостоятельности (fail — отозвать): --kind verdict "
                   "--actor tl:<логин> --human --stage <текущая стадия> --ref profile=<имя> --ref decision_ref=<ссылка на решение>")
    if kind == "gate-result" and ch.exists():
        required = {g for p in autonomy_config(ch)[0]["profiles"].values() for gs in p["auto"].values() for g in gs} | {SHADOW_GATE}
        if gate in required:
            raise Stop(f"результат гейта {gate} заменяет личное решение в профиле самостоятельности: его записывает только сам гейт")
    if gate in ("split", "slice"):
        raise Stop(f"событие гейта {gate} записывает только сам гейт: спеку story собирает split apply, срез — slice build")
    if gate == SPEC_GATE and (kind != "verdict" or (actor or {}).get("role") != "tl" or (actor or {}).get("agent") is not False
                              or not (refs or {}).get("decision_ref")):
        raise Stop(f"{SPEC_GATE} — личное решение TL принять правку спеки после утверждения scope: --kind verdict "
                   "--actor tl:<логин> --human --stage <текущая стадия> --ref decision_ref=<ссылка на решение>")
    if gate == RETURN_GATE and (kind != "verdict" or (actor or {}).get("role") != "tl" or (actor or {}).get("agent") is not False
                                or stage not in ("rework", "in-dev")):
        raise Stop(f"{RETURN_GATE} — личное решение TL о возврате сверх лимита: --kind verdict --actor tl:<логин> --human --stage rework|in-dev")
    if gate == DRIFT_GATE and kind == "verdict" and ((actor or {}).get("role") != "tl" or (actor or {}).get("agent") is not False
                                                     or stage != "in-test" or not (refs or {}).get("merge_commit")
                                                     or not (refs or {}).get("decision_ref")):
        raise Stop(f"{DRIFT_GATE} — личное решение TL принять слияние с дрейфом: --kind verdict --actor tl:<логин> --human "
                   "--stage in-test --ref merge_commit=<sha> --ref decision_ref=<ссылка на решение>")
    if gate == RELEASE_GATE and kind == "verdict" and ((actor or {}).get("role") != "tl" or (actor or {}).get("agent") is not False
                                                       or stage != "in-release" or not (refs or {}).get("merge_commit")
                                                       or not (refs or {}).get("tag") or not (refs or {}).get("decision_ref")):
        raise Stop(f"{RELEASE_GATE} — личное решение TL принять тег без коммита слияния: --kind verdict --actor tl:<логин> "
                   "--human --stage in-release --ref tag=<тег> --ref merge_commit=<sha> --ref decision_ref=<ссылка на решение>")
    stage_obj = {"to": stage} if stage else None
    ev = {"event_id": ch.next_event_id(kind), "kind": kind, "actor": actor, "outcome": outcome,
          "gate_id": gate, "stage": stage_obj, "refs": refs or None, "reason": reason,
          "hashes": {"spec_sha256": ch.spec_sha256()} if ch.exists() else None, "source": "gates/record"}
    if refs and refs.get("producer_commit"):
        ev["hashes"]["producer_commit"] = refs.pop("producer_commit")
    if kind == "verdict" and outcome == "pass" and actor.get("role") == "qa-auto":
        errors = qa_ttl_errors((refs or {}).get("valid_until"))
        errors += manifest_errors(refs, ch.spec().get("services") or [] if ch.exists() else [])
        if errors:
            raise Stop("qa-auto pass не записан: " + "; ".join(errors))
    if kind == "verdict" and actor.get("role") == "verifier" and ch.exists():
        services = ch.spec().get("services") or []
        service = (refs or {}).get("service")
        if service and service not in services:
            raise Stop(f"сервис {service} не из services спеки: {', '.join(services)}")
        if len(services) > 1 and not service:
            raise Stop(f"change нескольких сервисов: укажите --ref service=<{'|'.join(services)}>")
    if kind == "verdict" and outcome == "pass" and actor.get("role") == "verifier":
        service = (refs or {}).get("service") if len(ch.spec().get("services") or []) > 1 else None
        import verifier_steps
        commit = (ev.get("hashes") or {}).get("producer_commit")
        since = ch.last_transition_index(ch.status().get("status", "draft"))
        errors = traceability_errors(ch, commit, ch.spec_sha256(), since, service)
        # Сравнение с базой и мутации — записями о выполненных командах, а не строкой отчёта (гейт verifier_steps).
        errors += verifier_steps.errors(ch, commit, since, service)
        errors += verifier_steps.observed_errors(refs)
        # Проверки не стали слабее: подавления, отключённые и удалённые тесты, сниженные пороги (гейт floor_guard).
        import floor_guard
        errors += floor_guard.errors(ch, commit, since, service, refs)
        # Каждый AC — своим тестом: строка, вызывающая условие «когда», названа и сверена с кодом (гейт ac_map).
        import ac_map
        errors += ac_map.errors(ch, commit, since, service, refs)
        if errors:
            raise Stop("verifier pass не записан: " + "; ".join(errors))
    errs = schema_errors("evidence-event", {k: v for k, v in ev.items() if v is not None} | {"schema_version": 1, "change_id": ch.id, "occurred_at": "x"})
    if errs:
        raise Stop("событие не проходит схему: " + "; ".join(errs))
    written = ch.append_event(ev)
    if kind == "verdict" and not gate and is_personal(written) and ch.exists():
        shadow(ch, written)
    return written


def manifest_of(refs: dict | None) -> dict[str, str]:
    """SHA сборок, проверенных QA-auto, по сервисам: --ref manifest=<сервис>@<sha>[,<сервис>@<sha>].

    Вердикт один на change, а сборки у каждого сервиса свои: producer_commit не говорит, какому сервису он принадлежит
    (proul-898: SHA legal-accounts в producer_commit, corp-applications — в произвольном ref). По manifest гейт release_tag
    сверяет, что прод-тег сервиса содержит именно проверенную сборку. Неверная запись — ValueError.
    """
    raw = (refs or {}).get("manifest")
    if not raw:
        return {}
    out: dict[str, str] = {}
    for part in str(raw).split(","):
        svc, sep, sha = part.strip().partition("@")
        if not sep or not svc or not re.fullmatch(r"[0-9a-f]{7,40}", sha):
            raise ValueError(f"manifest: {part.strip()!r} — нужно <сервис>@<sha>")
        if svc in out:
            raise ValueError(f"manifest: сервис {svc} указан дважды")
        out[svc] = sha
    return out


def manifest_errors(refs: dict | None, services: list[str]) -> list[str]:
    """Манифест в вердикте qa-auto: сервисы из спеки; у change нескольких сервисов он обязателен."""
    try:
        m = manifest_of(refs)
    except ValueError as e:
        return [str(e)]
    errors = [f"manifest: сервис {svc} не из services спеки: {', '.join(services)}" for svc in m if services and svc not in services]
    if len(services) > 1 and not m:
        errors.append("change нескольких сервисов: нужен --ref manifest=" + ",".join(f"{s}@<sha>" for s in services)
                      + " — проверенная сборка каждого сервиса (по ней release_tag сверяет прод-тег)")
    return errors


def qa_ttl_errors(until: str | None, now: dt.datetime | None = None) -> list[str]:
    """Срок вердикта qa-auto при записи: ISO-8601 с часовым поясом, в будущем, не дальше QA_VERDICT_TTL_DAYS суток.

    Проверяется при записи, а не при переходе: уже записанный вердикт остаётся действительным до своего valid_until.
    """
    if not until:
        return ["нужен --ref valid_until=<ISO-8601 с часовым поясом>: срок действия вердикта"]
    try:
        moment = dt.datetime.fromisoformat(str(until))
    except ValueError:
        return [f"valid_until не ISO-8601: {until}"]
    if moment.tzinfo is None:
        return [f"valid_until без часового пояса: {until}"]
    now = now or dt.datetime.now(dt.timezone.utc)
    if moment <= now:
        return [f"valid_until уже прошёл: {until}"]
    if moment - now > dt.timedelta(days=QA_VERDICT_TTL_DAYS):
        return [f"valid_until дальше {QA_VERDICT_TTL_DAYS} суток от записи: {until}; срок — не дольше {QA_VERDICT_TTL_DAYS} суток от прогона"]
    return []


def _same_commit(a: str | None, b: str | None) -> bool:
    return bool(a and b and (a.startswith(b) or b.startswith(a)))


def _fresh_slices(ch: Change, spec: dict, service: str) -> set[str]:
    """CHECKSUM срезов сервиса, пересобранных по текущей спеке (по фазам из status.slices)."""
    out = set()
    for rec in ch.status().get("slices", []):
        if rec.get("service") != service:
            continue
        try:
            out.add(hashlib.sha256(render_slice(build_slice(spec, rec.get("phase"), service))).hexdigest())
        except (ValueError, KeyError):
            continue
    return out


def carry(ch: Change, service: str, commit: str, actor: dict | None, reason: str | None) -> list[dict]:
    """Перенос вердикта verifier и трассировки сервиса через возврат change в in-dev.

    Change нескольких сервисов возвращают в in-dev ради правки одного из них — напрямую из in-test или через
    rework, если правилась спека. Условие in-test считает записи только после входа в стадию, и вердикты остальных
    сервисов обнуляются, хотя их код тот же. Перенос копирует последние записи сервиса со ссылкой refs.carried_from,
    если: сервис из services спеки; change в in-dev и раньше уже был в in-test; после входа в in-dev записей сервиса
    нет; последний вердикт verifier сервиса до возврата — pass на `commit`; последняя трассировка сервиса до
    возврата — pass на том же коммите. Спека могла измениться, но срез сервиса — нет: CHECKSUM среза в трассировке
    равен срезу, пересобранному по текущей спеке; тогда копии получают текущий spec_sha256 и refs.carried_spec_from.
    `commit` — текущая голова ветки сервиса: перенос подтверждает, что она та же, что проверял verifier.
    Решения не принимает: если сервис или его срез меняли, нужна новая проверка, и перенос откажет.
    """
    validate_actor(actor)
    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    spec = ch.spec()
    services = spec.get("services") or []
    if len(services) < 2:
        raise Stop("перенос нужен только change нескольких сервисов: единственный сервис после возврата проверяется заново")
    if service not in services:
        raise Stop(f"сервис {service} не из services спеки: {', '.join(services)}")
    role, stage = STAGE_VERDICT["in-test"]
    current = ch.status().get("status", "draft")
    if current != stage:
        raise Stop(f"перенос выполняется в {stage}, change в {current}")
    since = ch.last_transition_index(stage)
    evs = ch.events()
    before, after = (evs[:since], evs[since + 1:]) if since >= 0 else ([], evs)
    if not any(e.get("kind") == "status-transition" and (e.get("stage") or {}).get("from") == "in-test" for e in evs[:since + 1]):
        raise Stop(f"перенос только после возврата из in-test в {stage}: change ещё не был в in-test")

    def own(e: dict, kind: str) -> bool:
        if e.get("kind") != kind or (e.get("refs") or {}).get("service") != service:
            return False
        if kind == "verdict":
            return (e.get("actor") or {}).get("role") == role and (e.get("stage") or {}).get("to") == stage
        return own_result(e, "traceability")

    fresh = [e["event_id"] for e in after if own(e, "verdict") or own(e, "gate-result")]
    if fresh:
        raise Stop(f"после входа в {stage} у {service} уже есть записи ({', '.join(fresh)}): переносить нечего, "
                   "доведите новую проверку")
    sha = ch.spec_sha256()
    verdicts = [e for e in before if own(e, "verdict")]
    if not verdicts:
        raise Stop(f"у {service} нет вердикта {role} до возврата: переносить нечего")
    v = verdicts[-1]
    vh = v.get("hashes") or {}
    errors = []
    if v.get("outcome") != "pass":
        errors.append(f"последний вердикт {role} по {service} до возврата: {v.get('outcome')}")
    spec_changed = vh.get("spec_sha256") != sha
    if not _same_commit(vh.get("producer_commit"), commit):
        errors.append(f"вердикт на {str(vh.get('producer_commit'))[:12]}, а голова {service} {commit[:12]}: "
                      "код сервиса менялся, нужна новая проверка")
    traces = [e for e in before if own(e, "gate-result")]
    if not traces:
        errors.append(f"у {service} нет трассировки до возврата")
    else:
        t = traces[-1]
        th = t.get("hashes") or {}
        if t.get("outcome") != "pass":
            errors.append(f"последняя трассировка {service} до возврата: {t.get('outcome')}")
        if th.get("spec_sha256") != vh.get("spec_sha256"):
            errors.append("трассировка и вердикт получены на разных версиях спеки")
        if not _same_commit(th.get("producer_commit"), vh.get("producer_commit")):
            errors.append(f"трассировка на {str(th.get('producer_commit'))[:12]}, вердикт на {str(vh.get('producer_commit'))[:12]}")
        recorded = [r.get("checksum") for r in ch.status().get("slices", []) if r.get("service") == service]
        if th.get("slice_checksum") and recorded and th["slice_checksum"] not in recorded:
            errors.append("срез сервиса изменился после трассировки")
        if spec_changed:
            fresh = _fresh_slices(ch, spec, service)
            if not th.get("slice_checksum"):
                errors.append("спека изменилась, а в трассировке нет CHECKSUM среза: нельзя доказать, что срез сервиса тот же — нужна новая проверка")
            elif th["slice_checksum"] not in fresh:
                errors.append("спека изменилась вместе со срезом сервиса: нужна новая проверка")
    if errors:
        raise Stop("перенос не выполнен:\n" + "\n".join(errors))

    note = reason or (f"перенос через возврат в {stage}: код {service} не менялся ({commit[:12]})"
                      + (", срез по новой спеке тот же" if spec_changed else ""))
    copies = []
    for src, kind in ((t, "gate-result"), (v, "verdict")):
        ev = {k: val for k, val in src.items() if k not in ("event_id", "occurred_at", "schema_version", "change_id", "trust")}
        ev["refs"] = dict(src.get("refs") or {}, carried_from=src["event_id"])
        if spec_changed:
            ev["refs"]["carried_spec_from"] = (src.get("hashes") or {}).get("spec_sha256")
            ev["hashes"] = dict(src.get("hashes") or {}, spec_sha256=sha)
        if actor:
            ev["refs"]["carried_by"] = actor.get("id") or actor.get("role")
        ev["reason"] = note
        ev["source"] = "gates/carry"
        errs = schema_errors("evidence-event", ev | {"schema_version": 1, "change_id": ch.id, "occurred_at": "x", "event_id": f"{ch.id}/{kind}/000"})
        if errs:
            raise Stop(f"копия {src['event_id']} не проходит схему: " + "; ".join(errs))
        copies.append((kind, ev))
    out = []
    for kind, ev in copies:  # трассировка раньше вердикта, как при обычной записи
        ev["event_id"] = ch.next_event_id(kind)
        out.append(ch.append_event(ev))
    return out


def replay(ch: Change, warnings: list[str] | None = None) -> list[str]:
    """events.jsonl: каждая пара (from → to) status-transition разрешена графом маршрута; конец = status.yaml.

    Нарушения в событиях с trust=reconstructed уходят в warnings: это история v3, восстановленная
    из git, где статус могли менять вручную. Они видны, но не блокируют.
    """
    errors = []
    warnings = [] if warnings is None else warnings
    route = ch.status().get("route") or ch.spec().get("route")
    graph = TRANSITIONS.get(route)
    if not graph:
        return [f"{ch.id}: неизвестный маршрут {route!r}"]
    last = None
    for e in ch.events():
        if e.get("kind") != "status-transition":
            continue
        st = e.get("stage") or {}
        frm, to = st.get("from"), st.get("to")
        if frm is None:
            frm = last or "draft"
        sink = warnings if e.get("trust") == "reconstructed" else errors
        if last is not None and frm != last:
            sink.append(f"{ch.id}: разрыв цепочки: ожидали from={last}, событие {e.get('event_id')} from={frm}")
        if to not in graph.get(frm, ()) and not (frm == to):
            sink.append(f"{ch.id}: {e.get('event_id')}: {frm} → {to} не разрешён для {route}")
        last = to
    final = ch.status().get("status")
    if last is not None and final != last:
        errors.append(f"{ch.id}: status.yaml={final}, последнее событие={last}")
    return errors


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("check", "apply"):
        p = sub.add_parser(name)
        p.add_argument("knowledge", type=Path)
        p.add_argument("id")
        p.add_argument("target")
        p.add_argument("--actor")
        p.add_argument("--human", action="store_true")
        p.add_argument("--reason")
    p = sub.add_parser("record")
    p.add_argument("knowledge", type=Path)
    p.add_argument("id")
    p.add_argument("--kind", required=True, choices=["verdict", "gate-result", "note", "artifact-published"])
    p.add_argument("--actor")
    p.add_argument("--human", action="store_true")
    p.add_argument("--outcome", choices=["pass", "fail", "unknown", "stop"])
    p.add_argument("--gate")
    p.add_argument("--stage")
    p.add_argument("--ref", action="append", default=[], help="k=v, повторяемый")
    p.add_argument("--reason")
    p = sub.add_parser("carry")
    p.add_argument("knowledge", type=Path)
    p.add_argument("id")
    p.add_argument("--service", required=True)
    p.add_argument("--commit", required=True, help="текущая голова ветки сервиса")
    p.add_argument("--actor", required=True)
    p.add_argument("--human", action="store_true")
    p.add_argument("--reason")
    p = sub.add_parser("replay")
    p.add_argument("knowledge", type=Path)
    p.add_argument("id", nargs="?")
    p.add_argument("--all", action="store_true")
    a = ap.parse_args(argv)

    try:
        if a.cmd == "check":
            errs = check(Change(a.knowledge, a.id), a.target)
            print("OK" if not errs else "STOP:\n - " + "\n - ".join(errs))
            return 1 if errs else 0
        if a.cmd == "apply":
            ev = apply(Change(a.knowledge, a.id), a.target, parse_actor(a.actor, a.human), a.reason)
            print(f"{a.id}: {ev['stage']['from']} → {ev['stage']['to']} ({ev['event_id']})")
            return 0
        if a.cmd == "record":
            refs = dict(kv.split("=", 1) for kv in a.ref)
            ev = record(Change(a.knowledge, a.id), a.kind, parse_actor(a.actor, a.human), a.outcome, a.gate, a.stage, refs, a.reason)
            print(f"{a.id}: {ev['kind']} {ev.get('outcome') or ''} ({ev['event_id']})")
            return 0
        if a.cmd == "carry":
            for ev in carry(Change(a.knowledge, a.id), a.service, a.commit, parse_actor(a.actor, a.human), a.reason):
                print(f"{a.id}: {ev['kind']} {ev.get('outcome') or ''} ({ev['event_id']} ← {ev['refs']['carried_from']})")
            return 0
        if a.cmd == "replay":
            ids = [a.id] if a.id else sorted(p.name for p in (a.knowledge / "requirements").iterdir() if p.is_dir())
            errs, warns = [], []
            for cid in ids:
                errs += replay(Change(a.knowledge, cid), warns)
            print(f"replay: {len(ids)} change, ошибок {len(errs)}, предупреждений {len(warns)}")
            for e in errs:
                print(" - ОШИБКА", e)
            for w in warns:
                print(" - предупреждение (reconstructed)", w)
            return 1 if errs else 0
    except Stop as s:
        print("STOP:\n" + "\n".join(" - " + l for l in str(s).splitlines()))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
