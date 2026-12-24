#!/usr/bin/env python3
"""Что дальше: по каждому активному change — следующий переход, кто должен действовать и что мешает.

    next_step.py <knowledge> [<id> ...] [--json] [--all]

Только чтение: ничего не запускает и не записывает. Условия берёт у гейта transition (тот же check, что при переходе),
поэтому ответ не расходится с тем, что гейт потребует на деле. Оператору это список «что запускать сейчас и чего
ждать от людей»; диспетчеру ролей — вход в формате JSON.

Кого ждём (`waiting`):
  transition   условия выполнены — можно выполнять переход
  role:<роль>  нужна работа роли: ответы SA, ревью, реализация, проверка Verifier
  human:<роль> нужно решение человека: ADR с decider, внешнее подтверждение, личный вердикт TL или подпись QA
               (`владелец контракта` — интеграция не привязана к контракту, и SA привязать её не смогла)
  stories      эпик разделён: ждёт выпуска своих story
  story:<id>   story ждёт выпуска story, от которой зависит

Пока ждём людей, на стадиях ревью требований может быть работа роли, которая от их решений не зависит: ответ SA на
вопрос ревьюера, проверка ответа, привязка интеграции к контракту, само ревью на текущей спеке. Её называет поле
`meanwhile`: ожидание людей (`waiting`) при этом не снимается.

Вопрос принадлежит стадии, на которой он возник (`sa-question` — sa-review, `qa-question` — qa-review,
`arch-finding` — arch-review): открытый без decider отвечает SA на любой стадии, а предложенный ответ подтверждает
ревьюер этой же стадии. Ответ, который ждёт ревьюера другой стадии (например, `qa-question` в `proposed` после
возврата из rework в sa-review), перечислен в `pending_review` и переход не держит: иначе ревьюер аналитики
повторял бы pass на той же спеке, а QA своих вопросов не получал. Явный владелец из числа ревьюеров (`owner`) важнее
вида вопроса.

«Точно чужим» считается только вопрос ревьюера другой стадии. ADR без decider, у которого такого владельца нет —
унаследованные `decision`, `assumption`, иной вид, — стадию держит, как и прежде: предложенный (`proposed`)
проверяет ревьюер текущей стадии, открытый (`open`) отвечает SA. Прежний pass ревьюера на том же снимке его не
закрывает: иначе неоднозначный вопрос прячется за счёт узкого вида (пилот ЦР, 0d93e089).

Пакет входа (`notes/intake/`) мог обновиться после того, как SA написала спеку: владелец принял решение, вышла новая
версия источника. Пока сессия SA не сверила спеку с текущим пакетом, до принятия требований ждём её (`role:sa`), даже если
условия перехода выполнены: сверка меняет спеку, а ревью действует на один её снимок.

По умолчанию показаны change ядра v4 не в конечной стадии. Зеркала change, которые команда ведёт по v3 (есть каталог
`changes/<id>` рядом с knowledge/), пропускаются: их стадии двигает v3. `--all` показывает и их.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import review_loop  # noqa: E402
import transition as T  # noqa: E402
from changelib import Change  # noqa: E402

FINAL = {"archived", "cancelled"}
# Следующая стадия по ходу процесса: «*» — для остальных маршрутов.
FORWARD = {
    "draft": {"fast": "qa-review", "story": "ready-for-dev", "*": "sa-review"},
    "sa-review": {"*": "qa-review"},
    "qa-review": {"full": "arch-review", "*": "ready-for-dev"},
    "arch-review": {"*": "ready-for-dev"},
    "rework": {"fast": "qa-review", "story": "ready-for-dev", "*": "sa-review"},
    "ready-for-dev": {"*": "in-dev"},
    "in-delivery": {"*": "released"},
    "in-dev": {"*": "in-test"},
    "in-test": {"*": "in-release"},
    "in-release": {"*": "released"},
    "released": {"*": "archived"},
    "rolled-back": {"*": "rework"},
}
# Чья работа держит стадию, если условия перехода не выполнены и людей не ждём.
WORKER = {"draft": "sa", "sa-review": "sa-reviewer", "qa-review": "qa-reviewer", "arch-review": "arch", "rework": "sa",
          "ready-for-dev": "dev", "in-dev": "dev", "in-test": "qa-auto", "in-release": "tl", "released": "sa", "rolled-back": "sa"}
QUESTION_OWNER = {"sa-review": "sa-reviewer", "qa-review": "qa-reviewer", "arch-review": "arch"}
# Вид вопроса, на который SA отвечает на стадии (тот же, что у петли review_loop): ответ на него подтверждает ревьюер стадии.
QUESTION_KIND = review_loop.SA_QUESTION
STAGE_OF_KIND = {kind: stage for stage, kind in QUESTION_KIND.items()}
# Явный владелец ADR из числа ревьюеров (`owner`) называет стадию подтверждения точнее, чем вид вопроса.
OWNER_STAGE = {role: stage for stage, role in QUESTION_OWNER.items()}
# Ревьюер, чей вердикт на текущей спеке — условие выхода из стадии (у sa-review такого условия у гейта нет).
REVIEWER = {"qa-review": "qa-reviewer", "arch-review": "arch"}
# Стадии, на которых спеку ещё приводят к пакету входа: после принятия требований пакет меняет только rework.
SYNC_STAGES = ("draft", "sa-review", "qa-review", "arch-review", "rework")
UNBOUND = "нет привязки `api`"
CONTRACT_OWNER = "владелец контракта"


def hours_in_stage(ch: Change, stage: str, now: dt.datetime) -> float | None:
    i = ch.last_transition_index(stage)
    if i < 0:
        return None
    try:
        t = dt.datetime.fromisoformat(str(ch.events()[i].get("occurred_at")))
    except ValueError:
        return None
    return round((now - t).total_seconds() / 3600, 1) if t.tzinfo else None


def intake_gap(ch: Change, stage: str | None = None) -> bool:
    """Пакет входа отличается от того, с которым сверилась последняя завершённая сессия SA (или сверка не записана).

    Спеку, которую писал человек, сверяет человек: без сессий SA разрыва нет.
    """
    stage = stage or ch.status().get("status", "draft")
    if stage not in SYNC_STAGES or ch.intake() is None or ch.is_seed():
        return False
    runs = [e for e in ch.events() if e.get("kind") == "role-run" and (e.get("actor") or {}).get("role") == "sa"
            and (e.get("refs") or {}).get("exit") == "completed"]
    return bool(runs) and (runs[-1].get("hashes") or {}).get("intake_sha256") != ch.intake_sha256()


def sa_tried(ch: Change, stage: str) -> bool:
    """SA уже работала в этой стадии и оставила текущую спеку: повторный запуск привязку интеграций не добавит."""
    sha = ch.spec_sha256()
    return any(e.get("kind") == "role-run" and (e.get("actor") or {}).get("role") == "sa"
               and (e.get("hashes") or {}).get("spec_sha256") == sha
               for e in ch.events()[ch.last_transition_index(stage) + 1:])


def is_human(d: dict) -> bool:
    """ADR решает человек: назначен decider или это подтверждение смежной команды."""
    return bool(d.get("decider") or d.get("kind") == "external-confirmation")


def reviewer_stage(d: dict) -> str | None:
    """Стадия ревьюера, который подтверждает ответ на ADR; None — не вопрос ревьюера (решение, допущение, иной вид).

    Вид вопроса называет проверяющего: `qa-question` — qa-review, `arch-finding` — arch-review. Явный владелец из числа
    ревьюеров (`owner`) важнее вида: вопрос с `owner: sa-reviewer` подтверждают на sa-review, а не там, куда ведёт вид.
    """
    return OWNER_STAGE.get(d.get("owner")) or STAGE_OF_KIND.get(d.get("kind"))


def awaiting_reviewer(decisions: list[dict], stage: str) -> list[dict]:
    """Предложенные без decider (`proposed`) ответы на вопросы ревьюера этой стадии: их подтверждает этот ревьюер.

    Ответ на вопрос другой стадии подтверждает его ревьюер у себя — здесь работой ревьюера он не считается.
    """
    return [d for d in decisions if d.get("status") == "proposed" and not is_human(d) and reviewer_stage(d) == stage]


def without_reviewer(decisions: list[dict]) -> list[dict]:
    """Предложенные без decider ADR, у которых нет ревьюера-владельца: унаследованные `decision`, `assumption`, иной вид.

    Их никто не подтвердил, и прежний pass ревьюера на том же снимке этого не меняет: пока ревьюер стадии не примет
    (или не вернёт) такой ADR, стадия его держит. Вопрос ревьюера другой стадии сюда не входит — его подтвердят там.
    """
    return [d for d in decisions if d.get("status") == "proposed" and not is_human(d) and reviewer_stage(d) is None]


def pending_review(decisions: list[dict]) -> list[dict]:
    """Предложенные без decider ответы, ждущие ревьюера другой стадии: на какой стадии и кто их подтверждает."""
    out = []
    for d in decisions:
        stage = reviewer_stage(d)
        if stage and d in awaiting_reviewer(decisions, stage):
            out.append({"id": d["id"], "kind": d.get("kind"), "stage": stage, "reviewer": QUESTION_OWNER[stage]})
    return out


def pending_review_text(items: list[dict]) -> str:
    return "; ".join(f"ответ на {i['id']} ({i['kind']}) ждёт ревьюера {i['reviewer']} на {i['stage']}" for i in items)


def review_work(ch: Change, stage: str, blockers: list[str], proposed: list, unanswered: list) -> str | None:
    """Роль, чья работа на стадии ревью требований не ждёт решений людей; None — такой работы нет.

    Привязка интеграции стоит раньше ревью: она меняет спеку, а вердикт ревьюера действует на один её снимок.
    `proposed` — ответы без decider; ревьюера занимает ответ на вопрос этой стадии (awaiting_reviewer) и предложенный
    без проверяющего ADR (without_reviewer).
    """
    if intake_gap(ch, stage):
        return "sa"
    if stage not in QUESTION_OWNER:
        return None
    if awaiting_reviewer(proposed, stage) or without_reviewer(proposed):
        return QUESTION_OWNER[stage]
    if unanswered:
        return "sa"
    if any(UNBOUND in b for b in blockers) and not sa_tried(ch, stage):
        return "sa"
    reviewer = REVIEWER.get(stage)
    if reviewer and not T.verdict_after(ch, reviewer, stage, ch.spec_sha256(), ch.last_transition_index(stage)):
        return reviewer
    return None


def step(ch: Change, now: dt.datetime | None = None) -> dict:
    import split
    now = now or dt.datetime.now(dt.timezone.utc)
    status = ch.status()
    stage = status.get("status", "draft")
    route = status.get("route") or ch.spec().get("route")
    out = {"id": ch.id, "route": route, "stage": stage, "hours_in_stage": hours_in_stage(ch, stage, now), "target": None,
           "waiting": None, "meanwhile": None, "blockers": [], "decisions": [], "pending_review": []}
    if stage in FINAL:
        out["waiting"] = "nothing"
        return out
    target = (FORWARD.get(stage) or {}).get(route) or (FORWARD.get(stage) or {}).get("*")
    if stage == "ready-for-dev" and route != "story":
        if split.children(ch.knowledge, ch.id):
            target = "in-delivery"
    out["target"] = target
    blockers = T.check(ch, target) if target else [f"для стадии {stage} следующий шаг не определён"]
    out["blockers"] = blockers

    decisions = ch.decisions()
    human = [d for d in decisions if d.get("status") in ("open", "proposed") and is_human(d)]
    proposed = [d for d in decisions if d.get("status") == "proposed" and d not in human]
    unanswered = [d for d in decisions if d.get("status") == "open" and d not in human]
    out["decisions"] = [{"id": d["id"], "kind": d.get("kind"), "status": d.get("status"), "decider": d.get("decider"),
                         **({"owner": d["owner"]} if d.get("owner") else {})} for d in human + proposed + unanswered]
    out["pending_review"] = [i for i in pending_review(decisions) if STAGE_OF_KIND.get(i["kind"]) != stage]  # свой вопрос — работа ревьюера стадии
    # Предложенный без проверяющего ADR ждёт ревьюера этой стадии: он виден в той же строке, что и чужие вопросы.
    unowned = without_reviewer(decisions) if stage in QUESTION_OWNER else []
    out["pending_review"] += [{"id": d["id"], "kind": d.get("kind"), "stage": stage, "reviewer": QUESTION_OWNER[stage]} for d in unowned]
    own = awaiting_reviewer(decisions, stage) + unowned
    returns = {key: sum(1 for e in ch.events() if e.get("kind") == "status-transition" and e.get("trust") != "reconstructed"
                        and (e.get("stage") or {}).get("to") == key.split(">")[-1]
                        and (key == "rework" or (e.get("stage") or {}).get("from") == key.split(">")[0]))
               for key in T.RETURN_LIMITS}
    out["returns"] = {k: f"{v} из {T.RETURN_LIMITS[k]}" for k, v in returns.items() if v}

    personal = [b for b in blockers if "личного решения" in b or "личное решение" in b]
    gap = intake_gap(ch, stage)
    if not blockers and not gap:
        out["waiting"] = "transition"
    elif not blockers:
        out["waiting"] = "role:sa"
        out["blockers"] = [f"пакет входа requirements/{ch.id}/notes/intake/ обновился после работы SA: спека с ним не сверена"]
    elif route == "story" and any(b.startswith(split.STALE_STORY) for b in blockers):
        out["waiting"] = "split:" + status["parent_change"]
    elif stage == "in-delivery":
        out["waiting"] = "stories"
    elif any("зависит от" in b or "depends_on" in b for b in blockers) and route == "story" and len(blockers) == 1:
        out["waiting"] = "story:" + ", ".join(ch.spec().get("stories", [{}])[0].get("depends_on") or [])
    elif human:
        out["waiting"] = "human:" + ", ".join(sorted({d.get("decider") or "смежная команда" for d in human}))
        out["meanwhile"] = review_work(ch, stage, blockers, proposed, unanswered)
    elif own:
        out["waiting"] = f"role:{QUESTION_OWNER[stage]}"
    elif unanswered or gap:
        out["waiting"] = "role:sa"
    elif stage in QUESTION_OWNER and any(UNBOUND in b for b in blockers):
        work = review_work(ch, stage, blockers, proposed, unanswered)
        out["waiting"] = f"role:{work}" if work else f"human:{CONTRACT_OWNER}"
    elif personal and len(personal) == len(blockers):
        out["waiting"] = "human:" + ("qa" if stage == "in-test" else "tl")
    elif stage == "in-dev" and any(b.startswith(T.DEV_FIX) for b in blockers):
        out["waiting"] = "role:dev"
    elif stage == "in-dev" and any("verifier" in b or "traceability" in b or "floor-guard" in b for b in blockers):
        out["waiting"] = "role:verifier"
    else:
        out["waiting"] = f"role:{WORKER.get(stage, 'sa')}"
    return out


def render(s: dict) -> str:
    age = f", в стадии {s['hours_in_stage']} ч" if s["hours_in_stage"] is not None else ""
    head = f"{s['id']} [{s['route']}] {s['stage']}{age}"
    if s["waiting"] == "nothing":
        return f"{head}: завершён"
    what = {"transition": f"условия выполнены — transition apply <knowledge> {s['id']} {s['target']}",
            "stories": "ждёт выпуска своих story"}.get(s["waiting"])
    if what is None:
        kind, _, who = s["waiting"].partition(":")
        what = {"role": f"работа роли {who}", "human": f"решение человека ({who})", "story": f"ждёт выпуска story {who}",
                "split": f"ждёт сверки story с эпиком {who}"}[kind]
    if s.get("meanwhile"):
        what += f"; тем временем — работа роли {s['meanwhile']}"
    lines = [f"{head} → {s['target']}: {what}"]
    if s.get("pending_review"):
        lines.append("    " + pending_review_text(s["pending_review"]))
    if s.get("returns"):
        lines.append("    возвраты: " + ", ".join(f"{k} {v}" for k, v in s["returns"].items()))
    lines += [f"    - {b[:260]}" for b in s["blockers"][:6]]
    if len(s["blockers"]) > 6:
        lines.append(f"    … ещё {len(s['blockers']) - 6}")
    return "\n".join(lines)


def is_mirror(knowledge: Path, cid: str) -> bool:
    return (knowledge.parent / "changes" / cid).is_dir()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("knowledge", type=Path)
    ap.add_argument("ids", nargs="*")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--all", action="store_true", help="включая зеркала v3 и завершённые change")
    a = ap.parse_args(argv)
    root = a.knowledge / "requirements"
    ids = a.ids or (sorted(p.name for p in root.iterdir() if (p / "spec.yaml").is_file()) if root.is_dir() else [])
    rows = []
    for cid in ids:
        ch = Change(a.knowledge, cid)
        if not ch.exists():
            print(f"STOP: нет {ch.spec_path}", file=sys.stderr)
            return 1
        if not a.ids and not a.all and (is_mirror(a.knowledge.resolve(), cid) or ch.status().get("status") in FINAL):
            continue
        try:
            rows.append(step(ch))
        except (ValueError, KeyError) as e:  # битый артефакт одного change не прячет остальные
            rows.append({"id": cid, "route": None, "stage": ch.status().get("status"), "hours_in_stage": None, "target": None,
                         "waiting": "role:sa", "meanwhile": None, "blockers": [f"артефакты change не читаются: {e}"], "decisions": [],
                         "pending_review": []})
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
        return 0
    order = {"transition": 0, "role": 1, "human": 2, "story": 3, "stories": 4, "nothing": 5}
    for s in sorted(rows, key=lambda r: (order.get(str(r["waiting"]).split(":")[0], 9), r["id"])):
        print(render(s))
    if not rows:
        print("активных change ядра v4 нет")
    return 0


if __name__ == "__main__":
    sys.exit(main())
