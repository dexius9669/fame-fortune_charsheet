#!/usr/bin/env python3
"""Ослабление планки в diff: правка проходит проверки потому, что сами проверки стали слабее.

    floor_guard.py check <репозиторий сервиса> --base <целевая ветка> [--head HEAD]
                         [--record <knowledge> --change <id> [--service SVC]] [--json]

Смотрит diff от общего предка с целевой веткой до проверяемого коммита и ищет то, чего трассировка не видит:
тест с тегом AC зелёный, но рядом отключён сосед, подавлено замечание линтера или снижен порог.

Блокирующие находки (outcome fail):
  suppression      новых подавлений проверок больше, чем удалено: @Suppress, //nolint, NOSONAR, # noqa, eslint-disable …
  disabled-test    отключённый тест: @Disabled, @Ignore, t.Skip, it.skip, pytest.mark.skip …
  removed-test     тестов в diff стало меньше: удалено больше, чем добавлено
  stub             заглушка в продуктовом коде: TODO(), NotImplementedError, panic("not implemented")
  lowered-floor    снижен порог или расширено исключение в конфигурации проверок: минимум покрытия, maxIssues,
                   `active: false`, новая запись в baseline линтера
Справочные (в отчёт, на исход не влияют):
  fewer-asserts    в изменённом файле теста проверок стало меньше

Гейт — растяжка, а не доказательство: тест, заменённый другим тестом, он не заметит, а честный перенос
подавления из файла в файл покажет как находку. Каждую блокирующую находку разбирает Verifier: либо правка
возвращается автору, либо оформляется ADR `verifier-finding`, и решение принимает человек. `transition record`
не запишет вердикт verifier `pass`, пока на проверяемом SHA нет записи гейта: `pass` либо `fail` вместе с
`--ref floor_accepted=<id ADR verifier-finding>`.

Код выхода: 0 — блокирующих находок нет, 1 — есть, 3 — гейт не выполнился (unknown).
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change, anchor  # noqa: E402

GATE = "floor-guard"
BLOCKING = ("suppression", "disabled-test", "removed-test", "stub", "lowered-floor")
TEST_PATH = re.compile(r"(^|/)(test|tests|strongTest|integrationTest|testFixtures|__tests__)/|_test\.go$|(^|/)test_[^/]+\.py$|_test\.py$|\.(test|spec)\.[jt]sx?$")
CONFIG_PATH = re.compile(r"(^|/)(detekt[^/]*\.ya?ml|\.golangci\.ya?ml|build\.gradle(\.kts)?|jacoco[^/]*|sonar-project\.properties|"
                         r"pytest\.ini|setup\.cfg|\.coveragerc|pyproject\.toml|\.eslintrc[^/]*|[^/]*baseline[^/]*\.(xml|json|ya?ml))$")
SUPPRESS = [re.compile(p) for p in (r"@(file:)?Suppress(Warnings)?\b", r"//\s*nolint\b", r"\bNOSONAR\b", r"#\s*noqa\b", r"#\s*type:\s*ignore",
                                     r"#\s*nosec\b", r"eslint-disable", r"@ts-(ignore|nocheck)", r"detekt:disable")]
DISABLED = re.compile(r"@(Disabled|Ignore)\b|\bt\.Skip(Now|f)?\(|\b(it|test|describe)\.skip\(|\bx(it|describe)\(|pytest\.mark\.skip|@unittest\.skip|assumeTrue\(\s*false")
TEST_DECL = re.compile(r"^\s*@(Test|ParameterizedTest|RepeatedTest|TestFactory)\b|^func Test\w*\(|^\s*def test_\w+\(|^\s*(it|test)\(")
ASSERT = re.compile(r"\b(assert\w*|expect\w*|verify\w*|require\.\w+|should\w*|check\w*)\s*[(.{]")
STUB = re.compile(r"\bTODO\(|NotImplementedError|panic\(\"not implemented|UnsupportedOperationException\(\"(not implemented|TODO)", re.I)
NUMBER = re.compile(r"^(?P<key>.*?[A-Za-z_][\w.\- ]*?)\s*[:=]\s*(?P<n>\d+(\.\d+)?)\s*[,;]?\s*(#.*|//.*)?$")
# «threshold» сам по себе направление не задаёт: у detekt меньший порог строже, у покрытия — слабее.
MIN_KEY = re.compile(r"min|coverage|mutation|ratio", re.I)
MAX_KEY = re.compile(r"max|allowed|tolerat", re.I)


class Stop(Exception):
    pass


def git(repo: Path, *args: str) -> str:
    r = subprocess.run(["git", "-C", str(repo), "-c", "core.quotepath=off", *args], capture_output=True, text=True)
    if r.returncode:
        raise Stop(f"git {' '.join(args[:3])}: {r.stderr.strip()[:200]}")
    return r.stdout


def parse_diff(text: str) -> dict[str, dict]:
    """Файл → добавленные [(номер строки, текст)], удалённые [текст] и признак удаления файла."""
    files: dict[str, dict] = {}
    cur, old_path, line_no = None, None, 0
    for line in text.splitlines():
        if line.startswith("--- "):
            old_path = line[6:] if line.startswith("--- a/") else None
        elif line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else old_path
            cur = files.setdefault(path, {"added": [], "removed": [], "deleted": line.startswith("+++ /dev/null")}) if path else None
        elif line.startswith("@@"):
            m = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)", line)
            line_no = int(m.group(1)) if m else 0
        elif cur is not None and line.startswith("+"):
            cur["added"].append((line_no, line[1:]))
            line_no += 1
        elif cur is not None and line.startswith("-"):
            cur["removed"].append(line[1:])
    return files


def findings(files: dict[str, dict]) -> list[dict]:
    out: list[dict] = []
    add = lambda kind, path, line, text: out.append({"kind": kind, "file": path, "line": line, "text": text.strip()[:160]})  # noqa: E731
    tests_added = tests_removed = 0
    removed_in: list[tuple[str, int]] = []
    for path, f in sorted(files.items()):
        added, removed = f["added"], f["removed"]
        is_test, is_config = bool(TEST_PATH.search(path)), bool(CONFIG_PATH.search(path))
        for rx in SUPPRESS:
            new = [(n, t) for n, t in added if rx.search(t)]
            if len(new) > sum(1 for t in removed if rx.search(t)):
                add("suppression", path, new[0][0], new[0][1])
        for n, t in added:
            if DISABLED.search(t) and not any(DISABLED.search(r) and r.strip() == t.strip() for r in removed):
                add("disabled-test", path, n, t)
            if not is_test and not is_config and STUB.search(t):
                add("stub", path, n, t)
        if is_test:
            a, r = sum(1 for _, t in added if TEST_DECL.search(t)), sum(1 for t in removed if TEST_DECL.search(t))
            tests_added, tests_removed = tests_added + a, tests_removed + r
            if r > a:
                removed_in.append((path, r - a))
            if not f["deleted"]:
                less = sum(1 for t in removed if ASSERT.search(t)) - sum(1 for _, t in added if ASSERT.search(t))
                if less > 0:
                    add("fewer-asserts", path, added[0][0] if added else 0, f"проверок стало меньше на {less}")
        if is_config:
            old_numbers = {m["key"].strip(): float(m["n"]) for m in (NUMBER.match(t) for t in removed) if m}
            for n, t in added:
                m = NUMBER.match(t)
                key = m["key"].strip() if m else None
                if key in old_numbers and float(m["n"]) != old_numbers[key]:
                    was, now = old_numbers[key], float(m["n"])
                    if (MIN_KEY.search(key) and now < was) or (MAX_KEY.search(key) and not MIN_KEY.search(key) and now > was):
                        add("lowered-floor", path, n, f"{key}: {was:g} → {now:g}")
                if re.search(r"\bactive:\s*false\b", t) and not any(r.strip() == t.strip() for r in removed):
                    add("lowered-floor", path, n, t)
            if "baseline" in path.rsplit("/", 1)[-1].lower() and len(added) > len(removed):
                add("lowered-floor", path, added[0][0], f"исключений в baseline стало больше на {len(added) - len(removed)}")
    if tests_removed > tests_added:  # перенос теста между файлами находкой не считается: сравнивается сумма по diff
        for path, n in removed_in:
            add("removed-test", path, 0, f"тестов стало меньше на {n} (по diff: удалено {tests_removed}, добавлено {tests_added})")
    return out


def check(repo: Path, base: str, head: str = "HEAD") -> dict:
    head_sha = git(repo, "rev-parse", head).strip()
    merge_base = git(repo, "merge-base", base, head).strip()
    found = findings(parse_diff(git(repo, "diff", "--no-color", "--unified=0", "-M", merge_base, head_sha)))
    blocking = [f for f in found if f["kind"] in BLOCKING]
    return {"outcome": "fail" if blocking else "pass", "head": head_sha, "base": base, "merge_base": merge_base,
            "findings": found, "blocking": len(blocking)}


def record(ch: Change, result: dict, service: str | None) -> dict:
    if not ch.exists():
        raise Stop(f"нет {ch.spec_path}")
    services = ch.spec().get("services") or []
    if service and service not in services:
        raise Stop(f"сервис {service} не из services спеки: {', '.join(services)}")
    if len(services) > 1 and not service:
        raise Stop(f"change нескольких сервисов: укажите --service <{'|'.join(services)}>")
    kinds = sorted({f["kind"] for f in result["findings"]})
    refs = {"base": result["base"], "merge_base": result["merge_base"][:12], "blocking": result["blocking"],
            "service": service if len(services) > 1 else None,
            "findings": [f"{f['kind']}:{f['file']}:{f['line']}" for f in result["findings"]][:30] or None, "kinds": kinds or None}
    return ch.append_event({"event_id": ch.next_event_id("gate-result"), "kind": "gate-result", "gate_id": GATE, "outcome": result["outcome"],
                            "actor": {"role": "system", "agent": True},
                            "refs": {k: v for k, v in refs.items() if v is not None},
                            "hashes": {"spec_sha256": ch.spec_sha256(), "producer_commit": result["head"]}, "source": "gates/floor_guard"})


def errors(ch: Change, commit: str | None, since: int, service: str | None, refs: dict | None) -> list[str]:
    """Чего не хватает до вердикта verifier pass: запись гейта на том же SHA; fail — только с ADR verifier-finding."""
    if not commit:
        return []
    own = [e for e in ch.events_since(since) if e.get("kind") == "gate-result" and e.get("gate_id") == GATE
           and e.get("source") == "gates/floor_guard"  # запись через transition record результатом гейта не считается
           and _same((e.get("hashes") or {}).get("producer_commit"), commit)
           and (service is None or (e.get("refs") or {}).get("service") == service)]
    svc = f" --service {service}" if service else ""
    if not own:
        return [f"нет записи гейта {GATE} на {commit[:12]}: bash .sdlc/gates/run floor_guard check <репозиторий> --base <целевая ветка> "
                f"--record <knowledge> --change {ch.id}{svc}"]
    last = own[-1]
    if last.get("outcome") == "pass":
        return []
    if last.get("outcome") != "fail":
        return [f"последний результат {GATE}: {last.get('outcome')} — гейт не выполнился, запустите заново"]
    adr = (refs or {}).get("floor_accepted")
    found = ", ".join((last.get("refs") or {}).get("findings") or [])[:300]
    if not adr:
        return [f"{GATE} нашёл ослабление планки ({found}): верните правку автору либо оформите ADR verifier-finding и укажите "
                "--ref floor_accepted=<id ADR> — решение примет человек"]
    known = {d.get("id"): d for d in ch.decisions()}
    if adr not in known or known[adr].get("kind") != "verifier-finding":
        return [f"floor_accepted={adr}: нет такого ADR с kind: verifier-finding"]
    return []


def _same(a: str | None, b: str | None) -> bool:
    return bool(a and b and (a.startswith(b) or b.startswith(a)))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("check")
    p.add_argument("repo", type=Path)
    p.add_argument("--base", help="целевая ветка, например origin/dev; с --record берётся из процедуры сервиса")
    p.add_argument("--head", default="HEAD")
    p.add_argument("--record", type=Path, metavar="KNOWLEDGE")
    p.add_argument("--change")
    p.add_argument("--service")
    p.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    try:
        if bool(a.record) != bool(a.change):
            raise Stop("--record и --change указываются вместе")
        if a.record:
            # База сравнения для записи — целевая ветка из процедуры сервиса: с --base HEAD diff был пуст, и ветка с
            # отключённым тестом получала pass (ревью 18.11.2026, H9).
            ch = Change(a.record, a.change)
            if not ch.exists():
                raise Stop(f"нет {ch.spec_path}")
            try:
                base = anchor(a.record, ch.anchor_service(a.service), "target")
            except ValueError as e:
                raise Stop(str(e)) from None
            if a.base and a.base != base:
                raise Stop(f"--base {a.base}: с --record базу задаёт процедура сервиса — {base}")
            a.base = base
        elif not a.base:
            raise Stop("укажите --base либо --record с --change: тогда база берётся из процедуры сервиса")
        result = check(a.repo, a.base, a.head)
        if a.record and result["merge_base"] == result["head"]:
            raise Stop(f"проверяемый коммит {result['head'][:12]} уже в {a.base}: diff пуст, проверять нечего — укажите голову ветки change")
        ev = record(Change(a.record, a.change), result, a.service) if a.record else None
    except Stop as s:
        print(f"STOP: {s}\n{GATE}: unknown")
        return 3
    if a.json:
        print(json.dumps(result, ensure_ascii=False, indent=1))
    else:
        for f in result["findings"]:
            mark = "БЛОК" if f["kind"] in BLOCKING else "инфо"
            print(f" - {mark} {f['kind']}: {f['file']}:{f['line']}: {f['text']}")
        print(f"{GATE}: {result['head'][:12]} против {result['base']} ({result['merge_base'][:12]}): блокирующих находок {result['blocking']}, "
              f"всего {len(result['findings'])} — {result['outcome']}" + (f" ({ev['event_id']})" if ev else ""))
    return 0 if result["outcome"] == "pass" else 1


if __name__ == "__main__":
    sys.exit(main())
