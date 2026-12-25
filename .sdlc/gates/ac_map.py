#!/usr/bin/env python3
"""Карта «AC → тест»: по каждому AC среза — строка теста, которая вызывает условие «когда», и строки проверок «тогда».

    ac_map.py draft <репозиторий сервиса> --slice <id>/<phase> --out <карта.yaml> [--tests DIR ...]
    ac_map.py check <репозиторий сервиса> --slice <id>/<phase> --map <карта.yaml> --commit SHA [--tests DIR ...]
                    [--record <knowledge> [--service SVC]] [--json]

Трассировка засчитывает AC, если тест с его тегом выполнился и прошёл. Тег на тесте соседнего сценария с похожим
исходом она тоже засчитывает: на proul-898 так прошли отказ ЦФТ, подтверждённый тестом отказа антифрода, и отказ
ДРЦ, подтверждённый тестом истёкшего срока. Текстовое правило «сверь условие» роль на реальном коде не выполнила:
написала, что тесты воспроизводят «когда» своих AC, не назвав ни одной строки.

`draft` пишет заготовку карты: для каждого AC — условие «когда», части «тогда», тесты с тегом (файл, имя, строки
тела) и сигналы — идентификаторы из текста AC (REJECTED, RESERVE_FAILED, ReserveFailedAccountEvent), которые
ожидаются в коде теста. Verifier заполняет по каждому AC:

    test: <файл>::<имя теста>     один из тестов заготовки
    trigger: 212                  строка тела теста, которая создаёт условие «когда»: заглушка, ответ, сигнал
    how: '<чем эта строка вызывает условие AC>'
    then_lines: {0: [231], 1: [240, 241]}   номер части «тогда» → строки тела теста с её проверкой
    result: matches | other-scenario | partial | no-test
    note: '<для всего, кроме matches: что именно не совпало>'
    signals_note: {REJECTED: '<почему идентификатора нет в строках>'}
    same_trigger_as: '@ac-…'      только если два AC с разным текстом «когда» вызываются одной строкой

`check` сверяет карту с кодом на проверяемом SHA и печатает рядом с каждым AC код указанных строк. Ошибки карты:
нет AC среза или лишний AC; тест не из тестов с этим тегом; строка вне тела теста; часть «тогда» без строки;
сигнал AC не найден в строках и не объяснён; одна строка вызывает два AC с разным условием «когда» без
`same_trigger_as`. Карта с ошибками не записывается. Полная карта пишет gate-result `verifier-ac-map`: pass — все AC
`matches`, иначе fail со списком. Копия карты сохраняется в notes/verifier-ac-map/ change без перезаписи: имя
<сервис>-<коммит> занимает первая карта, другая карта того же коммита — имя с суффиксом полного SHA-256 артефакта,
повтор тех же байтов нового файла не создаёт. Копия публикуется целиком (link временного файла): пустого или
частичного имени другие вызовы не видят, чужой файл не заменяется. Вердикт, хэш и архивируемая копия относятся
к одному снимку входа: карта читается один раз, повторного чтения перед записью нет.

Гейт не понимает смысла кода: он заставляет назвать строку и показывает её рядом с условием AC. Совпадает ли
заглушка антифрода с «отказом ЦФТ», решает Verifier, и его ответ остаётся в журнале. `transition record` не запишет
вердикт verifier `pass` без записи гейта на том же SHA: `pass` либо `fail` вместе с `--ref ac_map_accepted=<id ADR
verifier-finding>`.

Код выхода: 0 — карта полная и все AC matches; 1 — есть AC не matches; 2 — карта с ошибками или неверный вход.
"""
from __future__ import annotations

import argparse
import ast
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import yaml

sys.path.insert(0, str(Path(__file__).resolve().parent))
from changelib import Change, sha256_bytes  # noqa: E402
from slice import verify  # noqa: E402
from testbind import DECL, TestRef, _blank  # noqa: E402
from traceability import TEST_DIRS, scan_tests, slice_services  # noqa: E402

