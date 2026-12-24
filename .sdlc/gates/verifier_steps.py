#!/usr/bin/env python3
"""Шаги Verifier «сравнение с базой» и «мутации» как записи о выполненных командах, а не как текст отчёта.

    verifier_steps.py run   <knowledge> <id> --step baseline|mutation --commit SHA --name "<что проверяется>"
                            [--at base|head] [--expect ok|fail|any] [--service SVC] [--cwd DIR] [--timeout 3600] -- <команда>
    verifier_steps.py skip  <knowledge> <id> --step baseline|mutation --commit SHA --reason "<почему шаг не нужен>" [--service SVC]
    verifier_steps.py check <knowledge> <id> --commit SHA [--service SVC]

`run` сам исполняет команду и пишет gate-result `verifier-baseline` или `verifier-mutation`: код возврата, хэш полного
вывода, хвост лога в notes/verifier-steps/. Запись появляется только от выполненной команды. Гейт сверяет HEAD каталога:
`--at head` и мутации идут на проверяемом SHA, `--at base` — на другом коммите (он попадает в refs.base_commit).

Ожидание (`--expect`): на проверяемом SHA команда должна пройти (ok); на базе исход любой (any) — поведение там может
отличаться по требованию; мутант должен ронять тесты (fail), зелёный прогон с мутацией — выживший мутант, outcome fail.

`transition record` не запишет вердикт verifier `pass`, пока на том же SHA после входа в стадию нет записей по обоим
шагам: для сравнения — прогон на базе и на проверяемом SHA, для мутаций — хотя бы один прогон. Шаг, который к diff не
относится (правки только в конфигурации или тексте), закрывает `skip` с причиной: она остаётся в журнале. Смысл
результатов гейт не оценивает: выживший мутант и различие с базой разбирает Verifier, и запись fail это показывает.

Код выхода run: 0 — исход совпал с ожиданием, 1 — не совпал, 3 — команда не выполнена или истёк таймаут (unknown).
"""
from __future__ import annotations

import argparse
import hashlib
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change  # noqa: E402

STEPS = {"baseline": "сравнение с базой", "mutation": "мутации"}
OBSERVED = {"tests": "сам запускал тесты", "run": "поднимал сервис или процесс", "api": "вызывал контракт",
            "db": "смотрел данные", "logs": "читал логи прогона", "diff": "только читал diff"}
TAIL = 120
SHA = re.compile(r"^[0-9a-f]{7,40}$")


class Stop(Exception):
    pass


def gate(step: str) -> str:
    return f"verifier-{step}"


def same(a: str | None, b: str | None) -> bool:
    return bool(a and b and (a.startswith(b) or b.startswith(a)))


def scope(ch: Change, step: str, commit: str, service: str | None) -> str | None:
    """Общая проверка входа; возвращает сервис, к которому относится запись (None у change одного сервиса)."""
    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    if step not in STEPS:
        raise Stop(f"шаг {step!r}: нужен один из {', '.join(STEPS)}")
    if not SHA.match(commit or ""):
        raise Stop(f"--commit {commit!r}: нужен SHA проверяемого коммита (7–40 шестнадцатеричных знаков)")
    services = ch.spec().get("services") or []
    if service and service not in services:
        raise Stop(f"сервис {service} не из services спеки: {', '.join(services)}")
    if len(services) > 1 and not service:
        raise Stop(f"change нескольких сервисов: укажите --service <{'|'.join(services)}>")
    return service if len(services) > 1 else None


def head_of(cwd: Path) -> str:
    r = subprocess.run(["git", "-C", str(cwd), "rev-parse", "HEAD"], capture_output=True, text=True)
    if r.returncode:
        raise Stop(f"{cwd}: не git-репозиторий, HEAD не определить — запись не сделана")
    return r.stdout.strip()


def append(ch: Change, step: str, outcome: str, commit: str, refs: dict, artifact: str | None = None) -> dict:
    hashes = {"spec_sha256": ch.spec_sha256(), "producer_commit": commit}
    if artifact:
        hashes["artifact_sha256"] = artifact
    return ch.append_event({"event_id": ch.next_event_id("gate-result"), "kind": "gate-result", "gate_id": gate(step),
                            "actor": {"role": "verifier", "agent": True}, "outcome": outcome,
                            "refs": {k: v for k, v in refs.items() if v is not None}, "hashes": hashes,
                            "source": "gates/verifier_steps"})


