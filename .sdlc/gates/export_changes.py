#!/usr/bin/env python3
"""Экспорт накопленных знаний репозитория (changes/*) в независимую от движка раскладку knowledge/.

Читает changes/ и MEMORY.md, пишет только в --out.

    bash .sdlc/gates/run export_changes --meta . --out knowledge [--ref origin/main] [--dry-run]
    bash .sdlc/gates/run export_changes --meta . --out knowledge --cutover <id> --actor sa:<логин> [--dry-run]

Без --ref читается рабочее дерево, включая незакоммиченное. Для публикации используйте --ref.
Пока change живёт в changes/<id>/, его копия в knowledge/requirements/<id>/ — зеркало: совпадение с экспортом
проверяет гейт knowledge_mirror. Правило записано в knowledge/README.md, его тоже пишет экспортёр.

Что делает для каждого change (активного и из changes/archive):
  knowledge/requirements/<id>/
    spec.yaml         — ядро спеки по известной схеме (общие ключи); нестандартные ключи вынесены
    spec.extra.yaml   — нестандартные корневые ключи исходной spec.yaml (policy-поля агентов), дословно
    status.yaml       — status/route/created/slices без history
    events.jsonl      — history из status.yaml как события (evidence-event); пусто, если history нет
    decisions/NNN-<slug>.md — ADR с frontmatter из [Qn] questions.md, [An] architecture-review.md,
                              DECISION-*.md и нестандартных policy-ключей спеки
    memory.md, *.md   — остальные markdown-файлы change как есть (research/evidence не копируются)
  knowledge/glossary.md       — раздел Shared Language из MEMORY.md
  knowledge/memory/<id>.md    — разделы MEMORY.md по change
  knowledge/EXPORT-REPORT.md  — сводка: что откуда, что не распознано
Файлы зеркала, которых экспорт больше не создаёт (переименованный вопрос), удаляются: зеркало целиком принадлежит
экспортёру. Раньше старый файл оставался, и knowledge_mirror падал до ручного удаления (proul-1292, 15.11.2026).

--cutover <id> — перевод change из v3 в v4: зеркало становится самостоятельным change, changes/<id> удаляется.
Только для стадий до решения TL о scope (draft, sa-review, qa-review, arch-review, rework): согласования v3 к новой
спеке не переносятся, а change в разработке выгоднее довести по v3. Условия: зеркало совпадает с экспортом, у спеки нет
нестандартных ключей (spec.extra.yaml — их сначала оформляют ADR). Ничего не теряется: файлы зеркала вне раскладки v4 и
файлы changes/<id>, которые экспорт не переносит, уходят в notes/v3/, исходные spec.yaml и status.yaml v3 — туда же.
В журнал дописывается событие note со ссылкой на коммит v3. Коммит делает человек: удаление changes/<id> и
самостоятельный change — в одном коммите.
"""
from __future__ import annotations

import argparse
import io
import json
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

try:
    import yaml
except ImportError:  # pragma: no cover
    sys.exit("нужен PyYAML: pip install pyyaml")

CORE_KEYS = [
    "id", "schema_version", "route", "title", "parent", "why", "introduction",
    "assumptions", "glossary", "services", "integrations", "phases", "stories", "risks",
    "rollout", "impact", "solution", "docs", "out_of_scope", "normative_inputs", "baseline",
    "applicability", "metrics", "alerts", "verifications",
]
README = """# knowledge/ — знания продукта в раскладке ядра v4

Каталог собирает экспортёр `export_changes.py` из `changes/*` и `MEMORY.md`.

- Пока change живёт в `changes/<id>/`, его копия в `requirements/<id>/` — зеркало. Руками оно не правится и не удаляется,
  расхождение с экспортом останавливает гейт `knowledge_mirror` в CI. Требования такого change меняются в `changes/<id>/`,
  затем зеркало пересобирается: `bash .sdlc/gates/run export_changes --meta . --out knowledge`.
- Каталог `requirements/<id>/` без пары в `changes/` — архивный снимок или change, созданный сразу в v4. Он живёт только здесь
  и меняется ролями v4 через гейты.
- `glossary.md` и `memory/` собираются из `MEMORY.md` при каждом экспорте; `EXPORT-REPORT.md` — сводка последнего экспорта.
"""

