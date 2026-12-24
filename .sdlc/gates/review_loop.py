#!/usr/bin/env python3
"""Петля SA ⇄ ревьюер между агентами на стадии sa-review или qa-review.

    review_loop.py <knowledge> <id> --stage sa-review|qa-review --runner "<команда>" [--max-rounds 3] [--timeout 3600]
                   [--log-dir DIR]

Раунд: ревьюер выносит вердикт и пишет вопросы (ADR); если остались вопросы, на которые отвечает агент, SA отвечает
фактами из кода и правкой спеки (ADR → proposed); следующий раунд начинается с проверки ответов ревьюером на новом
снимке. Каждый шаг — отдельная сессия с пустым контекстом: гейт запускает `--runner`, подставляя {role}, {prompt},
{knowledge}, {id}, {round}, {agent} — агент роли без права правки у ревьюера (или берёт команду из SDLC_REVIEW_RUNNER).

Остановка: вердикт pass и ноль открытых вопросов; остались только вопросы с решением человека (decider) или
внешним подтверждением — список уходит человеку; лимит раундов; шаг не оставил вердикта. Итог берётся из артефактов
(вердикт в events.jsonl, ADR, SHA спеки), а не из кода возврата сессии: поток модели может оборваться после записи.
Каждый раунд — событие review-round: в refs исход каждой сессии (completed, timeout, error) и её код возврата.
Статус change гейт не меняет и решений людей не принимает. С `--log-dir` вывод каждой сессии сохраняется в файл, и,
если это журнал `opencode run --format json`, расход токенов записывается событием role-run (гейт role_run).

Повторное ревью (extract) получает в задание выжимку одного из трёх видов. Первый цикл — вердикта ревьюера после входа
в стадию нет, задание прежнее. Узкий повтор — прежний снимок найден в Git (база — запись журнала: роль, стадия, снимок
вердикта), а изменение предметно невелико: изменённых критериев, затронутых story, привязок интеграций и иных разделов
не больше AC_LIMIT, STORY_LIMIT, BINDING_LIMIT и SECTION_LIMIT, состав story, маршрут и фазы не менялись. Число строк
diff на режим не влияет: переносы YAML и контекст дают десятки строк на одну правку AC — diff вкладывается целиком, когда
помещается, иначе даётся команда. Выжимка называет обе SHA снимков целиком, прежний вердикт как запись журнала, по тегам
какие критерии стали другими и что именно в наблюдаемых условиях, привязки интеграций (api, contract: было → стало),
изменения вне критериев, снимки каталога контрактов, опирающиеся на них интеграции и содержательный diff их тела, статусы ADR, открытые замечания с ID
и область повторных проверок — смежные критерии и зависимые story; на тела и ответы ADR даётся команда, когда они не
помещаются. Полное ревью — прежний снимок в Git не найден, не читается или изменение широко (в том числе когда вне
критериев и привязок что-то поменялось, а diff в задание не помещается: по названиям разделов правку не понять); причина
названа, diff смотри сам по команде. База — коммит, на котором стояло событие прежнего вердикта, а не новейший с теми же
байтами спеки: спека могла уйти с них и вернуться, а привязанный контракт — измениться за это время. Базы нет, либо статусы
ADR и снимки контрактов, на которые опираются привязки change, относительно неё не свернулись — полное ревью даже при том же
SHA спеки. Пустой diff отличается от неработающего git; длинные ответы в ADR и чужие операции в общем каталоге сами по
себе режим не меняют. В выжимке только факты журнала и Git: выводов автора в ней нет, прежний вердикт ничего не
предопределяет, ревьюер остаётся независимым. Выжимка не длиннее EXTRACT_CHARS символов: не поместившееся заменяется
командой на полный набор.

Код выхода: 0 — pass без открытых вопросов, 3 — нужно решение человека, 1 — лимит раундов или нет вердикта,
2 — неверный вход.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shlex
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import FM, Change, jsonable  # noqa: E402

STAGES = {
    "sa-review": {"reviewer": "sa-reviewer", "skill": "sa-review", "question": "sa-question"},
    "qa-review": {"reviewer": "qa-reviewer", "skill": "qa-spec-review", "question": "qa-question"},
}
# Вид вопроса, на который SA отвечает на стадии: петли ревьюер — SA на arch-review нет, но задание SA там выдаёт диспетчер.
SA_QUESTION = {**{stage: s["question"] for stage, s in STAGES.items()}, "arch-review": "arch-finding"}
HUMAN_KINDS = {"external-confirmation"}
EXTRACT_CHARS = 12000  # выжимка повторного ревью целиком, вместе с diff; длиннее не бывает ни при каком наборе строк
HISTORY_DEPTH = 300    # коммитов истории spec.yaml, среди которых отыскивается прежний снимок
LIST_LIMIT = 12        # элементов в перечне выжимки, дальше «… ещё N» и команда на полный набор
ITEM_CHARS = 160       # значение в одной записи перечня: длиннее обрезается с «…», целиком — в файле или в diff
TITLE_CHARS = 60       # заголовок ADR в перечне замечаний
READ_BATCH = 32        # объектов Git за один запуск git: история спеки и ADR читаются пачками, а не по файлу
# Пределы узкого повтора — по смыслу изменения, а не по числу строк diff (переносы YAML и контекст дают десятки строк
# на одну правку AC): больше — изменение широкое, полное ревью.
AC_LIMIT = 5           # изменённых критериев (добавлен, удалён, стал другим) во всех story
STORY_LIMIT = 3        # story с любым изменением, включая новые
BINDING_LIMIT = 4      # изменившихся привязок интеграций
SECTION_LIMIT = 3      # разделов спеки вне story, интеграций и фаз
ROUTE_KEYS = ("route", "services")  # смена маршрута или состава сервисов — не предметная правка


def questions(ch: Change, stage: str) -> tuple[list[dict], list[dict]]:
    """Открытые вопросы стадии: на какие отвечает агент и какие ждут человека."""
    kind = STAGES[stage]["question"]
    open_ = [d for d in ch.decisions() if d.get("status") == "open" and (d.get("kind") in (kind, *HUMAN_KINDS))]
    human = [d for d in open_ if d.get("decider") or d.get("kind") in HUMAN_KINDS]
    agent = [d for d in open_ if d not in human]
    return agent, human


def proposed(ch: Change, stage: str) -> list[dict]:
    kind = STAGES[stage]["question"]
    return [d for d in ch.decisions() if d.get("status") == "proposed" and d.get("kind") == kind]


# --- выжимка повторного ревью ---------------------------------------------------------------------------------------

def previous_verdict(ch: Change, stage: str, reviewer: str) -> dict | None:
    """Последний вердикт `reviewer` за стадию после входа в неё — база повторного ревью; None — первый цикл.

    Запись без снимка спеки (старый журнал) базой не служит: сравнить не с чем.
    """
    for e in reversed(ch.events_since(ch.last_transition_index(stage))):
        if (e.get("kind") == "verdict" and not e.get("gate_id") and (e.get("actor") or {}).get("role") == reviewer
                and (e.get("stage") or {}).get("to") == stage and (e.get("hashes") or {}).get("spec_sha256")):
            return e
    return None


def git(repo: Path, *args: str) -> bytes | None:
    """Вывод git в репозитории; None — не репозиторий, нет объекта или ошибка: без выдумывания.

    Пустой вывод (изменений нет) — это b"", а не None: «не менялись» и «git не ответил» различаются.
    """
    try:
        r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, timeout=120)
    except (OSError, subprocess.TimeoutExpired):
        return None
    return r.stdout if r.returncode == 0 else None


def blobs(root: Path, refs: list[str]) -> list[bytes | None]:
    """Содержимое объектов Git `<коммит>:<путь>` одним запуском (cat-file --batch); None — объекта нет или git не ответил.

    Каждый запуск git дороже чтения: история спеки и ADR прежнего снимка читаются пачками, а не по процессу на файл.
    """
    if not refs:
        return []
    try:
        r = subprocess.run(["git", "-C", str(root), "cat-file", "--batch"], input="".join(f"{x}\n" for x in refs).encode("utf-8"),
                           capture_output=True, timeout=120)
    except (OSError, subprocess.TimeoutExpired):
        return [None] * len(refs)
    if r.returncode != 0:
        return [None] * len(refs)
    out, pos, got = r.stdout, 0, []
    for _ in refs:
        end = out.find(b"\n", pos)
        head = out[pos:end].split() if end >= 0 else []
        pos = end + 1
        size = int(head[2]) if len(head) == 3 and head[2].isdigit() else 0
        got.append(out[pos:pos + size] if len(head) == 3 and head[1] == b"blob" else None)
        pos += size + 1 if len(head) == 3 else 0
    return got


def verdict_commit(top: Path, events: str, event: str) -> str | None:
    """Самый ранний коммит, в журнале `events` которого уже есть событие `event`: журнал append-only, событие появляется один раз.

    Ищется по содержимому файла в истории, не по времени коммитов. None — события в истории нет (журнал не закоммичен)
    или git не ответил.
    """
    log = git(top, "log", f"-n", str(HISTORY_DEPTH), "--format=%H", "-S", event, "--", events)
    found = log.decode("ascii", errors="replace").split() if log else []
    return found[-1] if found else None


def snapshot_base(ch: Change, sha: str, event: str | None = None) -> tuple[dict | None, str]:
    """Где в Git лежит прежний снимок спеки: коммит истории spec.yaml с таким содержимым и пути от корня репозитория.

    База — коммит, на котором стояло событие прежнего вердикта `event`, а не новейший с теми же байтами: спека могла уйти
    с них и вернуться, а привязанный контракт — измениться за это время, и от новейшего коммита каталог казался бы
    неизменным. Берётся новейший коммит с содержимым `sha` в истории до первого коммита с событием в журнале (по
    вложенности истории, не по времени коммитов). Событие в Git не найдено: единственный коммит с таким содержимым — база,
    несколько — какая из них была у вердикта, не установить. Коммит с таким содержимым появился позже события —
    подтверждённой базы на момент вердикта нет.

    Возвращает базу и причину, по которой её нет (пустую, когда база найдена): каталог знаний вне Git, снимок не был
    закоммичен или история переписана, git не ответил. Коммиты после базы, спеку не трогавшие, базой не становятся:
    правки ADR и каталога в них попадают в выжимку как изменения после снимка — лишнего не скроется. История читается
    от HEAD пачками с новейшего коммита: типично снимок — один из последних коммитов spec.yaml, и вся история не проходится.
    """
    root = git(ch.knowledge, "rev-parse", "--show-toplevel")
    if not root:
        return None, "каталог знаний вне Git или git не ответил"
    top = Path(os.path.realpath(root.decode("utf-8", errors="replace").strip()))
    try:
        folder = Path(os.path.realpath(ch.dir)).relative_to(top)
    except ValueError:
        return None, "каталог знаний не внутри этого Git-репозитория"
    rel = (folder / "spec.yaml").as_posix()
    log = git(top, "log", f"-n", str(HISTORY_DEPTH), "--format=%H", "--", rel)
    if log is None:
        return None, f"история {rel} не прочитана: git не ответил"
    commits = log.decode("ascii", errors="replace").split()
    mark = verdict_commit(top, (folder / "events.jsonl").as_posix(), event) if event else None
    found = []  # новейшие вперёд; с событием вердикта здесь остаются только коммиты новее события

    def base(commit: str) -> tuple[dict | None, str]:
        return {"root": top, "commit": commit, "spec": rel, "decisions": (folder / "decisions").as_posix()}, ""

    for i in range(0, len(commits), READ_BATCH):
        part = commits[i:i + READ_BATCH]
        for commit, data in zip(part, blobs(top, [f"{c}:{rel}" for c in part])):
            if data is None or hashlib.sha256(data).hexdigest() != sha:
                continue
            if mark is not None and git(top, "merge-base", "--is-ancestor", commit, mark) is not None:
                return base(commit)  # предшественник события вердикта; старшие коммиты с теми же байтами уже не нужны
            found.append(commit)
    if not found:
        return None, (f"среди последних {len(commits)} коммитов {rel} нет коммита с таким содержимым: "
                      "снимок не был закоммичен или история переписана")
    if mark is not None:
        return None, f"коммит с содержимым снимка появился позже события вердикта {event}: подтверждённой базы на момент вердикта в Git нет"
    if len(found) > 1:
        return None, (f"спека возвращалась к прежним байтам (коммитов с таким содержимым {len(found)}), а событие вердикта {event} "
                      "в Git не найдено: какой из коммитов был у вердикта, не установить")
    return base(found[0])


def _more(items, limit: int = LIST_LIMIT) -> str:
    return f"; … ещё {len(items) - limit}" if len(items) > limit else ""


def _lines(n: int) -> str:
    """«1 строка», «2 строки», «5 строк»."""
    form = 0 if n % 10 == 1 and n % 100 != 11 else 1 if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14 else 2
    return f"{n} {('строка', 'строки', 'строк')[form]}"


def _one(value) -> str:
    """Значение в одну строку: текст без переносов, список и словарь — компактно."""
    if isinstance(value, str):
        return " ".join(value.split())
    try:
        return json.dumps(value, ensure_ascii=False, sort_keys=True)
    except (TypeError, ValueError):
        return str(value)


def _clip(text: str, limit: int = ITEM_CHARS) -> str:
    """До предела длины: длиннее обрезается с «…», целиком значение остаётся в файле или в diff."""
    return text if len(text) <= limit else text[:limit - 1].rstrip() + "…"


def _was_now(old, new) -> str:
    return f"«{_clip(_one(old), ITEM_CHARS // 2)}» → «{_clip(_one(new), ITEM_CHARS // 2)}»"


def _field_changes(old: dict, new: dict) -> str:
    """Поля, ставшие другими: «было → стало»; появившееся поле — значением, убранное — помечено."""
    out = []
    for k in list(new) + [k for k in old if k not in new]:
        if old.get(k) == new.get(k):
            continue
        out.append(f"{k} {_was_now(old[k], new[k])}" if k in old and k in new
                   else f"{k}: {_clip(_one(new.get(k, old.get(k))))}" + ("" if k in new else " убрано"))
    return "; ".join(out)


def _stories(spec: dict) -> dict[str, dict]:
    """Story по id; элемент без id (не по схеме) назван по позиции, чтобы не исчезнуть из сравнения."""
    out = {}
    for n, s in enumerate(spec.get("stories") or []):
        out[s["id"] if isinstance(s, dict) and isinstance(s.get("id"), str) else f"?{n}"] = s if isinstance(s, dict) else {"value": s}
    return out


def _criteria(story: dict) -> dict[str, dict]:
    """Критерии story по тегу; при повторе тега остаётся последний, критерий без тега учтён только количеством."""
    return {ac["tag"]: ac for ac in story.get("acceptance") or [] if isinstance(ac, dict) and isinstance(ac.get("tag"), str)}


def _deps(story: dict) -> list[str]:
    return [d for d in story.get("depends_on") or [] if isinstance(d, str)] if isinstance(story.get("depends_on"), list) else []


def _condition(ac: dict) -> str:
    return "; ".join(f"{k}: {_clip(_one(ac[k]))}" for k in ("given", "when", "then") if k in ac)


def _untagged(story: dict) -> int:
    """Критерии, которых нет в сравнении по тегам: без тега или с повтором тега."""
    return len(story.get("acceptance") or []) - len(_criteria(story)) if isinstance(story.get("acceptance"), list) else 0


def _criteria_change(old: dict, new: dict) -> list[str]:
    """Критерии одной story по тегам: добавлен, удалён или стал другим — с «было → стало» по каждому полю."""
    out = []
    for tag in [t for t in new if t not in old or old[t] != new[t]] + [t for t in old if t not in new]:
        if tag not in old:
            out.append(f"{tag} добавлен ({_condition(new[tag])})")
        elif tag not in new:
            out.append(f"{tag} удалён (было: {_condition(old[tag])})")
        else:
            out.append(f"{tag} изменён: {_field_changes(old[tag], new[tag])}")
    return out


def _pair_keys(item: dict) -> list[tuple]:
    """Степени родства интеграции без id: та же операция api, тот же контракт между теми же сервисами, та же пара сервисов."""
    return [(item.get("api"),), (item.get("from"), item.get("to"), item.get("contract")), (item.get("from"), item.get("to"))]


def _integration_changes(old: list, new: list) -> list[str]:
    """Привязки интеграций между снимками: добавлена, удалена, изменена — с прежним и новым значением каждого ключа.

    У интеграции нет id: парой считаются совпадающие ровно по одному с каждой стороны — по операции `api`, без неё по
    from, to и contract, затем просто по паре сервисов; несколько одинаковых не спариваются и названы каждая.
    """
    rest, fresh = list(old), []
    for item in new:  # равные уходят парами, даже при повторах
        if item in rest:
            rest.remove(item)
        else:
            fresh.append(item)
    out = []
    for level in range(3):
        for item in list(fresh):
            if not isinstance(item, dict) or (level == 0 and not item.get("api")):
                continue
            same = [x for x in fresh if isinstance(x, dict) and _pair_keys(x)[level] == _pair_keys(item)[level]]
            twins = [x for x in rest if isinstance(x, dict) and _pair_keys(x)[level] == _pair_keys(item)[level]]
            if len(same) != 1 or len(twins) != 1:
                continue
            out.append(f"изменена {item.get('from')}→{item.get('to')}: {_field_changes(twins[0], item)}")
            fresh.remove(item)
            rest.remove(twins[0])
    for verb, items in (("добавлена", fresh), ("удалена", rest)):
        out += [f"{verb} {i.get('from')}→{i.get('to')}: " + "; ".join(f"{k}: {_clip(_one(v))}" for k, v in i.items() if k not in ("from", "to"))
                if isinstance(i, dict) else f"{verb} {_clip(_one(i))}" for i in items]
    return out


def spec_changes(before: dict, after: dict, asked: list[str]) -> dict:
    """Что изменилось в спеке между снимками: по ключам, по тегам критериев и по привязкам интеграций.

    index     — перечень по ключам: разделы, story (в том числе вне acceptance), интеграции, фазы;
    structure — из перечня то, что меняет состав story или фазы: таким изменение не бывает узким;
    route     — разделы маршрута (route, services), которые изменились;
    sections  — иные разделы спеки вне story, интеграций и фаз, которые изменились;
    changed   — сколько критериев добавлено, удалено или стало другим во всех story;
    criteria  — по story с изменившимися критериями: тег добавлен, удалён или стал другим, с «было → стало»;
    bindings  — привязки интеграций (api, contract и остальные ключи): добавлена, удалена, «было → стало»;
    touched   — story с любым изменением, включая новые;
    unstructured — что менялось вне критериев, привязок и depends_on: там текст, который показывает только diff;
    adjacent  — смежные критерии затронутых story, которые не менялись: их сверяют с изменением;
    neighbors — зависимые story по depends_on (сами не менялись) и в какую сторону.
    Затронутые story — с любым изменением, новые и названные в вопросах стадии (`asked`).
    """
    old, new = _stories(before), _stories(after)
    index, structure = [], []
    keys = sorted(k for k in set(before) | set(after) if k not in ("stories", "integrations", "phases") and before.get(k) != after.get(k))
    route, sections = [k for k in keys if k in ROUTE_KEYS], [k for k in keys if k not in ROUTE_KEYS]
    if keys:
        index.append("разделы спеки: " + ", ".join(keys[:LIST_LIMIT]) + _more(keys))
    parts = {sid: sorted(k for k in set(old[sid]) | set(new[sid]) if old[sid].get(k) != new[sid].get(k))
             for sid in new if sid in old and old[sid] != new[sid]}

    def part(sid: str, k: str) -> str:
        return f"depends_on {_was_now(old[sid][k], new[sid][k])}" if k == "depends_on" and k in old[sid] and k in new[sid] else k

    if parts:
        index.append("story изменились: " + ", ".join(f"{sid} ({', '.join(part(sid, k) for k in parts[sid])})" for sid in list(parts)[:LIST_LIMIT])
                     + _more(list(parts)))
    for label, gone in (("добавлены", False), ("удалены", True)):
        ids = [sid for sid in (old if gone else new) if sid not in (new if gone else old)]
        if ids:
            index.append(f"story {label}: {', '.join(map(str, ids[:LIST_LIMIT]))}{_more(ids)}")
            structure.append(index[-1])
    old_it, new_it = before.get("integrations") or [], after.get("integrations") or []
    bindings = _integration_changes(old_it, new_it) if old_it != new_it else []
    if old_it != new_it:
        label = lambda i: f"{i.get('from')}→{i.get('to')}" if isinstance(i, dict) else str(i)  # noqa: E731
        changed = [f"{label(i)} (новая или изменена)" for i in new_it if i not in old_it] + [f"{label(i)} (убрана или изменена)" for i in old_it if i not in new_it]
        index.append("интеграции изменились: " + ", ".join(changed[:LIST_LIMIT]) + _more(changed))
    if before.get("phases") != after.get("phases"):
        index.append("фазы поставки изменились")
        structure.append("фазы поставки изменились")
    criteria, changed = {}, 0
    for sid in new:
        if sid in old:
            items = _criteria_change(_criteria(old[sid]), _criteria(new[sid]))
            changed += len(items)
            if _untagged(old[sid]) != _untagged(new[sid]):
                items.append(f"критериев без тега или с повтором тега: было {_untagged(old[sid])}, стало {_untagged(new[sid])}")
            if items:
                criteria[sid] = items
    touched = [sid for sid in new if sid in parts or sid not in old]
    focus = touched + [s for s in asked if s in new and s not in touched]
    old_tags = {sid: _criteria(old[sid]) for sid in focus if sid in old}
    adjacent = []
    for sid in focus:
        now_tags = _criteria(new[sid])
        same = [t for t in now_tags if t in old_tags.get(sid, {}) and old_tags[sid][t] == now_tags[t]]
        if same:
            adjacent.append(f"{sid}: {', '.join(same[:LIST_LIMIT])}{_more(same)}")
    neighbors: dict[str, set[str]] = {}
    for sid in focus:
        for dep in _deps(new[sid]):
            if dep not in focus:
                neighbors.setdefault(dep, set()).add(f"раньше изменённой {sid}")
        for other in new:
            if other not in focus and sid in _deps(new[other]):
                neighbors.setdefault(other, set()).add(f"позже изменённой {sid}")
    unstructured = [f"раздел {k}" for k in sections] + [f"story {sid}: {k}" for sid in parts for k in parts[sid] if k not in ("acceptance", "depends_on")]
    return {"index": index or ["спека структурно не изменилась"], "structure": structure, "route": route, "sections": sections,
            "changed": changed, "criteria": criteria, "bindings": bindings, "touched": touched, "unstructured": unstructured,
            "adjacent": adjacent, "neighbors": neighbors}


def frontmatter(data: bytes | None) -> dict:
    m = FM.match(data.decode("utf-8", errors="replace")) if data else None
    try:
        return jsonable(yaml.safe_load(m.group(1)) or {}) if m else {}
    except yaml.YAMLError:
        return {}


def adr_changes(ch: Change, base: dict, decisions: list[dict]) -> list[str]:
    """Статусы ADR на коммите прежнего снимка и сейчас: «id было → стало», новый файл — «нет → статус».

    Файлы прежнего снимка читаются одним запуском git; файл без id или с неразборчивым frontmatter назван отдельно,
    чтобы не исчезнуть из сравнения. git не ответил — сказано об этом, а не «статусы не менялись».
    """
    tree = git(base["root"], "ls-tree", "-r", "--name-only", base["commit"], "--", base["decisions"])
    if tree is None:
        return ["статусы на прежнем снимке не прочитаны: git не ответил"]
    names = tree.decode("utf-8", errors="replace").splitlines()
    old, unread = {}, []
    for name, data in zip(names, blobs(base["root"], [f"{base['commit']}:{n}" for n in names])):
        fm = frontmatter(data)
        if fm.get("id"):
            old[str(fm["id"])] = fm.get("status")
        else:
            unread.append(name.rsplit("/", 1)[-1])
    now = {str(d["id"]): d.get("status") for d in decisions if d.get("id")}
    out = [f"{aid} {old.get(aid) or 'нет'} → {now[aid]}" for aid in sorted(now) if old.get(aid) != now[aid]]
    out += [f"{aid} {was} → файл удалён" for aid, was in sorted(old.items()) if aid not in now]
    return out + ([f"на прежнем снимке не прочитаны или не разобраны: {', '.join(unread)}"] if unread else [])


def _from_knowledge(path: Path, knowledge: str, ch: Change) -> str:
    """Путь к `path` от каталога знаний, который увидит сессия (`knowledge`), — как один аргумент команды.

    `knowledge` задаётся как угодно: с концевым «/», относительно корня копии. Когда этот каталог вмещает `path`, путь
    считается от него, иначе — от каталога знаний change (сессия видит ту же раскладку в другом месте). Экранирование —
    на вызывающем: путь с пробелами остаётся одним аргументом.
    """
    try:
        return Path(os.path.realpath(path)).relative_to(Path(os.path.realpath(knowledge))).as_posix()
    except ValueError:
        return Path(os.path.relpath(path, ch.knowledge)).as_posix()


def _catalog_dir(ch: Change, root: Path) -> Path | None:
    """Каталог снимков контрактов (catalog/contracts рядом с knowledge) внутри корня репозитория; None — его там нет."""
    path = (ch.knowledge.parent / "catalog").resolve() / "contracts"
    try:
        path.relative_to(root)
    except ValueError:
        return None
    return path


def _label(item: dict) -> str:
    return f"{item.get('from')}→{item.get('to')}" + (f" (api: {_clip(_one(item['api']))})" if item.get("api") else "")


def _relying(integrations: list, catalog: list[str], depth: int) -> list[tuple[dict, list[str]]]:
    """Для каждой интеграции change — изменившиеся снимки каталога, на которые она опирается.

    Снимок опирается на интеграцию, когда его сервис — отправитель или получатель (ступень каталога после contracts), либо
    путь снимка или путь без расширения назван в api/contract: по этим файлам даётся содержательный diff тела контракта.
    """
    out = []
    for item in integrations:
        if not isinstance(item, dict):
            continue
        text = " ".join(str(item.get(k, "")) for k in ("api", "contract"))
        own = [p for p in catalog if p in text or p.rsplit(".", 1)[0] in text
               or len(p.split("/")) > depth and p.split("/")[depth] in (str(item.get("from")), str(item.get("to")))]
        if own:
            out.append((item, own))
    return out


def catalog_relying(ch: Change, base: dict, catalog: list[str] | None, integrations: list) -> list[tuple[dict, list[str]]]:
    """Интеграции change со снимками каталога, на которые они опираются; когда каталог не проверен — любые его снимки каталогизованных сервисов."""
    contracts = _catalog_dir(ch, base["root"])
    if contracts is None:
        return []
    if catalog is not None:
        return _relying(integrations, catalog, len(contracts.relative_to(base["root"]).parts))  # сервис — ступень после contracts
    folder = f"{contracts.parent.name}/{contracts.name}"
    try:  # какие сервисы каталогизованы, видно по рабочему дереву; git молчит только про историю
        return _relying(integrations, [folder] + [f"{folder}/{p.name}" for p in contracts.iterdir() if p.is_dir()], len(folder.split("/")))
    except OSError:
        return _relying(integrations, [folder], len(folder.split("/")))


def catalog_cmd(ch: Change, base: dict, knowledge: str, here: str) -> str | None:
    """Исполняемая команда: какие снимки каталога изменились с прежнего снимка; None — каталога внутри репозитория нет."""
    contracts = _catalog_dir(ch, base["root"])
    if contracts is None:
        return None
    return f"git -C {here} diff --name-only {base['commit']} -- {shlex.quote(_from_knowledge(contracts, knowledge, ch))}"


def catalog_changes(ch: Change, base: dict) -> list[str] | None:
    """Файлы снимков контрактов каталога, изменившиеся с прежнего снимка; None — git не ответил, это не «не менялись»."""
    contracts = _catalog_dir(ch, base["root"])
    if contracts is None:
        return []
    data = git(base["root"], "diff", "--name-only", base["commit"], "--", contracts.relative_to(base["root"]).as_posix())
    return None if data is None else data.decode("utf-8", errors="replace").splitlines()


def contract_diff(ch: Change, base: dict, pairs: list[tuple[dict, list[str]]], knowledge: str, here: str) -> tuple[str, list[str], bytes | None]:
    """Содержательный diff изменившихся снимков, на которые опираются привязки change: строка выжимки с командой, файлы от корня, тело.

    Перечня имён недостаточно: рецензент должен сверить изменившееся тело контракта (например, код ответа операции) с
    критериями области повторных проверок. Тело — None, когда git не ответил; команда уже названа.
    """
    files = sorted({f for _, own in pairs for f in own})
    if not files:
        return "", [], None
    spots = " ".join(shlex.quote(_from_knowledge(base["root"] / f, knowledge, ch)) for f in files)
    cmd = f"git -C {here} diff --no-color --no-ext-diff {base['commit']} -- {spots}"
    line = ("  - сверь тело изменившихся контрактов своих привязок с критериями области повторных проверок — "
            + "; ".join(f"{_label(i)}: {', '.join(own)}" for i, own in pairs[:LIST_LIMIT]) + f"; содержательный diff: `{cmd}`")
    return line, files, git(base["root"], "diff", "--no-color", "--no-ext-diff", base["commit"], "--", *files)


def catalog_line(ch: Change, base: dict, catalog: list[str] | None, pairs: list[tuple[dict, list[str]]], knowledge: str, here: str) -> str:
    """Снимки каталога контрактов с прежнего снимка: какие изменились и какие интеграции change на них опираются.

    Само по себе изменение каталога режим ревью не выбирает: в общий каталог могла добавить свои операции чужая story.
    """
    cmd = catalog_cmd(ch, base, knowledge, here)
    if cmd is None:
        return "  - снимки каталога контрактов: каталога внутри репозитория знаний нет"
    if catalog is None:
        return f"  - снимки каталога контрактов не проверены: git не ответил, смотри сам: `{cmd}`."
    if not catalog:
        return "  - снимки каталога контрактов не менялись."
    names = [_label(i) for i, _ in pairs]
    return (f"  - снимки каталога контрактов изменились ({len(catalog)}): " + ", ".join(catalog[:LIST_LIMIT]) + _more(catalog)
            + ("; опираются интеграции change: " + "; ".join(names[:LIST_LIMIT]) + _more(names) if names
               else "; интеграции этого change их не называют")
            + f"; полный перечень: `{cmd}`.")


def _closing(*commands: str) -> str:
    """Строка, заменяющая не поместившееся: где лежит полный набор."""
    return "Предел выжимки достигнут, остальное сокращено. Полный набор: " + "; ".join(f"`{c}`" for c in commands) + "."


def _fits(lines: list[str], closing: str) -> bool:
    return len("\n".join(lines)) + len(closing) + 2 <= EXTRACT_CHARS


def _bounded(lines: list[str], closing: str) -> str:
    """Строки выжимки под общим пределом: не поместившаяся строка и всё после неё заменяются ссылкой на полный набор."""
    kept, size = [], 0
    for line in lines:
        if size + len(line) + len(closing) + 2 > EXTRACT_CHARS:
            return _cap("\n".join(kept + [closing]) + "\n")
        kept.append(line)
        size += len(line) + 1
    return _cap("\n".join(kept) + "\n")


def _cap(text: str) -> str:
    return text if len(text) <= EXTRACT_CHARS else text[:EXTRACT_CHARS - 2] + "…\n"


def _yaml(data: bytes | None):
    """Снимок из Git как данные YAML; None — не прочитан или не разобран."""
    try:
        return jsonable(yaml.safe_load(data)) if data is not None else None
    except yaml.YAMLError:
        return None


def extract(ch: Change, stage: str, reviewer: str, question: str, knowledge: str) -> str:
    """Выжимка повторного ревью: прежний вердикт из журнала, оба снимка, изменение между ними и открытые замечания.

    Первый цикл — вердикта ревьюера после входа в стадию нет — даёт пустую строку: задание то же, что раньше. База
    берётся из журнала (роль, стадия, снимок вердикта, событие) и отыскивается в истории Git на момент вердикта.
    Узкий повтор — изменение требований предметно невелико; полное ревью — база не найдена, не читается, статусы ADR
    или снимки контрактов своих привязок относительно неё не свернулись либо изменение широко, и причина названа.
    Команды в задании даны от каталога знаний `knowledge` ровно в переданном виде (в том числе с концевым «/»), каким его
    увидит сессия; путь файла после него собирается без двойного «/», аргументы экранированы. В выжимке
    только факты журнала и Git: выводов автора в ней нет, прежний вердикт ничего не предопределяет.
    """
    verdict = previous_verdict(ch, stage, reviewer)
    if not verdict:
        return ""
    was, now = verdict["hashes"]["spec_sha256"], ch.spec_sha256()
    # Каталог знаний — ровно в том виде, в каком его передали (`knowledge/` остаётся с концевым «/»): это путь, каким его
    # увидит сессия, и он становится одним аргументом git -C. Путь файла после него собирается отдельно, без двойного «/»;
    # каждый аргумент команды экранирован сам по себе — путь с пробелами остаётся одним аргументом.
    given = (knowledge if isinstance(knowledge, str) else str(knowledge)) or "."
    here = shlex.quote(given)
    spot = shlex.quote(_from_knowledge(ch.dir, knowledge, ch))  # требования change — относительно каталога знаний
    open_cmd = f"grep -lE '^status: (open|proposed)' {here}{'' if given.endswith('/') else '/'}{spot}/decisions/*.md"
    log_cmd = f"git -C {here} log --oneline -n 20 -- {spot}/spec.yaml"
    head = [
        "\nВыжимка повторного ревью — данные из журнала и Git, а не выводы автора и не готовый вердикт: проверяй всё заново, "
        "прежний вердикт не обязывает ни повторить его, ни сменить.",
        f"Прежний вердикт {reviewer} за {stage}: {verdict.get('outcome')} (событие {verdict.get('event_id')}, "
        f"{verdict.get('occurred_at') or 'время не записано'}), снимок спеки {was}. Текущий снимок {now}"
        + (" — спека с тех пор не менялась." if was == now else "."),
    ]
    decisions = ch.decisions()
    found = [d for d in decisions if d.get("status") in ("open", "proposed") and d.get("kind") == question]
    name = lambda d: f"{d.get('id')} [{d.get('status')}]" + (f" «{_clip(_one(d['title']), TITLE_CHARS)}»" if d.get("title") else "") + (  # noqa: E731
        f" — решает {d['decider']}" if d.get("decider") else "")
    questions = f"Открытые замечания ({question}): " + (
        "; ".join(name(d) for d in found[:LIST_LIMIT * 2]) + _more(found, LIST_LIMIT * 2)
        + (f"; полный набор: `{open_cmd}`" if len(found) > LIST_LIMIT * 2 else "") if found else "нет")
    try:
        after = ch.spec()
    except yaml.YAMLError:
        after = None
    if not isinstance(after, dict):
        return _bounded(head + [f"Текущий снимок не разбирается как YAML: сравнить не с чем — проведи полное ревью, как в первом "
                                f"раунде ({spot}/spec.yaml).", questions], _closing(open_cmd))
    base, why = snapshot_base(ch, was, verdict.get("event_id"))
    if not base:
        # Базы нет — прежних точек ADR и снимков контрактов не видно; совпадение SHA спеки этого не восстанавливает.
        return _bounded(head + [f"Снимок {was} в истории Git не найден: сравнить не с чем — проведи полное ревью, как в первом раунде ({why})"
                                + ("; спека с тех пор не менялась, но статусы ADR и снимки каталога контрактов относительно прежнего снимка не свернуть"
                                   if was == now else "") + f"; историю правок смотри сам: `{log_cmd}`.", questions], _closing(log_cmd, open_cmd))
    root, commit = base["root"], base["commit"]
    spec_cmd = f"git -C {here} diff --no-color --no-ext-diff {commit} -- {spot}/spec.yaml"
    adr_cmd = f"git -C {here} diff --no-color --no-ext-diff {commit} -- {spot}/decisions/"
    closing = _closing(f"git -C {here} diff --no-color --no-ext-diff {commit} -- {spot}/spec.yaml {spot}/decisions/", open_cmd)
    where = f"Прежний снимок найден в Git — коммит {commit}."
    before = _yaml(blobs(root, [f"{commit}:{base['spec']}"])[0])
    raw = git(root, "diff", "--no-color", "--no-ext-diff", commit, "--", base["spec"])
    if not isinstance(before, dict) or raw is None:
        why = "прошлый снимок не читается из Git или не разобран как YAML" if not isinstance(before, dict) else "git diff требований не выполнен"
        return _bounded(head + [where, f"Сравнить снимки не получилось ({why}): проведи полное ревью, как в первом раунде; что менялось, "
                                f"смотри сам: `{spec_cmd}`.", questions], closing)
    text = raw.decode("utf-8", errors="replace")
    count = len(text.splitlines())
    integrations = after.get("integrations") or []
    catalog = catalog_changes(ch, base)
    pairs = catalog_relying(ch, base, catalog, integrations)
    contract, _, contract_raw = contract_diff(ch, base, pairs, knowledge, here)
    # Story изменённых контрактов своих привязок — вместе с историями вопросов: их критерии сверяют с телом контракта.
    asked = [s for d in found for s in d.get("stories") or [] if isinstance(s, str)]
    asked += [s for i, _ in pairs for s in i.get("stories") or [] if isinstance(s, str)]
    changes = spec_changes(before, after, asked)
    details = ["Что изменилось с прежнего снимка:"] + [f"  - критерии {sid}: " + "; ".join(items[:LIST_LIMIT]) + _more(items)
                                                      for sid, items in changes["criteria"].items()]
    details += [f"  - {x}" for x in changes["index"]]
    if changes["bindings"]:
        details.append("  - привязки интеграций: " + "; ".join(changes["bindings"][:LIST_LIMIT]) + _more(changes["bindings"]))
    adrs = adr_changes(ch, base, decisions)
    details.append("  - ADR: " + ("; ".join(adrs[:LIST_LIMIT]) + _more(adrs) if adrs else "статусы не менялись") + f"; тела и ответы: `{adr_cmd}`")
    details.append(catalog_line(ch, base, catalog, pairs, knowledge, here))
    if contract:
        details.append(contract)
    area = []
    if changes["adjacent"]:
        area.append("Область повторных проверок — смежные критерии (сами не менялись): " + "; ".join(changes["adjacent"][:LIST_LIMIT])
                    + _more(changes["adjacent"]))
    if changes["neighbors"]:
        area.append("Область повторных проверок — зависимые story по depends_on (сами не менялись): " + "; ".join(
            f"{sid} ({', '.join(sorted(reasons))})" for sid, reasons in list(sorted(changes["neighbors"].items()))[:LIST_LIMIT])
            + _more(list(changes["neighbors"])))
    block = None if was == now else f"Diff требований с прежнего снимка (команда: `{spec_cmd}`):\n```diff\n{text.rstrip(chr(10))}\n```"

    # Что относительно прежнего снимка сверить не удалось: git молчит про статусы ADR или про снимки контрактов, на которые
    # опираются привязки change. Прежних точек не видно — узким повтор не остаётся, даже когда спека не менялась.
    unsolved = [a for a in adrs if a.startswith("статусы на прежнем снимке не прочитаны")]
    if catalog is None and pairs:
        unsolved.append("снимки каталога контрактов не проверены: git не ответил, а привязки change опираются на каталог")
    if unsolved:
        cat_cmd = catalog_cmd(ch, base, knowledge, here)
        return _bounded(head + [where, f"Прежние точки ADR и снимков контрактов относительно прежнего снимка не свернуты ({'; '.join(unsolved)}): "
                                f"проведи полное ревью, как в первом раунде. Проверь сам: `{adr_cmd}`" + (f"; `{cat_cmd}`." if cat_cmd else "."),
                                questions, *details, *area], closing)

    def fits(mode: str) -> bool:
        """Помещается ли строка режима вместе с обязательными строками и полной картинкой diff требований."""
        return _fits(head + [where, mode, questions, *details, *area] + [block] * (block is not None), closing)

    # Изменилось тело контракта, на который опирается привязка change, — одних ответов на ADR мало: строка режима требует сверить его
    # с критериями области повторных проверок, тело дано diff ниже или по команде. Чужие снимки каталога сюда не попадают.
    if was == now and pairs:
        # Изменившееся тело контракта — единственное содержательное изменение с прежнего снимка: оно проверяется первым,
        # ответы на ADR после него. Перечня имён недостаточно: режим называет содержательный diff и что им сверять.
        mode = ("Узкий повтор: спека с прежнего снимка не менялась, но изменилось тело контракта, на который опираются привязки change, — "
                "прежде выводов предметно сверь его содержательный diff (в задании ниже или по команде): что это фактически меняет "
                "для критериев области повторных проверок и для самой привязки; затем проверь ответы на ADR на том же снимке; "
                "что изменилось вокруг, ниже.")
        repeat = True
    elif was == now:
        mode = "Узкий повтор: спека с прежнего снимка не менялась — проверь ответы на ADR на том же снимке; что изменилось вокруг, ниже."
        repeat = True
    else:
        # Широта считается по смыслу изменения: число строк diff на режим не влияет, перенос длинного скаляра YAML
        # при правке одного слова даёт десятки строк. Число строк решает только, вкладывается картинка или даётся команда.
        wide = list(changes["structure"]) + [f"изменился маршрут поставки: {', '.join(changes['route'])}" if changes["route"] else ""]
        for what, n, limit in (("изменённых критериев", changes["changed"], AC_LIMIT), ("затронутых story", len(changes["touched"]), STORY_LIMIT),
                               ("изменившихся привязок интеграций", len(changes["bindings"]), BINDING_LIMIT),
                               ("иных разделов спеки", len(changes["sections"]), SECTION_LIMIT)):
            if n > limit:
                wide.append(f"{what} {n} — больше {limit}")
        wide = [x for x in wide if x]
        scope = (f"изменено критериев {changes['changed']}" + (f" в {len(changes['criteria'])} story" if changes["criteria"] else "")
                 + f", привязок интеграций {len(changes['bindings'])}, иных разделов {len(changes['sections'])}")
        same = "состав story, маршрут и фазы не менялись" + (
            "; изменилось тело контракта своих привязок — предметно сверь его содержательный diff (в задании ниже или по команде): "
            "что это фактически меняет для критериев области повторных проверок и для самой привязки" if pairs else "")
        shown = f"Узкий повтор: предметное изменение невелико ({scope}); {same}; diff требований ниже целиком — сверяй по нему."
        by_command = (f"Узкий повтор: предметное изменение невелико ({scope}); {same}; diff требований ({_lines(count)}) в задание "
                      f"не помещается — прежде выводов смотри его сам: `{spec_cmd}`.")
        picture = fits(shown)
        if not wide and (picture or not changes["unstructured"]):
            repeat, mode, block = True, shown if picture else by_command, block if picture else None
        else:
            repeat, block = False, None
            if not wide:  # дифф не помещается, а вне критериев и привязок что-то менялось: по названиям эту правку не понять
                wide.append(f"вне критериев и привязок изменились {', '.join(changes['unstructured'][:LIST_LIMIT])}"
                            f"{_more(changes['unstructured'])}, а diff ({_lines(count)}) в задание не помещается — по названиям правку не понять")
            mode = f"Изменение спеки широко ({'; '.join(wide[:LIST_LIMIT])}): проведи полное ревью, как в первом раунде. Diff смотри сам: `{spec_cmd}`."
    lines = head + [where, mode, questions, *details, *area] + [block] * (block is not None)
    if repeat:  # в узком повторе ответы смотрятся рядом с изменением: diff прикладывается, когда помещается целиком
        blocks = []
        if contract_raw:  # тело изменившихся контрактов своих привязок — факт, раньше утверждения автора
            blocks.append("Diff снимков контрактов, на которые опираются привязки change (сверь тело с критериями области повторных проверок):\n"
                          "```diff\n" + contract_raw.decode("utf-8", errors="replace").rstrip("\n") + "\n```")
        raw_adr = git(root, "diff", "--no-color", "--no-ext-diff", commit, "--", base["decisions"])  # None — git не ответил, команда уже названа
        if raw_adr:
            blocks.append("Diff ADR с прежнего снимка (ответ SA — утверждение автора, сверяй его с diff требований):\n```diff\n"
                          + raw_adr.decode("utf-8", errors="replace").rstrip("\n") + "\n```")
        for body in blocks:
            if _fits(lines + [body], closing):
                lines.append(body)
    return _bounded(lines, closing)


def prompt(role: str, stage: str, ch: Change, rnd: int, knowledge: str | None = None) -> str:
    """`knowledge` — путь каталога знаний, который увидит сессия; по умолчанию путь самого change.

    Ревьюеру после первого цикла добавляется выжимка повторного ревью (extract): в первом цикле задание прежнее.
    """
    where = f"Change `{ch.id}`, каталог знаний `{knowledge or ch.knowledge}`, стадия `{stage}`, раунд {rnd}."
    if role == "sa":
        return (f"Ты — SA (скилл `sa`). {where}\n"
                f"Ответь на открытые ADR `kind: {SA_QUESTION[stage]}` без `decider`: факты сверяй в коде сервисов по "
                "registry.services[*].local_path и ссылайся на файл:строку, правь `spec.yaml`, ответ запиши в тело ADR и "
                "поставь `status: proposed`. Самоустранимые ошибки исправь и закрой `accepted` с пометкой «исправлено». "
                "ADR с `decider` и `external-confirmation` не трогай: их решает человек. Статус change не меняй.\n")
    s = STAGES[stage]
    return (f"Ты — независимый ревьюер (скилл `{s['skill']}`), у тебя пустой контекст; автору не верь. {where}\n"
            f"Сначала проверь ADR `kind: {s['question']}` в статусе `proposed` на текущем снимке спеки: подтверждён ответ — "
            "`accepted`, нет — верни `open` с причиной. ADR с `decider` не закрывай и поле не убирай: его решает человек. "
            + extract(ch, stage, s["reviewer"], s["question"], knowledge or str(ch.knowledge))
            + "Затем проведи ревью по скиллу: новые вопросы — ADR `open`. "
            "Новые вопросы заводи, только если неверная реализация пройдёт все AC или AC нельзя проверить; полнота "
            "комбинаций — задача in-test. Вердикт запиши командой из скилла: "
            f"`transition record --kind verdict --actor {s['reviewer']} --stage {stage} --outcome pass|fail`. "
            "Статус change не меняй.\n")


def run_step(runner: str, role: str, stage: str, ch: Change, rnd: int, timeout: int, log: Path | None = None) -> int:
    with tempfile.NamedTemporaryFile("w", suffix=".md", prefix=f"review-{role}-", delete=False, encoding="utf-8") as f:
        f.write(prompt(role, stage, ch, rnd))
        path = f.name
    import role_run
    cmd = [part.format(role=role, prompt=path, knowledge=str(ch.knowledge), id=ch.id, round=rnd, agent=role_run.agent(role))
           for part in shlex.split(runner)]
    try:
        if log is None:
            return subprocess.run(cmd, timeout=timeout).returncode
        log.parent.mkdir(parents=True, exist_ok=True)
        with log.open("wb") as sink:
            return subprocess.run(cmd, timeout=timeout, stdout=sink).returncode
    except subprocess.TimeoutExpired:
        return 124
    finally:
        os.unlink(path)


def record_usage(ch: Change, role: str, log: Path | None, rc: int, label: str, out) -> None:
    """Расход сессии в журнал событий. Вывод не в формате opencode не ошибка петли: событие просто не пишется."""
    if log is None or not log.is_file():
        return
    import role_run
    try:
        role_run.record(ch, role, log, exit_="timeout" if rc == 124 else None, label=label, out=out)
    except role_run.Stop as e:
        out(f"расход сессии {role} не записан: {e}")


def exit_status(rc: int) -> str:
    """Исход сессии роли одним словом: по нему видно, что раунд оборвался, даже если вердикт успел записаться."""
    return "completed" if rc == 0 else "timeout" if rc == 124 else "error"


def new_verdict(ch: Change, stage: str, since: int) -> dict | None:
    role = STAGES[stage]["reviewer"]
    for e in reversed(ch.events()[since:]):
        if e.get("kind") == "verdict" and (e.get("actor") or {}).get("role") == role and (e.get("stage") or {}).get("to") == stage:
            return e
    return None


def record_round(ch: Change, stage: str, rnd: int, sha_before: str, verdict: dict | None, rcs: dict, closed: list[str]) -> dict:
    agent, human = questions(ch, stage)
    refs = {"stage": stage, "round": rnd, "verdict": (verdict or {}).get("event_id"), "outcome": (verdict or {}).get("outcome"),
            "open_agent": len(agent), "open_human": len(human), "proposed": len(proposed(ch, stage)),
            "closed": closed, "spec_before": sha_before[:12]}
    for role, rc in rcs.items():  # плоские ключи: значения refs по схеме — строка, число или список
        refs[f"{role}_exit"] = exit_status(rc)
        refs[f"{role}_rc"] = rc
    return ch.append_event({"event_id": ch.next_event_id("review-round"), "kind": "review-round",
                            "actor": {"role": "system", "agent": True}, "outcome": (verdict or {}).get("outcome") or "unknown",
                            "refs": refs, "hashes": {"spec_sha256": ch.spec_sha256()}, "source": "gates/review_loop"})


def loop(ch: Change, stage: str, runner: str, max_rounds: int, timeout: int, out=print, log_dir: Path | None = None) -> int:
    status = ch.status().get("status")
    if status != stage:
        out(f"STOP: change в {status}, петля запускается на стадии {stage}")
        return 2
    done = sum(1 for e in ch.events() if e.get("kind") == "review-round" and (e.get("refs") or {}).get("stage") == stage)
    for rnd in range(done + 1, done + max_rounds + 1):
        sha_before = ch.spec_sha256()
        before = {d["id"]: d.get("status") for d in ch.decisions()}
        rcs = {}
        reviewer = STAGES[stage]["reviewer"]
        log = (lambda role: log_dir / f"{ch.id}-{stage}-r{rnd}-{role}.jsonl") if log_dir else (lambda role: None)
        if rnd > 1 and questions(ch, stage)[0]:
            rcs["sa"] = run_step(runner, "sa", stage, ch, rnd, timeout, log("sa"))
            record_usage(ch, "sa", log("sa"), rcs["sa"], f"{stage}, раунд {rnd}", out)
        since = len(ch.events())
        rcs["reviewer"] = run_step(runner, reviewer, stage, ch, rnd, timeout, log(reviewer))
        verdict = new_verdict(ch, stage, since)
        closed = sorted(k for k, v in before.items() if v in ("open", "proposed")
                        and {d["id"]: d.get("status") for d in ch.decisions()}.get(k) == "accepted")
        record_usage(ch, reviewer, log(reviewer), rcs["reviewer"], f"{stage}, раунд {rnd}", out)
        record_round(ch, stage, rnd, sha_before, verdict, rcs, closed)
        agent, human = questions(ch, stage)
        out(f"раунд {rnd}: вердикт {(verdict or {}).get('outcome', 'нет')}, открыто агенту {len(agent)}, человеку {len(human)}, "
            f"закрыто {len(closed)}")
        if not verdict:
            out("STOP: ревьюер не записал вердикт — смотрите вывод сессии; петля остановлена")
            return 1
        if verdict.get("outcome") == "pass" and not agent and not human:
            out("pass: открытых вопросов нет, следующий шаг — решение человека о переходе")
            return 0
        if not agent and human:
            out("Нужно решение человека (заметкой в MR, затем decided_by и decision_ref):")
            for d in human:
                out(f"  {d['id']}: {d.get('title', '')}" + (f" — рекомендация: {d['recommendation']}" if d.get("recommendation") else ""))
            return 3
    out(f"STOP: лимит {max_rounds} раундов исчерпан, вопросы остались: решение о продолжении за человеком")
    return 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("knowledge", type=Path)
    ap.add_argument("id")
    ap.add_argument("--stage", required=True, choices=sorted(STAGES))
    ap.add_argument("--runner", default=os.environ.get("SDLC_REVIEW_RUNNER"))
    ap.add_argument("--max-rounds", type=int, default=3)
    ap.add_argument("--timeout", type=int, default=3600)
    ap.add_argument("--log-dir", type=Path, help="куда сохранять вывод сессий; расход токенов записывается событием role-run")
    a = ap.parse_args(argv)
    if not a.runner:
        print("STOP: укажите --runner или SDLC_REVIEW_RUNNER, например: opencode run --agent {agent} --file {prompt} Выполни задачу из приложенного файла")
        return 2
    ch = Change(a.knowledge, a.id)
    if not ch.exists():
        print(f"STOP: нет {ch.spec_path}")
        return 2
    return loop(ch, a.stage, a.runner, a.max_rounds, a.timeout, log_dir=a.log_dir)


if __name__ == "__main__":
    sys.exit(main())