def run(ch: Change, step: str, commit: str, name: str, cmd: list[str], at: str | None = None, expect: str | None = None,
        service: str | None = None, cwd: Path | None = None, timeout: int = 3600, out=print) -> dict:
    service = scope(ch, step, commit, service)
    if not cmd:
        raise Stop("после -- нужна команда")
    if not (name or "").strip():
        raise Stop("--name: назовите, какой путь или какая мутация проверяется")
    cwd = Path(cwd or ".").resolve()
    head = head_of(cwd)
    if step == "mutation":
        at = None
        if not same(head, commit):
            raise Stop(f"мутации вносятся на проверяемом SHA {commit[:12]}, а HEAD каталога {head[:12]}")
    else:
        at = at or "head"
        if at == "head" and not same(head, commit):
            raise Stop(f"--at head: HEAD каталога {head[:12]}, а проверяется {commit[:12]}")
        if at == "base" and same(head, commit):
            raise Stop(f"--at base: каталог стоит на проверяемом SHA {commit[:12]}, база — другой коммит")
    expect = expect or ("fail" if step == "mutation" else "any" if at == "base" else "ok")
    started = time.monotonic()
    try:
        r = subprocess.run(cmd, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=timeout)
        output, rc = r.stdout or b"", r.returncode
    except subprocess.TimeoutExpired as e:
        output, rc = e.output or b"", 124
    except OSError as e:
        raise Stop(f"команда не запущена: {e}") from None
    seconds = int(time.monotonic() - started)
    if rc == 124:
        outcome = "unknown"
    else:
        outcome = "pass" if expect == "any" or (rc == 0) == (expect == "ok") else "fail"
    text = output.decode("utf-8", "replace").splitlines()
    digest = hashlib.sha256(output).hexdigest()
    logs = ch.dir / "notes" / "verifier-steps"
    logs.mkdir(parents=True, exist_ok=True)
    stem = f"{step}-{commit[:12]}" + (f"-{service}" if service else "")
    log = logs / f"{stem}-{len(list(logs.glob(stem + '-*.log'))) + 1:02d}.log"
    # В журнале сохраняем пути к исходникам относительно проверенной копии.
    prefix = str((cwd or Path.cwd()).resolve()) + "/"
    command = [Path(cmd[0]).name if Path(cmd[0]).is_absolute() else cmd[0], *cmd[1:]]
    command_text = " ".join(command).replace(prefix, "")
    tail = [line.replace(prefix, "") for line in text[-TAIL:]]
    header = [f"# {STEPS[step]}: {name}", f"# команда: {command_text}", f"# HEAD: {head}" + (f" ({at})" if at else ""),
              f"# код возврата: {rc}, ожидание: {expect}, итог: {outcome}, секунд: {seconds}",
              f"# вывод: строк {len(text)}, sha256 {digest}; ниже последние {min(TAIL, len(text))}", ""]
    log.write_text("\n".join(header + tail) + "\n", encoding="utf-8")
    ev = append(ch, step, outcome, commit, {"name": name.strip(), "at": at, "rc": rc, "expect": expect, "service": service,
                                            "base_commit": head[:12] if at == "base" else None, "seconds": seconds,
                                            "lines": len(text), "log": log.relative_to(ch.dir).as_posix()}, digest)
    out(f"{gate(step)} {outcome}: «{name.strip()}», код {rc}, ожидали {expect} ({ev['event_id']}, {log.relative_to(ch.dir)})")
    return ev


def skip(ch: Change, step: str, commit: str, reason: str, service: str | None = None, out=print) -> dict:
    service = scope(ch, step, commit, service)
    if len((reason or "").strip()) < 20:
        raise Stop("--reason: объясните, почему шаг не относится к этому diff (не короче 20 знаков)")
    ev = append(ch, step, "pass", commit, {"not_applicable": reason.strip(), "service": service})
    out(f"{gate(step)}: шаг не выполнялся — {reason.strip()} ({ev['event_id']})")
    return ev