GATE = "verifier-ac-map"
RESULTS = ("matches", "other-scenario", "partial", "no-test")
SIGNAL = re.compile(r"(?<![\w.-])(?:[a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+|[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|[A-Z]{3,}[0-9]*|[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)+)(?![\w-])")
IDENT = re.compile(r"[A-Za-z][A-Za-z0-9_]*")
SUBORDINATE = re.compile(r"(?:что|чтобы|который|которая|которое|которые|как|где|когда|если|причём|хотя|но)\b", re.I)
NOT_SIGNALS = {"API", "REST", "HTTP", "JSON", "SQL", "UUID", "DTO", "TBD", "TODO"}


class Stop(Exception):
    pass


# --- тела тестов ----------------------------------------------------------------------------------------------------

def _close_brace(code: str, start: int) -> int:
    """Позиция парной закрывающей скобки; строковые литералы пропускаются (комментарии уже вымараны)."""
    depth, i, n = 0, start, len(code)
    while i < n:
        if code.startswith('"""', i):
            end = code.find('"""', i + 3)
            i = n if end == -1 else end + 3
            continue
        ch = code[i]
        if ch in "\"'":
            j = i + 1
            while j < n and code[j] != ch and code[j] != "\n":
                j += 2 if code[j] == "\\" else 1
            i = j + 1
            continue
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return i
        i += 1
    return n - 1


def test_ranges(path: Path, text: str) -> dict[str, tuple[int, int]]:
    """Имя теста (и @DisplayName) → строки тела, от объявления до закрывающей скобки, нумерация с 1."""
    out: dict[str, tuple[int, int]] = {}
    line = lambda pos: text.count("\n", 0, pos) + 1  # noqa: E731
    if path.suffix == ".py":
        try:
            tree = ast.parse(text)
        except SyntaxError:
            return {}
        for n in ast.walk(tree):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name.startswith("test"):
                out[n.name] = (n.lineno, n.end_lineno or n.lineno)
        return out
    if path.suffix == ".feature":
        lines = text.splitlines()
        heads = [(i, m.group(1).strip()) for i, s in enumerate(lines)
                 if (m := re.match(r"\s*(?:Scenario Outline|Scenario|Сценарий|Структура сценария)\s*:\s*(.+)", s))]
        for k, (i, name) in enumerate(heads):
            end = heads[k + 1][0] if k + 1 < len(heads) else len(lines)
            while end - 1 > i and (not lines[end - 1].strip() or lines[end - 1].strip().startswith("@")):
                end -= 1
            out[name] = (i + 1, end)
        return out
    code, _ = _blank(text, path.suffix)
    for m in DECL.finditer(code):
        name = next(g for g in m.groups() if g).strip("`")
        body = code.find("{", m.end())
        if body == -1:
            continue
        end = _close_brace(code, body)
        span = (line(m.start()), line(end))
        out.setdefault(name, span)
        head = code[max(0, m.start() - 600):m.start()]
        for display in re.findall(r'@DisplayName\s*\(\s*"((?:[^"\\]|\\.)*)"', re.split(r"[{};]", head)[-1]):
            out.setdefault(display, span)
    return out


# --- срез и заготовка -----------------------------------------------------------------------------------------------

def slice_acs(root: Path, key: str) -> list[dict]:
    damaged = verify(root, [key])
    if damaged:
        raise Stop("срез повреждён: " + "; ".join(damaged))
    spec = yaml.safe_load((root / ".spec" / key / "spec.yaml").read_text(encoding="utf-8")) or {}
    out = []
    for story in spec.get("stories") or []:
        for ac in story.get("acceptance") or []:
            out.append({"tag": ac["tag"], "story": story.get("id"), "given": ac.get("given", ""), "when": ac.get("when", ""),
                        "then": ac.get("then", "")})
    if not out:
        raise Stop(f"в срезе {key} нет AC")
    return out


def then_parts(text: str) -> list[str]:
    """Утверждения «тогда»: части через запятую или точку с запятой; запятая внутри скобок не делит."""
    parts, depth, cur = [], 0, ""
    for ch in text:
        depth += ch in "([{"
        depth -= ch in ")]}"
        if ch in ",;" and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    out: list[str] = []
    for part in (p.strip() for p in parts if p.strip()):
        if out and SUBORDINATE.match(part):
            out[-1] += ", " + part
        else:
            out.append(part)
    return out


