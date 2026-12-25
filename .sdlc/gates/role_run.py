#!/usr/bin/env python3
"""Прогон роли как событие журнала: расход токенов, длительность и исход сессии из журнала `opencode run --format json`.

    role_run.py scan   <журнал.jsonl> [...] [--json]      посчитать расход по журналам; ничего не записывает
    role_run.py record <knowledge> <id> --role ROLE --log <журнал.jsonl> [--service SVC] [--exit completed|interrupted|error|timeout|limit]
                       [--model MODEL] [--harness "opencode 2.1.1"] [--label "<что запускали>"]
    role_run.py session <knowledge> <id> (--session ID [...] | --since <мс> --root <репозиторий>) [--role ROLE] [--service SVC]

Журнал — поток событий сессии (NDJSON): расход лежит в событиях step_finish (part.tokens), время — в timestamp.
`record` пишет событие role-run с полем usage. Один журнал записывается один раз: повтор с тем же содержимым
ничего не добавляет, поэтому команду безопасно запускать повторно после обрыва. Сам журнал в репозиторий не кладётся —
в событии остаются его sha256 и имя файла.

Исход сессии, если не задан, берётся по последнему событию журнала: text — роль дала итоговый ответ (completed),
error — сессия упала (error), иное — поток оборвался посреди шага (interrupted). Результат работы роли по исходу не
судят: вердикт мог записаться и до обрыва. Ограничения источника (OpenCode 2.1.1): для последнего шага с итоговым
ответом step_finish не пишется, поэтому его расход в сумму не входит; стоимость не считается достоверно, считать нужно по токенам.

`session` записывает интерактивные сессии (SA-автор и Dev у оператора, ретро proul-898 п. 9: из 167 событий change ни одного
с расходом). Сессия берётся из OpenCode (`opencode session export`): расход и время — по сообщениям модели, время — сумма
времени ответов, а не длительность открытого окна. Без --session — все сессии репозитория --root, обновлённые после --since
(так делает запуск `bash .sdlc/opencode-v4 --change <id>`). Роль — --role или по агенту сессии (sdlc-sa → sa, sdlc-dev → dev,
sdlc-verifier → verifier); ревьюер общий у нескольких ролей, для него --role обязателен. Сессию можно продолжить: повторная
запись берёт только прирост с прошлой записи той же сессии. Выгрузка — во временный файл, в репозиторий не попадает.
Принимает и `record --log <выгрузка.json>`. Без --session в журнал идут только сессии агентов ядра (`sdlc-*` из политики):
сессия v3 того же каталога пропускается с сообщением, а не записывается чужой ролью.

"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change  # noqa: E402

EXITS = ("completed", "interrupted", "error", "timeout", "limit")
ROLES = ("sa", "sa-reviewer", "qa-reviewer", "arch", "dev", "qa-auto", "verifier")


class Stop(Exception):
    pass


def agent(role: str) -> str:
    """Агент OpenCode для роли: ревьюеры и Verifier работают в агентах без права правки (opencode-policy.json)."""
    policy = json.loads((Path(__file__).resolve().parent / "opencode-policy.json").read_text(encoding="utf-8"))
    return policy["roles"].get(role, "build")


AGENT_ROLES = {"sdlc-sa": "sa", "sdlc-dev": "dev"}  # агенты сессии v4 (core/layout.py --role-agents), не из политики ревью


def role_of(agent: str | None) -> str | None:
    """Роль по агенту сессии: однозначно — только если агент принадлежит одной роли."""
    if agent in AGENT_ROLES:
        return AGENT_ROLES[agent]
    policy = json.loads((Path(__file__).resolve().parent / "opencode-policy.json").read_text(encoding="utf-8"))
    roles = [r for r, a in policy["roles"].items() if a == agent]
    return roles[0] if len(roles) == 1 else None


def parse_export(path: Path, raw: bytes, d: dict) -> dict:
    """Сводка выгрузки `opencode session export` (OpenCode 2.1.1): info и сообщения с расходом каждого ответа модели."""
    info = d.get("info") or {}
    s = {"log": path.name, "sha256": hashlib.sha256(raw).hexdigest(), "lines": 0, "bad_lines": 0, "steps": 0, "started_steps": 0,
         "tool_calls": 0, "errors": 0, "input_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0, "cached_tokens": 0, "cost": 0.0,
         "session": info.get("id"), "seconds": None, "agent": info.get("agent"), "export": True}
    model = info.get("model") or {}
    s["model"] = "/".join(str(model[k]) for k in ("providerID", "id") if model.get(k)) or None
    busy = 0
    last = None
    used: dict[str, int] = {}
    for m in d.get("messages") or []:
        if not isinstance(m, dict) or m.get("type") != "assistant":
            continue
        # Провайдер ответа; в выгрузке без него (другая версия OpenCode) — провайдер сессии, иначе «?»: сверить нечем.
        mm = m.get("model") if isinstance(m.get("model"), dict) else {}
        provider = str(mm.get("providerID") or model.get("providerID") or "?")
        used[provider] = used.get(provider, 0) + 1
        s["lines"] += 1
        s["started_steps"] += 1
        s["tool_calls"] += sum(1 for c in m.get("content") or [] if isinstance(c, dict) and c.get("type") == "tool")
        if m.get("error"):
            s["errors"] += 1
        t = m.get("tokens")
        if isinstance(t, dict):
            s["steps"] += 1
            s["input_tokens"] += int(t.get("input") or 0)
            s["output_tokens"] += int(t.get("output") or 0)
            s["reasoning_tokens"] += int(t.get("reasoning") or 0)
            s["cached_tokens"] += int((t.get("cache") or {}).get("read") or 0)
        s["cost"] += float(m.get("cost") or 0)
        tm = m.get("time") or {}
        if isinstance(tm.get("created"), (int, float)) and isinstance(tm.get("completed"), (int, float)) and tm["completed"] >= tm["created"]:
            busy += tm["completed"] - tm["created"]
        last = m
    s["seconds"] = int(busy / 1000) if s["started_steps"] else None
    s["exit"] = ("interrupted" if last is None else "error" if last.get("error") else
                 "completed" if last.get("finish") == "stop" else "interrupted")
    s["providers"] = used  # провайдер каждого ответа: модель сессии в info — только последняя выбранная
    return s


def parse(path: Path) -> dict:
    """Сводка журнала сессии. Строки не в формате JSON считаются отдельно и расход не искажают."""
    try:
        raw = path.read_bytes()
    except OSError as e:
        raise Stop(f"журнал не прочитан: {e}") from None
    try:
        whole = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError):
        whole = None
    if isinstance(whole, dict) and isinstance(whole.get("messages"), list):
        return parse_export(path, raw, whole)
    s = {"log": path.name, "sha256": hashlib.sha256(raw).hexdigest(), "lines": 0, "bad_lines": 0, "steps": 0, "started_steps": 0,
         "tool_calls": 0, "errors": 0, "input_tokens": 0, "output_tokens": 0, "reasoning_tokens": 0, "cached_tokens": 0, "cost": 0.0,
         "session": None, "seconds": None}
    first = last = tail = None
    for line in raw.decode("utf-8", "replace").splitlines():
        if not line.strip():
            continue
        s["lines"] += 1
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            s["bad_lines"] += 1
            continue
        if not isinstance(e, dict):
            s["bad_lines"] += 1
            continue
        kind, part = e.get("type"), e.get("part") or {}
        tail = kind
        ts = e.get("timestamp")
        if isinstance(ts, (int, float)):
            first, last = (ts if first is None else first), ts
        s["session"] = s["session"] or e.get("sessionID")
        if kind == "step_start":
            s["started_steps"] += 1
        elif kind == "tool_use":
            s["tool_calls"] += 1
        elif kind == "error":
            s["errors"] += 1
        elif kind == "step_finish":
            s["steps"] += 1
            t = part.get("tokens") or {}
            s["input_tokens"] += int(t.get("input") or 0)
            s["output_tokens"] += int(t.get("output") or 0)
            s["reasoning_tokens"] += int(t.get("reasoning") or 0)
            s["cached_tokens"] += int((t.get("cache") or {}).get("read") or 0)
            s["cost"] += float(part.get("cost") or 0)
    if first is not None and last is not None and last >= first:
        s["seconds"] = int((last - first) / 1000)
    s["exit"] = "completed" if tail == "text" else "error" if tail == "error" else "interrupted"
    return s


def record(ch: Change, role: str, log: Path | dict, service: str | None = None, exit_: str | None = None, model: str | None = None,
           harness: str | None = None, label: str | None = None, out=print, intake: str | bool | None = None) -> dict | None:
    """`intake` — хеш пакета входа, который видела сессия (диспетчер берёт его из копии); None — пакет в дереве change;
    False — сверка не записывается (результат сессии не перенесён)."""
    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    if role not in ROLES:
        raise Stop(f"роль {role!r}: нужна одна из {', '.join(ROLES)}")
    if exit_ and exit_ not in EXITS:
        raise Stop(f"--exit {exit_!r}: нужен один из {', '.join(EXITS)}")
    services = ch.spec().get("services") or []
    if service and service not in services:
        raise Stop(f"сервис {service} не из services спеки: {', '.join(services)}")
    s = log if isinstance(log, dict) else parse(log)
    if not s["steps"]:
        raise Stop(f"{s['log']}: в журнале нет завершённых шагов (step_finish) — это не журнал `opencode run --format json` "
                   "или сессия не дошла до модели; событие не записано")
    for e in ch.events():
        if e.get("kind") == "role-run" and (e.get("hashes") or {}).get("artifact_sha256") == s["sha256"]:
            out(f"role-run: журнал {s['log']} уже записан ({e['event_id']}), повтор пропущен")
            return None
    usage = {k: s[k] for k in ("input_tokens", "output_tokens", "cached_tokens", "reasoning_tokens")}
    if s["cost"]:
        usage["cost"] = round(s["cost"], 6)
    previous = None
    if s.get("export") and s["session"]:
        # Продолженная сессия: выгрузка содержит всю историю, записывается прирост с прошлых записей этой сессии.
        before = [e for e in ch.events() if e.get("kind") == "role-run" and (e.get("refs") or {}).get("session") == s["session"]]
        if before:
            previous = before[-1]["event_id"]
            for k in usage:
                usage[k] = round(usage[k] - sum((e.get("usage") or {}).get(k) or 0 for e in before), 6)
            for k in ("steps", "tool_calls", "seconds", "errors"):
                if s[k] is not None:
                    s[k] -= sum((e.get("refs") or {}).get(k) or 0 for e in before)
            if s["steps"] <= 0:
                out(f"role-run: в сессии {s['session']} нет новых ответов модели после {previous}, запись пропущена")
                return None
    refs = {"exit": exit_ or s["exit"], "steps": s["steps"], "tool_calls": s["tool_calls"], "seconds": s["seconds"], "session": s["session"],
            "log": s["log"], "service": service, "model": model or s.get("model"), "harness": harness, "label": label,
            "bad_lines": s["bad_lines"] or None, "errors": s["errors"] or None, "previous": previous,}
    hashes = {"spec_sha256": ch.spec_sha256(), "artifact_sha256": s["sha256"]}
    # Завершённая сессия SA сверила спеку с пакетом входа; оборванная — нет, и пакет за ней не записывается.
    synced = (ch.intake_sha256() if intake is None else intake) if role == "sa" and refs["exit"] == "completed" else None
    if synced:
        hashes["intake_sha256"] = synced
    ev = ch.append_event({"event_id": ch.next_event_id("role-run"), "kind": "role-run", "actor": {"role": role, "agent": True},
                          "stage": {"to": ch.status().get("status", "draft")}, "usage": usage,
                          "refs": {k: v for k, v in refs.items() if v is not None},
                          "hashes": hashes, "source": "gates/role_run"})
    out(f"role-run {role}: {refs['exit']}, шагов {s['steps']}, вход {s['input_tokens']}, выход {s['output_tokens']}, "
        f"из кеша {s['cached_tokens']}, {s['seconds']} с ({ev['event_id']})")
    return ev


def opencode(*args: str, cwd: Path | None = None, to: Path | None = None) -> str:
    """Вызов opencode. Вывод — в файл `to`, если задан: через канал OpenCode 2.1.1 обрывает большую выгрузку сессии
    (437 КБ приходили как 224 КБ: процесс завершается, не дописав stdout, — пилот proul-1296, 17.11.2026)."""
    exe = os.environ.get("SDLC_OPENCODE") or shutil.which("opencode")
    if not exe:
        raise Stop("opencode не найден в PATH: сессию не из чего выгрузить")
    if to is not None:
        with open(to, "wb") as fh:
            r = subprocess.run([exe, *args], cwd=cwd, stdout=fh, stderr=subprocess.PIPE, text=True)
    else:
        r = subprocess.run([exe, *args], cwd=cwd, capture_output=True, text=True)
    if r.returncode:
        raise Stop(f"opencode {' '.join(args[:2])}: код {r.returncode}: {r.stderr.strip()[-300:]}")
    return "" if to is not None else r.stdout


def sessions_since(root: Path, since: int) -> list[str]:
    """Сессии OpenCode в репозитории root, обновлённые не раньше since (мс)."""
    try:
        rows = json.loads(opencode("session", "list", "--format", "json", "-n", "50", cwd=root) or "[]")
    except json.JSONDecodeError as e:
        raise Stop(f"opencode session list: не JSON: {e}") from None
    here = root.resolve()
    return [r["id"] for r in reversed(rows) if isinstance(r, dict) and r.get("id") and int(r.get("updated") or 0) >= since
            and Path(str(r.get("directory") or "")).resolve() == here]


def policy_agents() -> set[str]:
    policy = json.loads((Path(__file__).resolve().parent / "opencode-policy.json").read_text(encoding="utf-8"))
    return set(policy["agent"])


def exported(ids: list[str], root: Path | None, tmp: str):
    """Сводки сессий по `opencode session export`; выгрузка — во временный файл."""
    for sid in ids:
        path = Path(tmp) / f"{sid}.json"
        opencode("session", "export", sid, cwd=root, to=path)
        s = parse(path)
        if not s.get("export"):
            head = path.read_bytes()[:120].decode("utf-8", "replace")
            raise Stop(f"opencode session export {sid}: не выгрузка сессии или она оборвана ({path.stat().st_size} байт, начало: {head!r})")
        yield sid, s


def record_sessions(ch: Change, ids: list[str], role: str | None = None, service: str | None = None, root: Path | None = None,
                    label: str | None = None, out=print, only_core: bool = False) -> list[dict]:
    """only_core — сессии подобраны по времени (--since): чужие агенты (сессия v3 того же каталога) пропускаются."""
    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    core = policy_agents()
    written = []
    with tempfile.TemporaryDirectory(prefix="role-run-") as tmp:
        for sid, s in exported(ids, root, tmp):
            if not s["steps"]:
                out(f"role-run: в сессии {sid} нет ответов модели (сессия не дошла до модели), запись пропущена")
                continue
            if only_core and s.get("agent") not in core:
                out(f"role-run: сессия {sid} агента {s.get('agent')!r} — не сессия ядра v4, в журнал change не записана "
                    "(записать явно: --session <ID> --role <роль>)")
                continue
            r = role or role_of(s.get("agent"))
            if not r:
                raise Stop(f"сессия {sid}: агент {s.get('agent')!r} не называет роль — укажите --role ({', '.join(ROLES)})")
            ev = record(ch, r, s, service, None, None, f"opencode {opencode_version()}", label or f"сессия {s.get('agent')}", out)
            if ev:
                written.append(ev)
    return written


def opencode_version() -> str:
    try:
        return opencode("--version").strip().splitlines()[-1]
    except (Stop, IndexError):
        return "?"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("scan")
    p.add_argument("logs", nargs="+", type=Path)
    p.add_argument("--json", action="store_true")
    p = sub.add_parser("record")
    p.add_argument("knowledge", type=Path)
    p.add_argument("id")
    p.add_argument("--role", required=True)
    p.add_argument("--log", required=True, type=Path)
    p.add_argument("--service")
    p.add_argument("--exit", dest="exit_")
    p.add_argument("--model")
    p.add_argument("--harness")
    p.add_argument("--label")
    p = sub.add_parser("session", help="записать сессии OpenCode (интерактивные и run) из `opencode session export`")
    p.add_argument("knowledge", type=Path)
    p.add_argument("id")
    p.add_argument("--session", action="append", default=[], help="ID сессии, повторяемый")
    p.add_argument("--since", type=int, help="все сессии --root, обновлённые после этого момента (мс от эпохи)")
    p.add_argument("--root", type=Path, default=Path("."))
    p.add_argument("--role")
    p.add_argument("--service")
    p.add_argument("--label")
    a = ap.parse_args(argv)
    try:
        if a.cmd == "scan":
            rows = [parse(p) for p in a.logs]
            if a.json:
                print(json.dumps(rows, ensure_ascii=False, indent=1))
                return 0
            for r in rows:
                print(f"{r['log']}: {r['exit']}, шагов {r['steps']}, вызовов инструментов {r['tool_calls']}, вход {r['input_tokens']}, "
                      f"выход {r['output_tokens']}, из кеша {r['cached_tokens']}, {r['seconds']} с")
            if len(rows) > 1:
                print(f"итого журналов {len(rows)}: вход {sum(r['input_tokens'] for r in rows)}, выход {sum(r['output_tokens'] for r in rows)}, "
                      f"из кеша {sum(r['cached_tokens'] for r in rows)}, {sum(r['seconds'] or 0 for r in rows)} с")
            return 0
        if a.cmd == "session":
            if not a.session and a.since is None:
                raise Stop("укажите --session <ID> или --since <мс> с --root")
            ids = a.session or sessions_since(a.root, a.since)
            if not ids:
                print(f"role-run: в {a.root} нет сессий OpenCode после {a.since}: записывать нечего")
                return 0
            record_sessions(Change(a.knowledge, a.id), ids, a.role, a.service, a.root.resolve(), a.label, only_core=not a.session)
            return 0
        record(Change(a.knowledge, a.id), a.role, a.log, a.service, a.exit_, a.model, a.harness, a.label)
        return 0
    except Stop as s:
        print(f"STOP: {s}")
        return 3


if __name__ == "__main__":
    sys.exit(main())