SKIP_DIRS = {"research", "evidence", "autonomy-20261026", "contracts", "delivery"}
SKIP_FILE_PREFIX = ("manual-testcases",)

Q_HEAD = re.compile(r"^\[(?P<tag>[QA]\d+)\]\s+(?P<status>[a-z]+)\s*(?:\|\s*(?P<meta>.*))?$")
Q_OPEN = re.compile(r"^- \*\*\[(?P<tag>Q\d+)\]\*\*\s+(?P<text>.*)$")
FIELD = re.compile(r"^(Вопрос|Контекст|Ответ|Решение|Обоснование|Замечание|Комментарий):\s*(.*)$")


def slug(s: str, n: int = 48) -> str:
    s = re.sub(r"[^\w\-]+", "-", s.lower(), flags=re.U).strip("-")
    return s[:n].rstrip("-") or "x"


def dump_yaml(d) -> str:
    return yaml.safe_dump(d, allow_unicode=True, sort_keys=False, width=120)


def parse_meta(meta: str | None) -> dict:
    out = {}
    if not meta:
        return out
    for part in meta.split("|"):
        part = part.strip()
        if ":" in part:
            k, v = part.split(":", 1)
            out[k.strip()] = v.strip()
        elif re.match(r"\d{4}-\d{2}-\d{2}", part):
            out.setdefault("date", part)
    return out


def parse_items(text: str, kind: str) -> list[dict]:
    """[Qn]/[An]-записи из questions.md / architecture-review.md."""
    items, cur = [], None
    for line in text.splitlines():
        m = Q_HEAD.match(line.strip())
        if m:
            cur = {"tag": m["tag"], "status": m["status"], "meta": parse_meta(m["meta"]), "fields": {}, "body": []}
            items.append(cur)
            continue
        m = Q_OPEN.match(line.strip())
        if m and not any(i["tag"] == m["tag"] for i in items):
            items.append({"tag": m["tag"], "status": "open", "meta": {}, "fields": {"Вопрос": m["text"]}, "body": []})
            continue
        if cur is None:
            continue
        f = FIELD.match(line.strip())
        if f:
            cur["fields"][f.group(1)] = f.group(2)
        elif line.strip():
            cur["body"].append(line.rstrip())
    return items


def adr(n: int, title: str, status: str, kind: str, source: str, change: str,
        date: str | None, owner: str | None, body: str) -> tuple[str, str]:
    fm = {"id": f"{change}/{n:03d}", "title": title[:160], "status": status, "kind": kind,
          "source": source, "change": change, "date": date, "owner": owner}
    text = "---\n" + dump_yaml({k: v for k, v in fm.items() if v is not None}) + "---\n\n# " + title + "\n\n" + body.strip() + "\n"
    return f"{n:03d}-{slug(title)}.md", text


def status_map(s: str) -> str:
    return {"closed": "accepted", "answered": "proposed", "open": "open", "addressed": "accepted"}.get(s, s)


def short_title(text: str, n: int = 90) -> str:
    """Первое предложение вопроса/решения, обрезанное по слову."""
    t = re.split(r"(?<=[.?!])\s|\s[—–-]\s", text.strip(), maxsplit=1)[0].strip()
    if len(t) > n:
        t = t[:n].rsplit(" ", 1)[0] + "…"
    return t


UNKNOWN_TIME = "1970-01-01T00:00:00+00:00"  # время события неизвестно: константа, а не «сейчас», чтобы экспорт повторялся


def archived_at(events: list[dict]) -> str:
    """Время события архивации — время последнего события change.

    Событие выводится только из содержимого change. До 4.16.0 в него шли SHA и время коммита переноса в
    changes/archive, а без коммита — текущее время: перенос и зеркало одним коммитом не проходили сверку, а squash
    или rebase MR меняли событие уже принятого зеркала (ревью 18.11.2026).
    """
    return str(events[-1].get("occurred_at") or UNKNOWN_TIME) if events else UNKNOWN_TIME