def signals(text: str) -> list[str]:
    seen: list[str] = []
    for m in SIGNAL.findall(text or ""):
        if m not in NOT_SIGNALS and m not in seen:
            seen.append(m)
    return seen


def _words(ident: str) -> list[str]:
    return [w.lower() for part in ident.split("_") for w in re.findall(r"[A-Z]+(?=[A-Z][a-z]|\d|\b|_|$)|[A-Z]?[a-z0-9]+|[A-Z]+", part) if w]


def signal_in(token: str, code: str) -> bool:
    """Идентификатор AC есть в коде: его слова идут подряд внутри одного идентификатора кода (FAIL не находится в FAILED)."""
    if "." in token:
        return token.lower() in code.lower()
    want = _words(token)
    if not want:
        return False
    for ident in IDENT.findall(code):
        have = _words(ident)
        if any(have[i:i + len(want)] == want for i in range(len(have) - len(want) + 1)):
            return True
    return False


def candidates(root: Path, roots: list[Path], tag: str, hits: dict[str, set[TestRef]], cache: dict) -> list[dict]:
    out = []
    for ref in sorted(hits.get(tag, set()), key=lambda r: (r.file, r.names)):
        p = Path(ref.file)
        if p not in cache:
            cache[p] = test_ranges(p, p.read_text(encoding="utf-8"))
        span = next((cache[p][n] for n in ref.names if n in cache[p]), None)
        rel = str(p.relative_to(root)) if p.is_relative_to(root) else str(p)
        out.append({"file": rel, "test": ref.names[0], "lines": f"{span[0]}-{span[1]}" if span else "?"})
    return out


def draft(root: Path, key: str, roots: list[Path]) -> dict:
    hits, cache = scan_tests(roots), {}
    acs = []
    for ac in slice_acs(root, key):
        parts = then_parts(ac["then"])
        acs.append({**ac, "then_parts": parts,
                    "signals": {"when": signals(ac["when"]), "then": signals(ac["then"])},
                    "candidates": candidates(root, roots, ac["tag"], hits, cache),
                    "test": "", "trigger": None, "how": "", "then_lines": {i: [] for i in range(len(parts))},
                    "result": "", "note": ""})
    return {"slice": key, "commit": head(root), "acs": acs}


def head(root: Path) -> str | None:
    r = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True)
    return r.stdout.strip() if r.returncode == 0 else None


# --- проверка карты -------------------------------------------------------------------------------------------------

def _norm(code: str) -> str:
    return re.sub(r"\s+", " ", code).strip()