def errors(ch: Change, commit: str | None, since: int, service: str | None = None) -> list[str]:
    """Чего не хватает до вердикта pass: записи шагов на том же SHA после входа в стадию. Пусто — можно."""
    if not commit:
        return []  # отсутствие producer_commit уже назвала трассировка
    own = [e for e in ch.events_since(since) if e.get("kind") == "gate-result" and e.get("outcome") in ("pass", "fail")
           and e.get("source") == "gates/verifier_steps"  # запись через transition record шагом не считается
           and same((e.get("hashes") or {}).get("producer_commit"), commit)
           and (service is None or (e.get("refs") or {}).get("service") == service)]
    svc = f" --service {service}" if service else ""
    hint = f"bash .sdlc/gates/run verifier_steps {{}} <knowledge> {ch.id} --step {{}} --commit {commit[:12]}{svc}"
    out = []
    for step, title in STEPS.items():
        recs = [e.get("refs") or {} for e in own if e.get("gate_id") == gate(step)]
        if any(r.get("not_applicable") for r in recs):
            continue
        if step == "baseline":
            missing = [at for at in ("base", "head") if not any(r.get("at") == at for r in recs)]
            if missing:
                out.append(f"шаг «{title}»: на {commit[:12]} нет прогона {' и '.join('--at ' + m for m in missing)}: "
                           f"{hint.format('run', step)} --at base|head --name … -- <команда>; шаг не относится к diff — "
                           f"{hint.format('skip', step)} --reason …")
        elif not recs:
            out.append(f"шаг «{title}»: на {commit[:12]} нет ни одного прогона: {hint.format('run', step)} --name … -- <команда>; "
                       f"шаг не относится к diff — {hint.format('skip', step)} --reason …")
    return out


def observed_errors(refs: dict | None) -> list[str]:
    """Вердикт называет, что Verifier наблюдал сам: по отчёту видно, где проверка была чтением, а где запуском."""
    names = [x.strip() for x in str((refs or {}).get("observed") or "").split(",") if x.strip()]
    legend = ", ".join(f"{k} — {v}" for k, v in OBSERVED.items())
    if not names:
        return [f"нет --ref observed=<через запятую>: что наблюдалось своими глазами ({legend})"]
    bad = [n for n in names if n not in OBSERVED]
    return [f"observed: неизвестное значение {', '.join(bad)}; допустимы {', '.join(OBSERVED)}"] if bad else []


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("run", "skip", "check"):
        p = sub.add_parser(name)
        p.add_argument("knowledge", type=Path)
        p.add_argument("id")
        p.add_argument("--commit", required=True, help="проверяемый SHA: тот же, что в вердикте")
        p.add_argument("--service")
        if name != "check":
            p.add_argument("--step", required=True, choices=sorted(STEPS))
        if name == "run":
            p.add_argument("--name", required=True, help="какой путь или какая мутация проверяется")
            p.add_argument("--at", choices=["base", "head"], help="сравнение с базой: где запущена команда (по умолчанию head)")
            p.add_argument("--expect", choices=["ok", "fail", "any"])
            p.add_argument("--cwd", type=Path, default=Path("."))
            p.add_argument("--timeout", type=int, default=3600)
        if name == "skip":
            p.add_argument("--reason", required=True)
    # Команду после «--» отделяем сами: её флаги не должен разбирать argparse.
    argv = list(sys.argv[1:] if argv is None else argv)
    cmd = []
    if "--" in argv:
        cut = argv.index("--")
        argv, cmd = argv[:cut], argv[cut + 1:]
    a = ap.parse_args(argv)
    try:
        ch = Change(a.knowledge, a.id)
        if a.cmd == "run":
            ev = run(ch, a.step, a.commit, a.name, cmd, a.at, a.expect, a.service, a.cwd, a.timeout)
            return {"pass": 0, "fail": 1}.get(ev["outcome"], 3)
        if a.cmd == "skip":
            skip(ch, a.step, a.commit, a.reason, a.service)
            return 0
        service = scope(ch, "baseline", a.commit, a.service)
        errs = errors(ch, a.commit, ch.last_transition_index(ch.status().get("status", "draft")), service)
        print("OK: шаги Verifier записаны" if not errs else "STOP:\n - " + "\n - ".join(errs))
        return 1 if errs else 0
    except Stop as s:
        print(f"STOP: {s}")
        return 3


if __name__ == "__main__":
    sys.exit(main())