def events_from_git(meta: Path, rel: Path, cid: str, ref: str = "HEAD") -> list[dict]:
    """История переходов status: из git-лога status.yaml (для changes без history).

    У change в changes/archive читается и прежний путь changes/<id>: пока перенос не закоммичен, по новому пути истории
    ещё нет, и экспорт до коммита отличался бы от экспорта после него.
    """
    import subprocess
    paths = [rel] + ([rel.parent.parent / rel.name] if rel.parent.name == "archive" else [])
    found: dict[str, dict] = {}
    for path in paths:
        try:
            out = subprocess.run(
                ["git", "-C", str(meta), "log", "--follow", "-p", "--format=COMMIT %H %aI", ref, "--", str(path / "status.yaml")],
                capture_output=True, text=True, check=True, timeout=60).stdout
        except Exception:
            continue
        commit, at, old = None, None, None
        for line in out.splitlines():
            if line.startswith("COMMIT "):
                _, commit, at = line.split(" ", 2)
                old = None  # «-status» относится к своему коммиту: удаление файла при переносе не даёт «from» соседнему
            elif line.startswith("-status:"):
                old = line.split(":", 1)[1].split("#", 1)[0].strip()
            elif line.startswith("+status:"):
                new = line.split(":", 1)[1].split("#", 1)[0].strip()
                found.setdefault(commit, {
                    "schema_version": 1, "event_id": "", "change_id": cid,
                    "kind": "status-transition", "occurred_at": at, "stage": {"from": old, "to": new},
                    "hashes": {"producer_commit": commit}, "source": "git-log status.yaml", "trust": "reconstructed",
                })
                old = None
    # git log отдаёт коммиты от новых к старым: при равном времени порядок — по истории, а не обратный.
    events = sorted(reversed(list(found.values())), key=lambda e: e["occurred_at"])
    for i, e in enumerate(events, 1):
        e["event_id"] = f"{cid}/git/{i:03d}"
    return events


