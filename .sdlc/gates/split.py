#!/usr/bin/env python3
"""Эпик → подчинённые change, по одному на story.

    split.py plan  <knowledge> <id>                        что будет создано и изменено, без записи
    split.py apply <knowledge> <id> --actor ROLE[:id]      создать и обновить подчинённые change, эпик → in-delivery
    split.py check <knowledge> [<id>]                      спеки подчинённых change не правились руками (CI)

Эпик проходит ревью целиком и получает решение TL один раз. После этого каждую story можно отдать отдельному
разработчику: `apply` создаёт на story подчинённый change `requirements/<id>-<story>/` с маршрутом `story`. Его
`spec.yaml` собирается из спеки эпика и руками не правится, как срез. В неё входит только сама story: DoD, AC,
сценарий, изменения данных. Общие разделы эпика остаются контекстом и требованиями не считаются; всё обязательное
для реализации записывается в DoD и AC story. Подчинённый change входит сразу в ready-for-dev и дальше живёт как
обычный: свой статус, срез, ветка, MR, вердикт verifier, трассировка, выпуск.

Правка спеки после разделения: SA правит спеку эпика, эпик проходит rework → ревью → ready-for-dev, затем снова
`apply`. Спеки story пересобираются и сравниваются побайтно. Story, чья спека не изменилась, не затрагивается:
её хэш тот же, вердикты и трассировка действительны. Изменённая story получает новую спеку и возвращается в
ready-for-dev через rework: её прежние вердикты теряют силу по обычному правилу «другая версия спеки».

Story с `depends_on` не выходит в in-release, пока не выпущены story, от которых она зависит.

Коды выхода: 0 — готово или нарушений нет, 1 — STOP, 2 — неверный вход.
"""
from __future__ import annotations

import argparse
import datetime as dt
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change, dump_yaml, load_yaml, sha256_bytes  # noqa: E402

ROUTE = "story"
GATE = "split"
CLOSED = ("cancelled", "archived")
RELEASED = ("released", "archived")
EPIC_KEYS = ("id", "schema_version")


class Stop(Exception):
    pass


def as_list(value) -> list:
    return value if isinstance(value, list) else [value] if value else []


def child_id(epic: str, story_id: str) -> str:
    return f"{epic}-{story_id}"


def story_spec(spec: dict, story: dict) -> dict:
    """Пакет требований одной story. Общие разделы эпика сюда не попадают: их правка не меняет спеку story."""
    out = {"id": child_id(spec["id"], story["id"])}
    if spec.get("schema_version") is not None:
        out["schema_version"] = spec["schema_version"]
    out.update({"route": ROUTE, "title": story["title"], "parent": spec["id"],
                "services": as_list(story.get("service")), "stories": [story]})
    return out


def render(spec: dict) -> bytes:
    return dump_yaml(spec).encode()


def spec_errors(spec: dict) -> list[str]:
    """Что мешает разделить эпик: теги AC и id story уникальны, depends_on указывает на story пакета и не зациклен."""
    errors = []
    stories = spec.get("stories") or []
    ids = [s.get("id") for s in stories]
    for sid in sorted({i for i in ids if ids.count(i) > 1}):
        errors.append(f"story {sid} встречается дважды")
    owner: dict[str, str] = {}
    for st in stories:
        for ac in st.get("acceptance") or []:
            tag = ac.get("tag")
            if tag in owner and owner[tag] != st["id"]:
                errors.append(f"AC {tag} принадлежит двум story: {owner[tag]} и {st['id']}")
            owner.setdefault(tag, st["id"])
    deps = {s["id"]: as_list(s.get("depends_on")) for s in stories}
    for sid, need in deps.items():
        for d in need:
            if d == sid:
                errors.append(f"story {sid} зависит от самой себя")
            elif d not in deps:
                errors.append(f"story {sid}: depends_on указывает на неизвестную story {d}")
    state: dict[str, int] = {}

    def visit(sid: str, path: list[str]) -> None:
        if state.get(sid) == 2 or sid not in deps:
            return
        if state.get(sid) == 1:
            errors.append(f"depends_on зациклен: {' → '.join(path[path.index(sid):] + [sid])}")
            return
        state[sid] = 1
        for d in deps[sid]:
            if d != sid:
                visit(d, path + [sid])
        state[sid] = 2

    for sid in deps:
        visit(sid, [])
    return errors


