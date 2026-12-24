#!/usr/bin/env python3
"""Релизная нарезка после слияния MR: состояние веток и команды по процедуре сервиса. Ничего не выполняет.

    release_cut.py plan <репозиторий сервиса> --config <catalog/release/<сервис>.yaml> [--at "ГГГГ-ММ-ДД ЧЧ:ММ"] [--json]
    release_cut.py plan <репозиторий сервиса> --target dev [--via dev-migration] [--at …]
    release_cut.py plan <репозиторий сервиса> --config <…> --incoming <ветка или SHA MR>     до слияния MR

После слияния MR в целевую ветку роль обязана предложить релизную нарезку. Процедуры различаются по сервисам, поэтому
она записана в репозитории знаний, по файлу на сервис:

    service: legal-accounts
    target: dev                                # куда сливаются MR
    via: dev-migration                         # ветка, от которой режется релиз; нет ключа — релиз режется от target
    release_branch: 'release-%Y-%m-%d-%H-%M'   # имя релизной ветки; время — слот выкладки (--at)
    deploys_to: stage-du                       # что делает пайплайн с релизной веткой
    note: …                                    # оговорки: временная ветка, кто владеет слотом

Гейт читает только локальные ссылки `origin/*` (перед запуском — `git fetch origin`) и печатает: насколько ветка `via`
отстала от целевой, какие коммиты она несёт сверх неё, не даст ли перенос конфликт, и команды нарезки. Перенос ветки
`via` на целевую — это rebase и принудительная отправка: команды выполняет человек либо агент после явного
подтверждения человека именно на эти команды. В команде отправки стоит `--force-with-lease` с точным SHA: если ветку
за это время кто-то обновил, отправка не пройдёт. У сервиса без записанной процедуры нарезку не начинают.

У сервиса с веткой `via` запускайте гейт и до слияния MR — с `--incoming <голова ветки MR>`: он покажет, какие файлы
правят и MR, и ветка `via`, и даст ли их соединение конфликт. Тогда перенос ветки планируют вместе с её владельцем
заранее, а не узнают о конфликте после слияния (так было с proul-898: семь общих файлов, конфликт в двух тестах).

Код выхода: 0 — план готов, 1 — нарезка невозможна без разбора (конфликт при переносе, целевая ветка не найдена),
2 — неверный вход.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import subprocess
import sys
from pathlib import Path


class Stop(Exception):
    pass


def git(repo: Path, *args: str, check: bool = True) -> str:
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if check and r.returncode:
        raise Stop(f"git {' '.join(args[:3])}: {r.stderr.strip()[:300]}")
    return r.stdout.strip()


def load(config: Path | None, target: str | None, via: str | None) -> dict:
    cfg = {}
    if config:
        import yaml
        try:
            cfg = yaml.safe_load(config.read_text(encoding="utf-8")) or {}
        except (OSError, yaml.YAMLError) as e:
            raise Stop(f"процедура сервиса не прочитана: {e}") from None
        if not isinstance(cfg, dict):
            raise Stop(f"{config}: ожидается словарь с ключами target, via, release_branch")
    cfg = {**cfg, **({"target": target} if target else {}), **({"via": via} if via else {})}
    if not cfg.get("target"):
        raise Stop("не задана целевая ветка: --config с ключом target или --target")
    cfg.setdefault("release_branch", "release-%Y-%m-%d-%H-%M")
    return cfg


def conflicts(repo: Path, a: str, b: str) -> list[str] | None:
    """Файлы с конфликтом при соединении двух ссылок; None — конфликтов нет."""
    tree = subprocess.run(["git", "-C", str(repo), "merge-tree", "--write-tree", "--name-only", a, b], capture_output=True, text=True)
    if tree.returncode == 0:
        return None
    return [line for line in tree.stdout.splitlines()[1:] if line.strip() and not line.startswith(("Auto-merging", "CONFLICT"))][:10]


def plan(repo: Path, cfg: dict, at: dt.datetime, remote: str = "origin", incoming: str | None = None) -> dict:
    target, via = cfg["target"], cfg.get("via")
    ref = lambda b: f"{remote}/{b}"  # noqa: E731
    if not git(repo, "rev-parse", "--verify", "-q", ref(target), check=False):
        raise Stop(f"нет ветки {ref(target)}: выполните git fetch {remote}")
    name = at.strftime(cfg["release_branch"])
    out = {"service": cfg.get("service"), "target": target, "target_sha": git(repo, "rev-parse", ref(target)), "via": via, "release_branch": name,
           "deploys_to": cfg.get("deploys_to"), "note": cfg.get("note"), "errors": [], "commands": [], "own_commits": [], "behind": 0}
    if git(repo, "rev-parse", "--verify", "-q", ref(name), check=False):
        out["errors"].append(f"ветка {name} уже есть в {remote}: выберите другой слот (--at)")
    cmds = [f"cd {repo}", f"git fetch {remote}"]
    if not via:
        cmds += [f"git switch -c {name} {ref(target)}", f"git push -u {remote} {name}"]
        out["commands"] = cmds
        return out
    if not git(repo, "rev-parse", "--verify", "-q", ref(via), check=False):
        raise Stop(f"нет ветки {ref(via)}: процедура сервиса требует её, выполните git fetch {remote}")
    via_sha = git(repo, "rev-parse", ref(via))
    out["via_sha"] = via_sha
    out["behind"] = int(git(repo, "rev-list", "--count", f"{ref(via)}..{ref(target)}"))
    out["own_commits"] = git(repo, "log", "--format=%h %s", f"{ref(target)}..{ref(via)}").splitlines()
    if incoming:
        if not git(repo, "rev-parse", "--verify", "-q", f"{incoming}^{{commit}}", check=False):
            raise Stop(f"нет ссылки {incoming}")
        base = git(repo, "merge-base", ref(target), incoming)
        mine = set(git(repo, "diff", "--name-only", base, incoming).splitlines())
        theirs = set(git(repo, "diff", "--name-only", f"{ref(target)}...{ref(via)}").splitlines())
        out["incoming"] = {"ref": incoming, "shared_files": sorted(mine & theirs), "conflicts": conflicts(repo, ref(via), incoming) or []}
        if out["incoming"]["conflicts"]:
            out["errors"].append(f"после слияния {incoming} перенос {via} даст конфликт в файлах: {', '.join(out['incoming']['conflicts'])} — "
                                 f"согласуйте перенос с владельцем ветки {via} до слияния")
    cmds.append(f"git switch -C {via} {ref(via)}")
    if out["behind"]:
        files = conflicts(repo, ref(target), ref(via))
        if files is not None:
            out["errors"].append(f"перенос {via} на {target} даёт конфликт в файлах: {', '.join(files) or 'см. git merge-tree'} — разберите вручную до нарезки")
        cmds += [f"git rebase {ref(target)}",
                 f"git push --force-with-lease={via}:{via_sha} {remote} {via}"]
    cmds += [f"git switch -c {name}", f"git push -u {remote} {name}"]
    out["commands"] = cmds
    return out


def render(p: dict) -> str:
    lines = [f"Сервис {p.get('service') or '—'}: релиз режется от {p['via'] or p['target']}, целевая ветка {p['target']} ({p['target_sha'][:10]})."]
    if p["via"]:
        lines.append(f"Ветка {p['via']} ({p['via_sha'][:10]}): отстала от {p['target']} на {p['behind']} коммитов, своих коммитов сверх неё — {len(p['own_commits'])}."
                     + (" Перенос не нужен." if not p["behind"] else " Нужен перенос на целевую ветку (rebase) и принудительная отправка."))
    if p.get("incoming"):
        shared = p["incoming"]["shared_files"]
        lines.append(f"MR {p['incoming']['ref']} и ветка {p['via']} правят общих файлов: {len(shared)}" + (": " + ", ".join(shared[:8]) if shared else "") + ".")
    lines.append(f"Релизная ветка: {p['release_branch']}" + (f"; пайплайн выкладывает её на {p['deploys_to']}" if p.get("deploys_to") else "") + ".")
    if p.get("note"):
        lines.append(f"Оговорка процедуры: {p['note']}")
    if p["errors"]:
        lines += ["", "STOP: нарезку начинать нельзя:"] + [f" - {e}" for e in p["errors"]]
        return "\n".join(lines)
    lines += ["", "Команды (выполняет человек либо агент после явного подтверждения человека на эти команды):", ""] + [f"    {c}" for c in p["commands"]]
    return "\n".join(lines)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan")
    p.add_argument("repo", type=Path)
    p.add_argument("--config", type=Path, help="процедура сервиса: catalog/release/<сервис>.yaml репозитория знаний")
    p.add_argument("--target")
    p.add_argument("--via")
    p.add_argument("--at", help='слот выкладки "ГГГГ-ММ-ДД ЧЧ:ММ" для имени релизной ветки; по умолчанию сейчас')
    p.add_argument("--remote", default="origin")
    p.add_argument("--incoming", help="голова ветки MR: проверить до слияния, перенесётся ли после него ветка via")
    p.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    try:
        at = dt.datetime.strptime(a.at, "%Y-%m-%d %H:%M") if a.at else dt.datetime.now()
    except ValueError:
        print('STOP: --at в формате "ГГГГ-ММ-ДД ЧЧ:ММ"')
        return 2
    if not (a.repo / ".git").exists():
        print(f"STOP: {a.repo} — не репозиторий git")
        return 2
    try:
        result = plan(a.repo.resolve(), load(a.config, a.target, a.via), at, a.remote, a.incoming)
    except Stop as e:
        print(f"STOP: {e}")
        return 2 if "не задана" in str(e) or "не прочитана" in str(e) else 1
    print(json.dumps(result, ensure_ascii=False, indent=1) if a.json else render(result))
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    sys.exit(main())