def export_change(meta: Path, root: Path, ref: str, src: Path, dst: Path, report: dict, dry: bool) -> None:
    cid = src.name
    rep = report["changes"][cid] = {"decisions": 0, "events": 0, "extra_keys": [], "copied": [], "skipped": []}
    spec_p = src / "spec.yaml"
    if not spec_p.exists():
        rep["skipped"].append("нет spec.yaml")
        return
    spec = yaml.safe_load(spec_p.read_text(encoding="utf-8")) or {}
    core = {k: v for k, v in spec.items() if k in CORE_KEYS}  # порядок исходный: от него зависит CHECKSUM среза
    extra = {k: v for k, v in spec.items() if k not in CORE_KEYS}
    rep["extra_keys"] = sorted(extra)

    status = {}
    hist = []
    st_p = src / "status.yaml"
    if st_p.exists():
        status = yaml.safe_load(st_p.read_text(encoding="utf-8")) or {}
        hist = status.pop("history", None) or []
    events = []
    for i, h in enumerate(hist, 1):
        events.append({
            "schema_version": 1, "event_id": f"{cid}/status/{i:03d}", "change_id": cid,
            "kind": "status-transition", "occurred_at": str(h.get("at")),
            "stage": {"from": h.get("from"), "to": h.get("to")},
            "hashes": {"spec_sha256": h.get("spec_sha256")},
            "refs": {k: v for k, v in h.items() if k not in ("from", "to", "at", "spec_sha256")} or None,
            "source": "status.yaml#history",
        })
    if not events:
        events = events_from_git(meta, src.relative_to(root), cid, ref)
        if events:
            rep["skipped"].append("history восстановлена из git-лога")
    if src.parent.name == "archive" and status.get("status") not in ("archived", "cancelled", None):
        # Архивирование в v3 — перенос в changes/archive; поле status при этом могли не сменить (proul-729,
        # registry-contracts-cleanup: в архиве со status released). Зеркало с released диспетчер и next_step
        # показывали как change, ждущий ретроспективы, а вести его по v4 нельзя — источник место, а не поле.
        was = status["status"]
        status["status"] = "archived"
        events.append({"schema_version": 1, "event_id": f"{cid}/archive/001", "change_id": cid, "kind": "status-transition",
                       "occurred_at": archived_at(events), "stage": {"from": was, "to": "archived"},
                       "source": "changes/archive", "trust": "reconstructed"})
        rep["skipped"].append(f"status {was} → archived: change в changes/archive")
    rep["events"] = len(events)

    decisions = []
    n = 0
    for fname, kind in (("questions.md", "qa-question"), ("architecture-review.md", "arch-finding")):
        p = src / fname
        if not p.exists():
            continue
        for it in parse_items(p.read_text(encoding="utf-8"), kind):
            n += 1
            f = it["fields"]
            title = short_title(f.get("Вопрос") or f.get("Замечание") or f.get("Комментарий") or " ".join(it["body"]) or it["tag"])
            body = "\n\n".join([f"**{k}:** {v}" for k, v in f.items()] + it["body"])
            meta = it["meta"]
            decisions.append(adr(n, f"{it['tag']} {title}", status_map(it["status"]), kind, f"{fname}#{it['tag']}", cid,
                                 meta.get("date"), meta.get("закрыт") or meta.get("автор"), body))
    for p in sorted(src.glob("DECISION-*.md")):
        n += 1
        txt = p.read_text(encoding="utf-8")
        first = next((l.lstrip("# ").strip() for l in txt.splitlines() if l.strip()), p.stem)
        m = re.search(r"(\d{2})\.(\d{2})\.(\d{4})", txt)
        date = f"{m[3]}-{m[2]}-{m[1]}" if m else None
        decisions.append(adr(n, first, "accepted", "decision", p.name, cid, date, "owner", txt))
    for k, v in extra.items():
        if isinstance(v, (dict, list, str)) and k.endswith(("policy", "_boundary", "_contract", "_process_policy")):
            n += 1
            body = v if isinstance(v, str) else "```yaml\n" + dump_yaml({k: v}) + "```"
            decisions.append(adr(n, k.replace("_", " "), "accepted", "spec-policy", f"spec.yaml#{k}", cid, None, None, body))
    rep["decisions"] = len(decisions)

    out = dst / "requirements" / cid
    if dry:
        return
    before = {p for p in out.rglob("*") if p.is_file()} if out.is_dir() else set()
    out.mkdir(parents=True, exist_ok=True)
    (out / "spec.yaml").write_text(dump_yaml(core), encoding="utf-8")
    if extra:
        (out / "spec.extra.yaml").write_text(dump_yaml(extra), encoding="utf-8")
    if status:
        (out / "status.yaml").write_text(dump_yaml(status), encoding="utf-8")
    (out / "events.jsonl").write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in events), encoding="utf-8")
    if decisions:
        (out / "decisions").mkdir(exist_ok=True)
        for fname, text in decisions:
            (out / "decisions" / fname).write_text(text, encoding="utf-8")
    for p in sorted(src.iterdir()):
        if p.is_dir():
            if p.name not in SKIP_DIRS:
                rep["skipped"].append(f"dir {p.name}/ (не копируется)")
            continue
        if p.suffix == ".md" and p.name not in ("spec.md",) and not p.name.startswith(SKIP_FILE_PREFIX) and not p.name.startswith("DECISION-"):
            shutil.copy2(p, out / p.name)
            rep["copied"].append(p.name)
        elif p.name not in ("spec.yaml", "status.yaml", "spec.md") and not p.name.startswith("DECISION-"):
            rep["skipped"].append(p.name)
    written = {out / "spec.yaml", out / "events.jsonl"} | ({out / "spec.extra.yaml"} if extra else set()) \
        | ({out / "status.yaml"} if status else set()) | {out / "decisions" / f for f, _ in decisions} | {out / f for f in rep["copied"]}
    for stale in sorted(before - written):
        stale.unlink()
        rep.setdefault("removed", []).append(stale.relative_to(out).as_posix())
    if (out / "decisions").is_dir() and not any((out / "decisions").iterdir()):
        (out / "decisions").rmdir()


CUTOVER_STAGES = ("draft", "sa-review", "qa-review", "arch-review", "rework")
V4_FILES = {"spec.yaml", "status.yaml", "events.jsonl", "README.md"}
V4_DIRS = {"decisions", "docs", "notes"}


class Stop(Exception):
    pass