def check(root: Path, key: str, mapping: dict, roots: list[Path]) -> dict:
    acs = {a["tag"]: a for a in slice_acs(root, key)}
    hits, cache = scan_tests(roots), {}
    entries = mapping.get("acs") if isinstance(mapping, dict) else None
    if not isinstance(entries, list):
        raise Stop("карта: ожидается словарь с ключом acs — списком AC (заготовка: ac_map.py draft)")
    errors, rows, seen = [], [], set()
    by_tag = {}
    for e in entries:
        if not isinstance(e, dict) or not e.get("tag"):
            errors.append("карта: элемент acs без tag")
            continue
        if e["tag"] in seen:
            errors.append(f"{e['tag']}: записан дважды")
        seen.add(e["tag"])
        by_tag[e["tag"]] = e
    errors += [f"{t}: AC среза нет в карте" for t in acs if t not in by_tag]
    errors += [f"{t}: AC нет в срезе {key}" for t in by_tag if t not in acs]
    triggers: dict[str, list[str]] = {}
    for tag, ac in acs.items():
        e = by_tag.get(tag)
        if e is None:
            continue
        res = e.get("result")
        row = {"tag": tag, "when": ac["when"], "result": res, "test": e.get("test"), "trigger_code": None, "then_code": {}}
        rows.append(row)
        if res not in RESULTS:
            errors.append(f"{tag}: result — один из {', '.join(RESULTS)}")
            continue
        if res != "matches" and not str(e.get("note") or "").strip():
            errors.append(f"{tag}: result {res} требует note — что именно не совпало с AC")
        cands = candidates(root, roots, tag, hits, cache)
        if res == "no-test":
            continue
        test = str(e.get("test") or "")
        file, _, name = test.rpartition("::")
        pick = [c for c in cands if c["test"] == name and (not file or c["file"] == file)] if name else []
        if len(pick) != 1:
            names = ", ".join(f"{c['file']}::{c['test']}" for c in cands) or "тестов с этим тегом нет"
            errors.append(f"{tag}: test {test!r} не из тестов с этим тегом ({names})")
            continue
        c = pick[0]
        path = root / c["file"] if not Path(c["file"]).is_absolute() else Path(c["file"])
        lines = path.read_text(encoding="utf-8").splitlines()
        lo, hi = (int(x) for x in c["lines"].split("-")) if c["lines"] != "?" else (1, len(lines))
        code_at = lambda n: lines[n - 1] if 1 <= n <= len(lines) else ""  # noqa: E731

        def inside(n, what: str) -> bool:
            if not isinstance(n, int) or not lo <= n <= hi:
                errors.append(f"{tag}: {what} {n!r} — не строка тела теста {c['test']} ({lo}-{hi})")
                return False
            return True

        if res != "matches":
            continue
        trig = e.get("trigger")
        if inside(trig, "trigger"):
            row["trigger_code"] = code_at(trig).strip()
            triggers.setdefault(_norm(code_at(trig)), []).append(tag)
        if len(str(e.get("how") or "").strip()) < 10:
            errors.append(f"{tag}: how — чем строка trigger вызывает условие «{ac['when']}», своими словами")
        parts = then_parts(ac["then"])
        given = e.get("then_lines") or {}
        if not isinstance(given, dict):
            errors.append(f"{tag}: then_lines — словарь «номер части then → номера строк», например {{0: [231]}}")
            given = {}
        then_code = []
        for i, part in enumerate(parts):
            nums = given.get(i, given.get(str(i))) or []
            nums = nums if isinstance(nums, list) else [nums]
            if not nums:
                errors.append(f"{tag}: часть «тогда» {i} «{part}» без строки проверки")
            ok = [n for n in nums if inside(n, f"then_lines[{i}]")]
            row["then_code"][i] = [code_at(n).strip() for n in ok]
            then_code += [code_at(n) for n in ok]
        notes = e.get("signals_note") or {}
        if not isinstance(notes, dict):
            errors.append(f"{tag}: signals_note — словарь «идентификатор → почему его нет в строках»")
            notes = {}
        when_code = code_at(trig) if isinstance(trig, int) else ""
        for token in signals(ac["when"]):
            if not signal_in(token, when_code) and not str(notes.get(token) or "").strip():
                errors.append(f"{tag}: в условии «когда» назван {token}, в строке trigger его нет — проверьте, то ли это условие, "
                              f"или объясните в signals_note.{token}")
        for token in signals(ac["then"]):
            if not signal_in(token, "\n".join(then_code)) and not str(notes.get(token) or "").strip():
                errors.append(f"{tag}: в «тогда» назван {token}, в строках then_lines его нет — объясните в signals_note.{token}")
    for code, tags in triggers.items():
        whens = {acs[t]["when"] for t in tags}
        if len(tags) > 1 and len(whens) > 1:
            declared = {t for t in tags if str((by_tag[t].get("same_trigger_as") or "")) in tags}
            if len(declared) < len(tags) - 1:
                errors.append(f"одна строка trigger вызывает AC с разным условием «когда»: {', '.join(tags)} — «{code[:120]}». "
                              "Это соседний сценарий либо одно событие: тогда same_trigger_as и note")
    mismatched = sorted(r["tag"] for r in rows if r["result"] in RESULTS and r["result"] != "matches")
    return {"errors": errors, "rows": rows, "total": len(acs), "mismatched": mismatched,
            "matches": sum(r["result"] == "matches" for r in rows)}