def children(knowledge: Path, epic: str) -> list[Change]:
    """Подчинённые change эпика, созданные split: маршрут story и status.parent_change указывает на эпик."""
    out = []
    root = Path(knowledge) / "requirements"
    for p in sorted(root.glob("*/status.yaml")):
        st = load_yaml(p) or {}
        # route story отличает их от подчинённых пакетов, написанных руками (payments-979-core → payments-979)
        if p.parent.name != epic and st.get("parent_change") == epic and st.get("route") == ROUTE:
            out.append(Change(knowledge, p.parent.name))
    return out


def story_of(ch: Change) -> str | None:
    stories = ch.spec().get("stories") or []
    return stories[0].get("id") if len(stories) == 1 else None


def plan(ch: Change) -> list[dict]:
    """По каждой story: create | update | same; плюс orphan — подчинённый change без story в спеке эпика."""
    spec = ch.spec()
    have = {c.id: c for c in children(ch.knowledge, ch.id)}
    out = []
    for st in spec.get("stories") or []:
        cid = child_id(spec["id"], st["id"])
        want = render(story_spec(spec, st))
        child = have.pop(cid, None)
        if child is None:
            if Change(ch.knowledge, cid).dir.exists():
                raise Stop(f"{cid}: каталог уже есть, но это не подчинённый change эпика {ch.id}")
            out.append({"id": cid, "story": st["id"], "action": "create", "status": None, "content": want})
        else:
            same = child.exists() and child.spec_path.read_bytes() == want
            out.append({"id": cid, "story": st["id"], "action": "same" if same else "update",
                        "status": child.status().get("status"), "content": want})
    for cid, child in sorted(have.items()):
        out.append({"id": cid, "story": story_of(child), "action": "orphan", "status": child.status().get("status"), "content": None})
    return out


def sync_errors(ch: Change) -> list[str]:
    """Условие стадии in-delivery: у каждой story есть подчинённый change со спекой, собранной из текущей спеки эпика."""
    errors = spec_errors(ch.spec())
    try:
        items = plan(ch)
    except Stop as e:
        return errors + [str(e)]
    for it in items:
        if it["action"] == "create":
            errors.append(f"story {it['story']}: нет подчинённого change {it['id']}")
        elif it["action"] == "update":
            errors.append(f"story {it['story']}: спека {it['id']} собрана из другой версии спеки эпика")
        elif it["action"] == "orphan" and it["status"] not in CLOSED:
            errors.append(f"{it['id']}: story {it['story']} больше нет в спеке эпика, а её change в стадии {it['status']}")
    if errors:
        errors.append(f"запустите split apply <knowledge> {ch.id}")
    return errors


def release_errors(ch: Change) -> list[str]:
    """Эпик выпущен, когда выпущены все его story."""
    errors = sync_errors(ch)
    for child in children(ch.knowledge, ch.id):
        st = child.status().get("status")
        if st not in RELEASED and st != "cancelled":
            errors.append(f"{child.id}: стадия {st}, эпик выпускается после выпуска всех story")
    return errors


def last_split(ch: Change) -> dict | None:
    for e in reversed(ch.events()):
        # Только запись самого гейта: событие с тем же gate_id, дописанное командой record, давало story без эпика,
        # ревью и решения TL (ревью 18.11.2026, H2).
        if e.get("kind") == "artifact-published" and e.get("gate_id") == GATE and e.get("source") == "gates/split":
            return e
    return None


