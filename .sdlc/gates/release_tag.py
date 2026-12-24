#!/usr/bin/env python3
"""Тег релиза содержит влитый change и снят с ветки, из которой собирают прод.

    release_tag.py check ROOT --tag TAG --merge SHA [--manifest SHA] [--config catalog/release/<сервис>.yaml | --branch REF]
    release_tag.py check ROOT --tag TAG --config catalog/release/<сервис>.yaml --record KNOWLEDGE --change ID
                         [--service SVC] [--merge SHA] [--manifest SHA]

Прод собирают не из целевой ветки change. В legal-products и legal-accounts MR вливают в dev, ветку-посредник
dev-migration переносят на dev и режут от неё релизную ветку для stage, а после тестов dev вливают в master и ставят
тег `vX.Y.Z` на коммит «Merge branch 'dev' into 'master'» — из него собирают прод. Коммиты dev-migration и релизных
веток stage после переноса — другие, в прод они не идут. Решение TL о released без сверки с тегом принимало выпуск,
в котором change могло не оказаться: dev ещё не влит в master или тег снят раньше.

Гейт (сделайте `git fetch --tags` в репозитории сервиса):
- тег есть;
- коммит слияния change — предок коммита тега. По умолчанию берётся из записи `target_drift merged` по сервису,
  та же запись, что пропустила change в in-release;
- коммит тега — в истории ветки релиза: `release_from` процедуры сервиса (`--config`), иначе master. Тег, снятый
  с dev, dev-migration или релизной ветки stage, не проходит;
- сборка сервиса, проверенная QA-auto, — предок коммита тега. Берётся из последнего вердикта qa-auto по сервису
  (`manifest`, у change одного сервиса — `producer_commit`). Иначе в прод едет не то, что проверяли: в proul-898 QA
  проверил релизную ветку legal-accounts от dev-migration (dev и ещё 28 коммитов миграции), а прод собирают из master
  без них. Коммиты, влитые в тег после проверки (чужие задачи), гейт не проваливают — он их считает и печатает.
fail подсказывает причину: коммит слияния ещё не в ветке релиза — dev не влит после тестов; в ветке, но не в теге —
тег старше вливания; сборка QA не в теге — повторите QA-auto на сборке из тега (новый вердикт с manifest на коммите
тега) или TL принимает разницу.

Вердикт change нескольких сервисов, записанный до ядра 4.14.0, сборки по сервисам не называет: тогда `--manifest`
обязателен и должен совпасть с одним из SHA этого вердикта (producer_commit или значение refs), а не с произвольным.

Переход в released требует по каждому сервису запись pass на том же коммите слияния, снятую после входа в in-release.
fail принимает только TL личным решением (`--gate release-tag`): например, change перенесли в master cherry-pick
и SHA другой. Если сборка QA не в теге, решение TL называет её: `--ref manifest_commit=<SHA>`.

Запись (`--record`) берёт ветку релиза только из процедуры сервиса: `--config` обязателен, `--branch` не принимается,
`service` процедуры совпадает с сервисом change. Иначе тег с dev проходил при `--branch origin/dev` (ревью 15.11.2026).
`--branch` остаётся для пробного запуска без записи.

Коды выхода: 0 — pass, 1 — fail, 2 — неверный вход.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change, anchor, release_procedure  # noqa: E402
from target_drift import git, is_ancestor  # noqa: E402
from traceability import Stop  # noqa: E402
from transition import _same_commit, effective_qa, manifest_of  # noqa: E402

GATE = "release-tag"


def commit_of(root: Path, ref: str, what: str) -> str:
    r = git(root, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}", ok=(0, 1))
    if r.returncode:
        raise Stop(f"{what} {ref} не найден в {root}: git fetch --tags и проверьте имя")
    return r.stdout.strip()


def count(root: Path, rng: str) -> int:
    return int(git(root, "rev-list", "--count", rng).stdout.strip() or 0)


def check(root: Path, tag: str, merge: str, branch: str, manifest: str | None = None) -> dict:
    tag_sha = commit_of(root, tag, "тег")
    merge_sha = commit_of(root, merge, "коммит слияния")
    branch_sha = commit_of(root, branch, "ветка релиза")
    manifest_sha = commit_of(root, manifest, "сборка, проверенная QA,") if manifest else None
    in_tag = is_ancestor(root, merge_sha, tag_sha)
    on_branch = is_ancestor(root, tag_sha, branch_sha)
    problems = []
    if not in_tag:
        if is_ancestor(root, merge_sha, branch_sha):
            problems.append(f"коммит слияния {merge_sha[:12]} уже в {branch}, но не в {tag}: тег снят раньше вливания, "
                            "change поедет со следующим тегом")
        else:
            problems.append(f"коммит слияния {merge_sha[:12]} не в {branch}: целевая ветка (dev) ещё не влита в ветку релиза "
                            "после тестов либо change перенесли с другим SHA (cherry-pick, rebase)")
    if not on_branch:
        problems.append(f"тег {tag} ({tag_sha[:12]}) не из {branch}: снят с другой ветки (dev, dev-migration, релизная "
                        "ветка stage) — прод из него не собирают")
    r = {"tag": tag, "tag_sha": tag_sha, "merge_commit": merge_sha, "branch": branch, "branch_sha": branch_sha}
    if manifest_sha:
        r["manifest_commit"] = manifest_sha
        # Схема события не принимает логических значений в refs: «сборка в теге» — ноль её коммитов вне тега.
        r["manifest_dropped"] = dropped = 0 if is_ancestor(root, manifest_sha, tag_sha) else count(root, f"{tag_sha}..{manifest_sha}")
        r["commits_after_manifest"] = count(root, f"{manifest_sha}..{tag_sha}")
        if dropped:
            problems.append(f"сборка, проверенная QA, {manifest_sha[:12]} не в теге {tag}: {dropped} её коммитов в прод не идут "
                            "(например, релизная ветка stage от dev-migration) — прод соберут из кода, которого QA не проверял. "
                            "Повторите QA-auto на сборке из тега (вердикт с --ref manifest=<сервис>@<коммит тега>) либо личное "
                            f"решение TL с --ref manifest_commit={manifest_sha}")
    return {**r, "problems": problems, "outcome": "fail" if problems else "pass"}


def validated(ch: Change, service: str | None, given: str | None) -> tuple[str, str]:
    """Сборка сервиса, проверенная QA-auto: SHA и событие вердикта.

    Последний вердикт qa-auto, относящийся к сервису: manifest называет сервис, у change одного сервиса — любой.
    Вердикт нескольких сервисов без manifest (до 4.14.0, proul-898) сервисы не различает: --manifest обязателен и должен
    быть одним из SHA этого вердикта. Не pass — STOP: выпуск без действующей проверки QA не сверяют.
    """
    services = ch.spec().get("services") or []
    svc = service or (services[0] if len(services) == 1 else None)
    multi = len(services) > 1
    # Действующий вердикт, а не последний в журнале: в in-release это вердикт, по которому вошли в стадию, либо более
    # поздний pass с личной подписью QA (transition.effective_qa).
    e, problems = effective_qa(ch, svc)
    if problems or not e:
        raise Stop("; ".join(problems or ["нет вердикта qa-auto"]) + ": проверенную QA сборку не с чем сверить")
    m = manifest_of(e.get("refs"))
    sha = m.get(svc) or (None if multi else (e.get("hashes") or {}).get("producer_commit"))
    if sha:
        if given and not _same_commit(given, sha):
            raise Stop(f"--manifest {given[:12]} не совпадает со сборкой в вердикте {e.get('event_id')}: {sha[:12]}")
        return sha, e["event_id"]
    known = [(e.get("hashes") or {}).get("producer_commit")] + [str(v) for v in (e.get("refs") or {}).values()]
    known = [k for k in known if k and len(k) >= 7 and all(c in "0123456789abcdef" for c in k)]
    if not given:
        raise Stop(f"вердикт {e.get('event_id')} записан до ядра 4.14.0 и не называет сборку по сервисам: укажите --manifest "
                   f"<SHA сборки {svc}> — один из SHA вердикта: {', '.join(k[:12] for k in known) or 'нет'}")
    if not any(_same_commit(given, k) for k in known):
        raise Stop(f"--manifest {given[:12]} нет в вердикте {e.get('event_id')}: допустимы {', '.join(k[:12] for k in known) or 'нет'}")
    return given, e["event_id"]


def merge_from_record(ch: Change, service: str | None) -> str:
    """Коммит слияния из последней записи target_drift merged по сервису."""
    for e in reversed(ch.events()):
        refs = e.get("refs") or {}
        if (e.get("kind") == "gate-result" and e.get("gate_id") == "target-drift" and e.get("source") == "gates/target_drift"
                and refs.get("merge_commit")
                and (service is None or refs.get("service") == service)):
            return refs["merge_commit"]
    raise Stop("нет записи target_drift merged с коммитом слияния" + (f" по сервису {service}" if service else "")
               + ": укажите --merge или сначала запишите target_drift merged")


def open_change(knowledge: Path, change: str, service: str | None) -> Change:
    ch = Change(knowledge, change)
    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    services = ch.spec().get("services") or []
    if service and service not in services:
        raise Stop(f"сервис {service} не из services спеки: {', '.join(services)}")
    if len(services) > 1 and not service:
        raise Stop("change нескольких сервисов: укажите --service")
    return ch


def record(ch: Change, service: str | None, r: dict) -> dict:
    refs = {"tag": r["tag"], "tag_commit": r["tag_sha"], "merge_commit": r["merge_commit"], "branch": r["branch"],
            "branch_sha": r["branch_sha"]}
    for k in ("manifest_commit", "manifest_verdict", "manifest_dropped", "commits_after_manifest"):
        if k in r:
            refs[k] = r[k]
    if r["problems"]:
        refs["problems"] = r["problems"]
    if service:
        refs["service"] = service
    return ch.append_event({"event_id": ch.next_event_id("gate-result"), "kind": "gate-result", "gate_id": GATE,
                            "outcome": r["outcome"], "actor": {"role": "system", "agent": True}, "refs": refs,
                            "hashes": {"spec_sha256": ch.spec_sha256(), "producer_commit": r["tag_sha"]},
                            "source": "gates/release_tag"})


def procedure(config: Path) -> dict:
    import yaml
    try:
        cfg = yaml.safe_load(config.read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError) as e:
        raise Stop(f"процедура сервиса не прочитана: {e}") from None
    if not isinstance(cfg, dict):
        raise Stop(f"{config}: ожидается словарь с ключами service, release_from")
    return cfg


def release_branch(config: Path | None, branch: str | None, remote: str) -> str:
    if branch:
        return branch
    name = (procedure(config).get("release_from") if config else None) or "master"
    return f"{remote}/{name}"


def recorded_branch(config: Path | None, branch: str | None, remote: str, ch: Change, service: str | None) -> str:
    """Ветка релиза для записи: только из процедуры сервиса этого change."""
    if branch or remote != "origin":
        raise Stop("--branch и --remote с --record не принимаются: ветку релиза задаёт release_from процедуры сервиса "
                   "(--config), удалённый репозиторий — её ключ remote (по умолчанию origin)")
    # Процедура — только из каталога репозитория знаний: произвольный файл с release_from: dev пропускал тег с dev
    # (ревью 18.11.2026, H8). --config допустим, если указывает на тот же файл.
    try:
        svc = ch.anchor_service(service)
        path, _ = release_procedure(ch.knowledge, svc)
        if config and config.resolve() != path:
            raise Stop(f"--config {config}: с --record процедура берётся из каталога знаний — {path}")
        return anchor(ch.knowledge, svc, "release_from", "master")
    except ValueError as e:
        raise Stop(str(e)) from None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("check", help="тег релиза содержит коммит слияния change и снят с ветки релиза")
    p.add_argument("root", type=Path, help="репозиторий сервиса")
    p.add_argument("--tag", required=True, help="тег релиза, например v1.31.0")
    p.add_argument("--merge", help="коммит слияния change; по умолчанию из записи target_drift merged")
    p.add_argument("--manifest", help="сборка, проверенная QA; с --record по умолчанию из вердикта qa-auto")
    p.add_argument("--config", type=Path, help="catalog/release/<сервис>.yaml: ключ release_from")
    p.add_argument("--branch", help="ветка релиза явно, например origin/master")
    p.add_argument("--remote", default="origin")
    p.add_argument("--record", type=Path, metavar="KNOWLEDGE")
    p.add_argument("--change")
    p.add_argument("--service")
    a = ap.parse_args(argv)
    if a.record and not a.change:
        print("STOP: --record требует --change", file=sys.stderr)
        return 2
    try:
        ch = open_change(a.record, a.change, a.service) if a.record else None
        if not a.merge and ch is None:
            raise Stop("укажите --merge или --record с --change: коммит слияния берётся из записи target_drift merged")
        merge = a.merge or merge_from_record(ch, a.service)
        branch = (recorded_branch(a.config, a.branch, a.remote, ch, a.service) if ch
                  else release_branch(a.config, a.branch, a.remote))
        manifest, verdict = validated(ch, a.service, a.manifest) if ch else (a.manifest, None)
        r = check(a.root, a.tag, merge, branch, manifest)
        if verdict:
            r["manifest_verdict"] = verdict
        ev = record(ch, a.service, r) if ch else None
    except Stop as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 2
    print(f"release_tag: {r['tag']} ({r['tag_sha'][:12]}) против слияния {r['merge_commit'][:12]}, ветка релиза "
          f"{r['branch']} — {r['outcome']}")
    if r.get("manifest_commit"):
        print(f"  сборка QA {r['manifest_commit'][:12]}" + (f" ({r['manifest_verdict']})" if r.get("manifest_verdict") else "")
              + (f": в теге, после неё влито коммитов: {r['commits_after_manifest']}" if not r["manifest_dropped"] else ": не в теге"))
    for line in r["problems"]:
        print(f"  {line}")
    if r["problems"]:
        print("STOP: в этом теге change нет или тег не из ветки релиза. Дождитесь тега с вливанием либо личное решение TL: "
              "transition record <knowledge> <id> --kind verdict --gate release-tag --actor tl:<логин> --human "
              f"--stage in-release --ref tag={r['tag']} --ref merge_commit={r['merge_commit']} "
              + (f"--ref manifest_commit={r['manifest_commit']} " if r.get("manifest_dropped") else "")
              + "[--ref service=<сервис>] "
              "--ref decision_ref=<заметка>")
    if ev:
        print(f"записано: {ev['event_id']}")
    return 0 if r["outcome"] == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
