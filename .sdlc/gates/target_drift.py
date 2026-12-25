#!/usr/bin/env python3
"""Целевая ветка ушла вперёд: не задела ли она файлы change после проверки.

    target_drift.py check  ROOT --target REF [--commit SHA] [--record KNOWLEDGE --change ID [--service SVC]]
    target_drift.py merged ROOT --target REF --merge SHA --commit VERIFIED [--record KNOWLEDGE --change ID [--service SVC]]

Change проверяют на ветке сервиса, а в целевую ветку (dev) тем временем вливают чужие задачи. Если они правят те же
файлы, проверенный код и код после слияния — разные: Verifier и QA смотрели не на то, что поедет в релиз.
Гейт сравнивает HEAD ветки (или --commit) с REF:
- целевая ветка не ушла вперёд (REF — предок HEAD) — pass;
- ушла, но её новые коммиты не трогают файлы, которые меняет change, и слияние без конфликтов — pass с перечнем;
- новые коммиты правят те же файлы или слияние даёт конфликт — fail: слейте целевую ветку в ветку change,
  разберите пересечение и пройдите проверку заново.
Файлы change — разница merge-base..HEAD, файлы цели — merge-base..REF.

`check` — до слияния: можно ли сливать сейчас. Но pass устаревает, как только в цель вливают следующую задачу:
proul-898 — записи pass 12.11, PROUL-1362 влита в dev 13.11, перепроверка перед слиянием MR дала fail, а переход
в in-release принял старую запись. Поэтому `merged` — после слияния, по коммиту, который оказался в цели (MR →
merge_commit_sha, для fast-forward — sha последнего коммита). Целевая ветка в момент слияния — первый родитель этого
коммита. Гейт:
- коммит слияния лежит в целевой ветке (`--target`, после git fetch): иначе слияния не было. Без этой сверки проверенный
  коммит, переданный как «слияние», давал pass, хотя в цель ничего не влито (ревью 15.11.2026);
- проверенный коммит (VERIFIED, его проверял verifier) — предок коммита слияния, иначе влили не то;
- дрейф считается от проверенного коммита до цели в момент слияния, как в `check`;
- дерево коммита слияния совпадает с бесконфликтным слиянием цели и проверенного коммита — иначе в цель попал
  непроверенный код (свои коммиты после проверки, ручное разрешение конфликтов): fail с перечнем файлов.
Работает для слияния merge-коммитом, squash (с merge-коммитом и без) и fast-forward. Переход в in-release требует по каждому сервису
запись `merged` с pass на проверенном коммите; fail принимает только TL личным решением (`--gate target-drift`).

Коды выхода: 0 — pass, 1 — fail, 2 — неверный вход.
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change, anchor  # noqa: E402
from traceability import Stop  # noqa: E402

AHEAD_SHOWN = 20


def git(root: Path, *args: str, ok: tuple[int, ...] = (0,)) -> subprocess.CompletedProcess:
    r = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)
    if r.returncode not in ok:
        raise Stop(f"git {' '.join(args)}: {r.stderr.strip() or r.stdout.strip()}")
    return r


def rev(root: Path, ref: str) -> str:
    return git(root, "rev-parse", "--verify", f"{ref}^{{commit}}").stdout.strip()


def names(root: Path, a: str, b: str) -> set[str]:
    return {line for line in git(root, "diff", "--name-only", a, b).stdout.splitlines() if line}


def check(root: Path, target: str, commit: str | None = None) -> dict:
    head = rev(root, commit or "HEAD")
    tip = rev(root, target)
    base = git(root, "merge-base", head, tip).stdout.strip()
    ahead = [line for line in git(root, "log", "--format=%h %s", f"{head}..{tip}").stdout.splitlines() if line]
    result = {"head": head, "target": target, "target_sha": tip, "merge_base": base, "ahead": ahead,
              "overlap": [], "conflicts": []}
    if not ahead:
        result["outcome"] = "pass"
        return result
    result["overlap"] = sorted(names(root, base, head) & names(root, base, tip))
    merged = git(root, "merge-tree", "--write-tree", "--name-only", head, tip, ok=(0, 1))
    if merged.returncode == 1:
        lines = merged.stdout.splitlines()
        # первая строка — дерево, затем файлы с конфликтом до пустой строки, затем сообщения
        files = []
        for line in lines[1:]:
            if not line:
                break
            files.append(line)
        result["conflicts"] = files
    result["outcome"] = "fail" if result["overlap"] or result["conflicts"] else "pass"
    return result


def tree(root: Path, ref: str) -> str:
    return git(root, "rev-parse", f"{ref}^{{tree}}").stdout.strip()


def is_ancestor(root: Path, a: str, b: str) -> bool:
    return git(root, "merge-base", "--is-ancestor", a, b, ok=(0, 1)).returncode == 0


def merged(root: Path, merge: str, verified: str, target: str) -> dict:
    """Слияние уже в цели: та ли версия влита и не ушла ли цель вперёд к моменту слияния."""
    m = rev(root, merge)
    head = rev(root, verified)
    # Коммит слияния лежит на цепочке первых родителей цели. Проверенный коммит, влитый merge-коммитом, — второй
    # родитель: названный «коммитом слияния», он давал пустой дрейф (ревью 18.11.2026, H3).
    if is_ancestor(root, m, rev(root, target)) and m not in git(root, "rev-list", "--first-parent", rev(root, target)).stdout.split():
        raise Stop(f"коммит {m[:12]} влит в {target} через слияние, но сам коммитом слияния не является: укажите коммит, "
                   "который оказался на целевой ветке (merge_commit_sha MR)")
    if not is_ancestor(root, m, rev(root, target)):
        raise Stop(f"коммита {m[:12]} нет в целевой ветке {target}: слияния не было либо ветка не обновлена (git fetch). "
                   "Укажите коммит, который оказался в цели: merge_commit_sha MR, для fast-forward — последний коммит")
    parents = git(root, "rev-list", "--parents", "-n", "1", m).stdout.split()[1:]
    if not parents:
        raise Stop(f"у {m[:12]} нет родителя: это не слияние в целевую ветку")
    squashed = any(tree(root, x) == tree(root, head) for x in parents[1:])  # squash с merge-коммитом
    if len(parents) > 1 and not is_ancestor(root, head, m) and not squashed:
        raise Stop(f"проверенный коммит {head[:12]} не входит в {m[:12]}: укажите коммит слияния MR и коммит, который проверял verifier")
    tip = parents[0]  # цель в момент слияния; при squash проверенный коммит не предок — сверяет дерево ниже
    r = check(root, tip, head)
    r.update({"target": target, "merge_commit": m, "unverified": []})
    if not r["conflicts"]:
        expected = git(root, "merge-tree", "--write-tree", tip, head).stdout.splitlines()[0]
        r["unverified"] = sorted(names(root, expected, f"{m}^{{tree}}"))
    if r["unverified"]:
        r["outcome"] = "fail"
    return r


def record(knowledge: Path, change: str, service: str | None, r: dict) -> dict:
    ch = Change(knowledge, change)
    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    services = ch.spec().get("services") or []
    if service and service not in services:
        raise Stop(f"сервис {service} не из services спеки: {', '.join(services)}")
    if len(services) > 1 and not service:
        raise Stop("change нескольких сервисов: укажите --service")
    refs = {"target": r["target"], "target_sha": r["target_sha"], "merge_base": r["merge_base"],
            "ahead": len(r["ahead"]), "overlap": r["overlap"], "conflicts": r["conflicts"]}
    if service:
        refs["service"] = service
    if r.get("merge_commit"):
        refs["merge_commit"] = r["merge_commit"]
        refs["unverified"] = r["unverified"]
    return ch.append_event({"event_id": ch.next_event_id("gate-result"), "kind": "gate-result", "gate_id": "target-drift",
                            "outcome": r["outcome"], "actor": {"role": "system", "agent": True}, "refs": refs,
                            "hashes": {"spec_sha256": ch.spec_sha256(), "producer_commit": r["head"]},
                            "source": "gates/target_drift"})


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("check", help="до слияния: не ушла ли цель вперёд по файлам change")
    p.add_argument("--target", help="целевая ветка, например origin/dev (сделайте git fetch); с --record берётся из процедуры сервиса")
    p.add_argument("--commit", help="проверяемый коммит ветки change, по умолчанию HEAD")
    m = sub.add_parser("merged", help="после слияния: влита проверенная версия и цель не ушла вперёд к моменту слияния")
    m.add_argument("--target", help="целевая ветка, в которую влит MR (сделайте git fetch); с --record берётся из процедуры сервиса")
    m.add_argument("--merge", required=True, help="коммит слияния в цели (MR: merge_commit_sha; fast-forward — последний коммит)")
    m.add_argument("--commit", required=True, help="коммит, который проверял verifier")
    for q in (p, m):
        q.add_argument("root", type=Path)
        q.add_argument("--record", type=Path, metavar="KNOWLEDGE")
        q.add_argument("--change")
        q.add_argument("--service")
    a = ap.parse_args(argv)
    if a.record and not a.change:
        print("STOP: --record требует --change", file=sys.stderr)
        return 2
    try:
        if a.record:
            # Цель для записи — только из процедуры сервиса в каталоге знаний, а не из аргумента.
            ch = Change(a.record, a.change)
            if not ch.exists():
                raise Stop(f"нет {ch.spec_path}")
            try:
                target = anchor(a.record, ch.anchor_service(a.service), "target")
            except ValueError as e:
                raise Stop(str(e)) from None
            if a.target and a.target != target:
                raise Stop(f"--target {a.target}: с --record целевую ветку задаёт процедура сервиса — {target}")
            a.target = target
        elif not a.target:
            raise Stop("укажите --target либо --record с --change: тогда цель берётся из процедуры сервиса")
        r = merged(a.root, a.merge, a.commit, a.target) if a.cmd == "merged" else check(a.root, a.target, a.commit)
        if a.record:
            ev = record(a.record, a.change, a.service, r)
    except Stop as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 2
    against = f"{a.target} в момент слияния {r['merge_commit'][:12]}" if a.cmd == "merged" else a.target
    print(f"target_drift: {r['head'][:12]} против {against} ({r['target_sha'][:12]}): впереди {len(r['ahead'])} коммитов, "
          f"общих файлов {len(r['overlap'])}, конфликтов {len(r['conflicts'])}"
          + (f", непроверенных файлов {len(r['unverified'])}" if a.cmd == "merged" else "") + f" — {r['outcome']}")
    for line in r["ahead"][:AHEAD_SHOWN]:
        print(f"  + {line}")
    if len(r["ahead"]) > AHEAD_SHOWN:
        print(f"  … и ещё {len(r['ahead']) - AHEAD_SHOWN}")
    for f in r["conflicts"]:
        print(f"  конфликт: {f}")
    for f in r["overlap"]:
        print(f"  общий файл: {f}")
    for f in r.get("unverified") or []:
        print(f"  не проверен: {f}")
    if r["outcome"] == "fail" and a.cmd == "check":
        print("STOP: целевая ветка изменила файлы change после проверки: слейте её в ветку change, разберите "
              "пересечение и пройдите проверку заново")
    elif r["outcome"] == "fail":
        print("STOP: влита не та версия, что проверена: цель к моменту слияния задела файлы change либо в слияние попал "
              "непроверенный код. Проверка заново на результате слияния (Dev, Verifier) либо личное решение TL: "
              "transition record <knowledge> <id> --kind verdict --gate target-drift --actor tl:<логин> --human "
              f"--stage in-test --outcome pass --ref merge_commit={r['merge_commit']} [--ref service=<сервис>] --ref decision_ref=<заметка>")
    if a.record:
        print(f"записано: {ev['event_id']}")
    return 0 if r["outcome"] == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