def guard(ch: Change) -> list[str]:
    """Подчинённый change: спека та, что записал split. Правка руками — нарушение, требования меняются в эпике."""
    status = ch.status()
    parent = status.get("parent_change")
    if not parent:
        return [f"{ch.id}: маршрут story без status.parent_change"]
    if not Change(ch.knowledge, parent).exists():
        return [f"{ch.id}: нет родительского change {parent}"]
    ev = last_split(ch)
    if not ev:
        return [f"{ch.id}: нет события split: подчинённый change создаёт только split apply"]
    if (ev.get("hashes") or {}).get("spec_sha256") != ch.spec_sha256():
        return [f"{ch.id}: spec.yaml изменён не через split: требования story правятся в спеке эпика {parent}, затем split apply"]
    return []


STALE_STORY = "требования story изменились в эпике"


def start_errors(ch: Change) -> list[str]:
    parent = Change(ch.knowledge, ch.status()["parent_change"])
    spec = parent.spec()
    story = next((s for s in spec.get("stories", []) if child_id(parent.id, s["id"]) == ch.id), None)
    if story is None or render(story_spec(spec, story)) != ch.spec_path.read_bytes():
        return [f"{STALE_STORY} {parent.id}: дождитесь согласования и сверки через split apply"]
    return []


def dependency_errors(ch: Change) -> list[str]:
    """Story не выходит в in-release раньше story, от которых зависит."""
    parent = ch.status().get("parent_change")
    stories = ch.spec().get("stories") or []
    errors = []
    for dep in as_list(stories[0].get("depends_on")) if stories and parent else []:
        other = Change(ch.knowledge, child_id(parent, dep))
        st = other.status().get("status") if other.exists() else None
        if st not in RELEASED:
            errors.append(f"зависит от story {dep} ({other.id}), а она в стадии {st or 'нет change'}: сначала её выпуск")
    return errors


def approval(ch: Change) -> dict:
    """Личное решение TL по текущей версии спеки эпика: без него делить нечего."""
    sha = ch.spec_sha256()
    for e in reversed(ch.events()):
        actor = e.get("actor") or {}
        if (e.get("kind") == "verdict" and actor.get("role") == "tl" and actor.get("agent") is False
                and (e.get("hashes") or {}).get("spec_sha256") == sha):
            if e.get("outcome") != "pass":
                raise Stop(f"решение TL по текущей спеке: {e.get('outcome')}")
            return e
    raise Stop("нет личного решения TL по текущей версии спеки эпика: спека менялась после утверждения — "
               "пройдите rework и ревью заново")