def render(res: dict) -> str:
    out = []
    for r in res["rows"]:
        out.append(f"{r['tag']} [{r['result']}]")
        out.append(f"   когда: {r['when']}")
        if r["trigger_code"]:
            out.append(f"   строка: {r['trigger_code'][:160]}")
    out.append(f"AC {res['total']}, matches {res['matches']}, не matches {len(res['mismatched'])}"
               + (": " + ", ".join(res["mismatched"]) if res["mismatched"] else ""))
    if res["errors"]:
        out += ["", f"STOP: карта не принята, ошибок {len(res['errors'])}:"] + [f" - {e}" for e in res["errors"]]
    return "\n".join(out)


def _claim(path: Path, raw: bytes) -> bool:
    """Атомарно опубликовать целую карту. При занятом имени вернуть результат сравнения байтов."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        return path.read_bytes() == raw
    tmp = path.with_name(f".{path.name}.{os.getpid()}.{os.urandom(6).hex()}.part")
    try:
        with open(tmp, "wb") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        try:
            os.link(tmp, path)
        except FileExistsError:
            return path.read_bytes() == raw
        return True
    finally:
        try:
            tmp.unlink()
        except OSError:
            pass


def store_map(dest: Path, raw: bytes) -> Path:
    """Сохранить байты карты и вернуть путь к ним: имя без хеша занимается первой картой коммита и дальше
    не меняется, те же байты повторно файл не создают, другая карта того же коммита — имя с суффиксом полного
    SHA-256; путь с коротким суффиксом, занятый прежней версией, используется повторно, без нового файла."""
    if _claim(dest, raw):
        return dest
    legacy = dest.with_name(f"{dest.stem}-{sha256_bytes(raw)[:12]}.yaml")
    if legacy.exists() and legacy.read_bytes() == raw:
        return legacy
    alt = dest.with_name(f"{dest.stem}-{sha256_bytes(raw)}.yaml")
    if not _claim(alt, raw):
        raise Stop(f"копия карты не сохранена: {alt.name} уже занят другими байтами")
    return alt


def record(knowledge: Path, key: str, root: Path, res: dict, raw: bytes, commit: str, service: str | None) -> dict:
    """Записать gate-result по одному снимку входа: `res` вынесен проверкой по байтам `raw`, они же
    архивируются и хешируются — повторного чтения карты нет, вердикт, хэш и копия не могут разойтись."""
    ch = Change(knowledge, key.split("/", 1)[0])
    if not ch.exists():
        raise Stop(f"нет change {ch.id} в {knowledge}")
    checksum = (root / ".spec" / key / "CHECKSUM").read_text(encoding="utf-8").strip()
    found = slice_services(ch, key, checksum)
    if service and found and service not in found:
        raise Stop(f"срез {key} записан в status.slices для {', '.join(sorted(found))}, а не для {service}")
    if not service and len(found) > 1:
        raise Stop(f"срез {key} совпадает у сервисов {', '.join(sorted(found))}: укажите --service")
    service = service or (next(iter(found)) if found else None)
    dest = ch.dir / "notes" / "verifier-ac-map" / f"{service + '-' if service else ''}{commit[:12]}.yaml"
    dest = store_map(dest, raw)
    return ch.append_event({"event_id": ch.next_event_id("gate-result"), "kind": "gate-result", "gate_id": GATE,
                            "outcome": "fail" if res["mismatched"] else "pass", "actor": {"role": "system", "agent": True},
                            "refs": {"slice": key, **({"service": service} if service else {}), "total": res["total"],
                                     "matches": res["matches"], "mismatched": res["mismatched"],
                                     "map": str(dest.relative_to(ch.dir))},
                            "hashes": {"producer_commit": commit, "slice_checksum": checksum, "spec_sha256": ch.spec_sha256(),
                                       "artifact_sha256": sha256_bytes(raw)},
                            "source": "gates/ac_map"})


def errors(ch: Change, commit: str | None, since: int, service: str | None, refs: dict | None) -> list[str]:
    """Чего не хватает до вердикта verifier pass: карта на том же SHA; AC не matches — только с ADR verifier-finding."""
    if not commit:
        return []
    own = [e for e in ch.events_since(since) if e.get("kind") == "gate-result" and e.get("gate_id") == GATE
           and e.get("source") == "gates/ac_map"  # запись через transition record результатом гейта не считается
           and _same((e.get("hashes") or {}).get("producer_commit"), commit)
           and (service is None or (e.get("refs") or {}).get("service") == service)]
    svc = f" --service {service}" if service else ""
    if not own:
        return [f"нет карты «AC → тест» на {commit[:12]}: bash .sdlc/gates/run ac_map draft . --slice <id>/<phase> --out <карта>, "
                f"заполнить, затем ac_map check . --slice <id>/<phase> --map <карта> --commit {commit[:12]} --record <knowledge>{svc}"]
    last = own[-1]
    if last.get("outcome") == "pass":
        return []
    bad = ", ".join((last.get("refs") or {}).get("mismatched") or [])[:300]
    adr = (refs or {}).get("ac_map_accepted")
    if not adr:
        return [f"в карте «AC → тест» AC не подтверждены своим тестом ({bad}): верните правку автору либо оформите ADR "
                "verifier-finding и укажите --ref ac_map_accepted=<id ADR> — решение примет человек"]
    known = {d.get("id"): d for d in ch.decisions()}
    if adr not in known or known[adr].get("kind") != "verifier-finding":
        return [f"ac_map_accepted={adr}: нет такого ADR с kind: verifier-finding"]
    return []


def _same(a: str | None, b: str | None) -> bool:
    return bool(a and b and (a.startswith(b) or b.startswith(a)))


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("draft", "check"):
        p = sub.add_parser(name)
        p.add_argument("service_root", type=Path)
        p.add_argument("--slice", required=True)
        p.add_argument("--tests", action="append", default=[], type=Path)
        if name == "draft":
            p.add_argument("--out", type=Path, required=True)
        else:
            p.add_argument("--map", type=Path, required=True)
            p.add_argument("--commit", required=True)
            p.add_argument("--record", type=Path, metavar="KNOWLEDGE")
            p.add_argument("--service")
            p.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    root = a.service_root.resolve()
    roots = [t.resolve() for t in a.tests] or [root / d for d in TEST_DIRS if (root / d).is_dir()]
    try:
        if not roots:
            raise Stop(f"каталогов тестов нет; укажите --tests (искали: {', '.join(TEST_DIRS)})")
        if a.cmd == "draft":
            data = draft(root, a.slice, roots)
            a.out.parent.mkdir(parents=True, exist_ok=True)
            a.out.write_text("# Карта «AC → тест». Заполните test, trigger, how, then_lines, result (см. ac_map.py --help).\n"
                             + yaml.safe_dump(data, allow_unicode=True, sort_keys=False, width=140), encoding="utf-8")
            no_test = [x["tag"] for x in data["acs"] if not x["candidates"]]
            print(f"ac_map: заготовка {a.out}: AC {len(data['acs'])}" + (f", без теста с тегом: {', '.join(no_test)}" if no_test else ""))
            return 0
        sha = head(root)
        if sha and not sha.startswith(a.commit):
            raise Stop(f"--commit {a.commit[:12]} не совпадает с HEAD {sha[:12]}")
        try:
            raw = a.map.read_bytes()
            mapping = yaml.safe_load(raw)
        except (OSError, yaml.YAMLError) as e:
            raise Stop(f"карта не прочитана: {str(e).splitlines()[0]}") from None
        res = check(root, a.slice, mapping, roots)
    except Stop as e:
        print(f"STOP: {e}")
        return 2
    print(json.dumps(res, ensure_ascii=False, indent=1) if a.json else render(res))
    if res["errors"]:
        return 2
    if a.record:
        try:
            record(a.record, a.slice, root, res, raw, sha or a.commit, a.service)
        except Stop as e:
            print(f"STOP: {e}")
            return 2
        print(f"ac_map: записан {GATE} ({'fail' if res['mismatched'] else 'pass'})")
    return 1 if res["mismatched"] else 0


if __name__ == "__main__":
    sys.exit(main())