def cutover(meta: Path, knowledge: Path, cid: str, actor: dict, dry: bool) -> list[str]:
    """Перевод change из v3 в v4. Возвращает перечень действий (при dry — без изменений)."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import knowledge_mirror as KM
    import transition as T
    src, dst = meta / "changes" / cid, knowledge / "requirements" / cid
    if not (src / "spec.yaml").is_file():
        raise Stop(f"нет changes/{cid}/spec.yaml: переводится только открытый change v3 (архив changes/archive не переводится)")
    if not dst.is_dir():
        raise Stop(f"нет зеркала requirements/{cid}: сначала export_changes --meta . --out {knowledge}")
    stage = (yaml.safe_load((src / "status.yaml").read_text(encoding="utf-8")) or {}).get("status") if (src / "status.yaml").is_file() else None
    if stage not in CUTOVER_STAGES:
        raise Stop(f"{cid} в стадии {stage}: перевод только до решения TL о scope ({', '.join(CUTOVER_STAGES)}). "
                   "Согласования v3 к новой спеке не переносятся, change в разработке доводится по v3")
    bad, _, _ = KM.compare(meta, knowledge, {cid}, readme_check=False)
    if bad:
        raise Stop("зеркало расходится с экспортом — сначала export_changes: " + "; ".join(bad[:3]))
    if (dst / "spec.extra.yaml").exists():
        raise Stop("у спеки нестандартные ключи (spec.extra.yaml): оформите их ADR или уберите в v3, затем экспорт и перевод")
    notes = dst / "notes" / "v3"
    actions = []
    for p in sorted(dst.iterdir()):
        if (p.is_dir() and p.name not in V4_DIRS) or (p.is_file() and p.name not in V4_FILES):
            actions.append(("move", p, notes / p.name))
    mirrored = {p.name for p in dst.iterdir()}
    for p in sorted(src.rglob("*")):
        rel = p.relative_to(src)
        if p.is_file() and not (len(rel.parts) == 1 and rel.name in mirrored and rel.name not in ("spec.yaml", "status.yaml")):
            name = {"spec.yaml": "spec.v3.yaml", "status.yaml": "status.v3.yaml"}.get(rel.as_posix(), rel.as_posix())
            actions.append(("copy", p, notes / name))
    head = subprocess.run(["git", "-C", str(meta), "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
    ch = T.Change(knowledge, cid)
    event = {"schema_version": 1, "event_id": None, "change_id": cid, "kind": "note", "actor": actor,
             "occurred_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
             "reason": f"переведён из v3 в стадии {stage}: changes/{cid} удалён, change ведётся ядром v4; "
                       "согласования v3 не переносятся, история до перевода восстановлена экспортёром",
             "refs": {"cutover_from": f"changes/{cid}", "v3_stage": stage, "v3_commit": head or None},
             "hashes": {"spec_sha256": ch.spec_sha256()}, "source": "gates/export_changes"}
    errs = T.schema_errors("evidence-event", dict(event, event_id=f"{cid}/note/000"))
    if errs:
        raise Stop("событие перевода не проходит схему: " + "; ".join(errs))
    out = [f"{kind}: {a.relative_to(meta)} → {b.relative_to(meta)}" for kind, a, b in actions]
    out += [f"событие note в {dst.relative_to(meta)}/events.jsonl", f"удалить changes/{cid}"]
    if dry:
        return out
    for kind, a, b in actions:
        b.parent.mkdir(parents=True, exist_ok=True)
        if kind == "move":
            shutil.move(str(a), str(b))
        else:
            shutil.copy2(a, b)
    event["event_id"] = ch.next_event_id("note")
    ch.append_event(event)
    shutil.rmtree(src)
    return out


def export_memory(meta: Path, dst: Path, report: dict, dry: bool) -> None:
    p = meta / "MEMORY.md"
    if not p.exists():
        return
    sections, cur, head = {}, [], "_preamble"
    for line in p.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            sections[head] = cur
            head, cur = line[3:].strip(), []
        else:
            cur.append(line)
    sections[head] = cur
    report["memory_sections"] = list(sections)
    if dry:
        return
    (dst / "memory").mkdir(parents=True, exist_ok=True)
    for head, lines in sections.items():
        body = "\n".join(lines).strip() + "\n"
        if head.lower().startswith("shared language"):
            (dst / "glossary.md").write_text(f"# Глоссарий продукта\n\n{body}", encoding="utf-8")
        elif head == "_preamble":
            continue
        else:
            cid = head.split(" (")[0].strip()
            (dst / "memory" / f"{slug(cid, 64)}.md").write_text(f"# {head}\n\n{body}", encoding="utf-8")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--meta", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--ref", default=None, help="git-ссылка, например origin/main: экспортировать только закоммиченное в ней")
    ap.add_argument("--cutover", metavar="ID", help="перевести change из v3 в v4 (см. описание)")
    ap.add_argument("--actor", help="кто переводит: роль:логин, например sa:ivanov")
    a = ap.parse_args(argv)
    meta = a.meta.expanduser().resolve()
    if a.cutover:
        if not a.actor or ":" not in a.actor:
            print("STOP: --cutover требует --actor роль:логин", file=sys.stderr)
            return 2
        role, _, login = a.actor.partition(":")
        try:
            done = cutover(meta, a.out.expanduser().resolve(), a.cutover, {"role": role, "agent": False, "id": login}, a.dry_run)
        except Stop as e:
            print(f"STOP: {e}", file=sys.stderr)
            return 2
        print(("план перевода" if a.dry_run else "переведён") + f" {a.cutover}:")
        for line in done:
            print(f"  {line}")
        if not a.dry_run:
            print(f"дальше: удаление changes/{a.cutover} и change v4 — "
                  "одним коммитом; затем knowledge_mirror и validate_knowledge")
        return 0
    if not a.ref:
        return run(meta, meta, "HEAD", "рабочее дерево", a)
    sha = subprocess.run(["git", "-C", str(meta), "rev-parse", "--verify", a.ref + "^{commit}"],
                         capture_output=True, text=True, check=True).stdout.strip()
    with tempfile.TemporaryDirectory(prefix="export-ref-") as tmp:
        archive = subprocess.run(["git", "-C", str(meta), "archive", sha, "changes", "MEMORY.md"], capture_output=True, check=True).stdout
        with tarfile.open(fileobj=io.BytesIO(archive)) as tf:
            try:
                tf.extractall(tmp, filter="data")
            except TypeError:
                # Python без фильтров распаковки (до 3.12 и без бэкпорта, например системный 3.9.6 на macOS): архив — вывод
                # git archive этого же репозитория, но пути всё равно сверяются.
                if any(m.name.startswith(("/", "..")) or "/../" in m.name or m.issym() or m.islnk() for m in tf.getmembers()):
                    raise SystemExit("STOP: в архиве ревизии путь вне каталога или ссылка — распаковка без фильтра отклонена")
                tf.extractall(tmp)
        return run(meta, Path(tmp).resolve(), sha, f"{a.ref} {sha}", a)


def run(meta: Path, root: Path, ref: str, origin: str, a) -> int:
    changes = root / "changes"
    if not changes.is_dir():
        sys.exit(f"нет {changes}")
    report = {"meta": origin, "at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "changes": {}}
    srcs = sorted([p for p in changes.iterdir() if p.is_dir() and p.name != "archive"]) + \
           sorted([p for p in (changes / "archive").iterdir() if p.is_dir()] if (changes / "archive").is_dir() else [])
    for src in srcs:
        export_change(meta, root, ref, src, a.out, report, a.dry_run)
    export_memory(root, a.out, report, a.dry_run)

    lines = [f"# Export report\n", f"Источник: `{origin}`  \nВремя: {report['at']}\n",
             "| change | decisions | events | copied md | extra spec keys | skipped |", "|---|---|---|---|---|---|"]
    for cid, r in report["changes"].items():
        lines.append(f"| {cid} | {r['decisions']} | {r['events']} | {len(r['copied'])} | {', '.join(r['extra_keys']) or '—'} | {', '.join(r['skipped']) or '—'} |")
    lines.append(f"\nMEMORY.md разделов: {len(report.get('memory_sections', []))}\n")
    text = "\n".join(lines)
    print(text)
    if not a.dry_run:
        a.out.mkdir(parents=True, exist_ok=True)
        (a.out / "EXPORT-REPORT.md").write_text(text, encoding="utf-8")
        (a.out / "README.md").write_text(README, encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