def apply(ch: Change, actor: dict | None, log=print) -> list[dict]:
    import transition as T

    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    spec, status = ch.spec(), ch.status()
    if spec.get("route") == ROUTE or status.get("parent_change"):
        raise Stop(f"{ch.id} — подчинённый change: делится только эпик")
    stage = status.get("status")
    if stage not in ("ready-for-dev", "in-delivery"):
        raise Stop(f"{ch.id} в стадии {stage}: эпик делится на стадии ready-for-dev, после решения TL")
    errors = [f"spec.yaml: {e}" for e in T.schema_errors("requirement-package", spec)] + spec_errors(spec)
    if errors:
        raise Stop("\n".join(errors))
    verdict = approval(ch)
    items = plan(ch)
    for it in items:
        if it["action"] == "orphan" and it["status"] not in CLOSED:
            raise Stop(f"{it['id']}: story {it['story']} больше нет в спеке эпика, а её change в стадии {it['status']}: "
                       f"сначала transition apply <knowledge> {it['id']} cancelled")
        if it["action"] == "update" and it["status"] in CLOSED:
            raise Stop(f"{it['id']}: story {it['story']} изменена, а её change в стадии {it['status']}: заведите новую story")
    parent_sha = ch.spec_sha256()
    refs = {"parent": ch.id, "parent_spec_sha256": parent_sha, "parent_verdict": verdict["event_id"]}
    for it in items:
        if it["action"] in ("same", "orphan"):
            log(f"  {it['id']}: без изменений ({it['status']})")
            continue
        child = Change(ch.knowledge, it["id"])
        if it["action"] == "create":
            child.dir.mkdir(parents=True)
            child.spec_path.write_bytes(it["content"])
            st = {"status": "draft", "route": ROUTE, "created": dt.date.today().isoformat(), "parent_change": ch.id}
            child.write_status(st)
            reason = f"story {it['story']} эпика {ch.id}: требования утверждены в эпике ({verdict['event_id']})"
        else:
            if child.status().get("status") != "rework":
                T.apply(child, "rework", actor, f"спека story {it['story']} изменена в эпике {ch.id}")
            child.spec_path.write_bytes(it["content"])
            reason = f"story {it['story']}: новая версия спеки утверждена в эпике {ch.id} ({verdict['event_id']})"
        child.append_event({"event_id": child.next_event_id(GATE), "kind": "artifact-published", "gate_id": GATE,
                            "actor": {"role": "system", "agent": True}, "refs": dict(refs, story=it["story"]),
                            "hashes": {"spec_sha256": sha256_bytes(it["content"])}, "source": "gates/split"})
        T.apply(child, "ready-for-dev", actor, reason)
        log(f"  {it['id']}: {'создан' if it['action'] == 'create' else 'спека обновлена'}, ready-for-dev")
    if stage != "in-delivery":
        T.apply(ch, "in-delivery", actor, f"эпик разделён на story: {', '.join(i['id'] for i in items if i['action'] != 'orphan')}")
    return items


def check(knowledge: Path, only: str | None = None) -> list[str]:
    errors = []
    for p in sorted((Path(knowledge) / "requirements").glob("*/status.yaml")):
        st = load_yaml(p) or {}
        if st.get("route") != ROUTE or (only and p.parent.name != only and st.get("parent_change") != only):
            continue
        errors += guard(Change(knowledge, p.parent.name))
    return errors


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("plan", "apply"):
        p = sub.add_parser(name)
        p.add_argument("knowledge", type=Path)
        p.add_argument("id")
        if name == "apply":
            p.add_argument("--actor", required=True)
            p.add_argument("--human", action="store_true")
    p = sub.add_parser("check")
    p.add_argument("knowledge", type=Path)
    p.add_argument("id", nargs="?")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "check":
            errs = check(a.knowledge, a.id)
            print("split: спеки подчинённых change не менялись" if not errs else "STOP:\n - " + "\n - ".join(errs))
            return 1 if errs else 0
        ch = Change(a.knowledge, a.id)
        if a.cmd == "plan":
            if not ch.exists():
                print(f"STOP: нет {ch.spec_path}", file=sys.stderr)
                return 2
            errs = spec_errors(ch.spec())
            words = {"create": "будет создан", "update": "спека изменится, вернётся в ready-for-dev", "same": "без изменений",
                     "orphan": "story нет в спеке эпика"}
            for it in plan(ch):
                print(f"  {it['id']}: {words[it['action']]}" + (f" (сейчас {it['status']})" if it["status"] else ""))
            if errs:
                print("STOP:\n - " + "\n - ".join(errs))
            return 1 if errs else 0
        import transition as T
        try:
            items = apply(ch, T.parse_actor(a.actor, a.human))
        except T.Stop as e:
            raise Stop(str(e)) from None
        done = [i for i in items if i["action"] in ("create", "update")]
        print(f"split: {ch.id} → {len([i for i in items if i['action'] != 'orphan'])} story, создано или обновлено {len(done)}")
        return 0
    except Stop as e:
        print("STOP:\n" + "\n".join(" - " + line for line in str(e).splitlines()))
        return 1


if __name__ == "__main__":
    sys.exit(main())
