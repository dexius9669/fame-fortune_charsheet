#!/usr/bin/env python3
"""Диспетчер ролей: такт → проверка здоровья → запуск ролей по готовым change в пределах лимитов.

    dispatch.py plan   <knowledge> [--routes fast,standard] [--roles …] [--advance] [--json]
    dispatch.py tick   <knowledge> --runner "<команда>" [--routes fast,standard] [--roles …] [--max-parallel 1] [--budget-runs 4]
                       [--human-queue 5] [--idle 900] [--timeout 5400] [--target origin/dev] [--state-dir DIR]
                       [--health-cmd "<команда>"] [--keep-work] [--commit] [--advance] [--repairs 1]
    dispatch.py leases <knowledge> [--release <id>] [--state-dir DIR]

Такт выполняет один шаг по каждому change и завершается; расписание (cron, CI, оператор) задаётся снаружи. Что делать,
диспетчер берёт у `next_step`, то есть у тех же условий, что проверяет `transition`. Он запускает только роли,
которые пишут в каталог знаний: ревьюеров, SA с ответами на вопросы ревью, архитектора и Verifier. Dev и qa-auto меняют
код сервисов, ретроспектива требует диалога — их запускает оператор. Автора спеки тоже запускает оператор, кроме change
с пакетом входа `requirements/<id>/notes/intake/README.md`: по нему SA пишет черновик без диалога, а всё, что скилл
велит спросить у человека, оформляет ADR с `decider`. Решения людей диспетчер не выполняет: он показывает их в таблице
«кого ждём» с напоминанием и эскалацией по времени. Переходы между стадиями выполняет человек; с `--advance` диспетчер сам
выполняет переходы в `sa-review`, `qa-review` и `arch-review`, когда их условия выполнены, — личного решения в них нет.
Из `sa-review` он выходит только с вердиктом `sa-reviewer` pass на текущей спеке и без неотвеченных находок ревью: в потоке
команды готовность к ревью QA подтверждает SA, здесь её подтверждает независимый ревьюер. Находки считаются только этой
стадии (`sa-question`): ответ на вопрос QA или замечание архитектора в `proposed` подтверждает их ревьюер на своей стадии,
поэтому перехода он не держит — план называет его в `pending_review`. «Точно чужой» — только вопрос ревьюера другой стадии:
ADR без decider, у которого такого владельца нет (унаследованные `decision`, `assumption`), переход держит, как прежде, —
предложенный проверяет ревьюер стадии, открытый отвечает SA, и прежний pass на том же снимке его не закрывает. Переход в `ready-for-dev` и все
следующие остаются за человеком; карточка готовности к принятию (`readiness`: в JSON плана, строками «допуск» в таблице)
появляется, когда последний вердикт arch (маршрут full) или QA pass на текущем SHA спеки и из условий перехода остались только
решения людей. В карточке — ключ «SHA спеки / событие pass», действующие условия, оставшиеся личные и внешние решения, коммит и
путь ТЗ, время; ТЗ актуален, когда манифест документов собран из текущей спеки и SHA-256 файла совпадает с его записью
в outputs. Прошлый fail, правка спеки или машинный блокер — карточки нет; вердикт она не выставляет.

Предохранители:
  здоровье      до запуска: дерево знаний без незакоммиченных правок, схемы, журналы и реестры проходят проверки, формат
                журнала не новее ядра, раннер на месте, `--health-cmd` (например, самотест песочницы) зелёный
  маршруты      по умолчанию `fast` и `standard`; `full` — явным `--routes all`
  параллелизм   не больше `--max-parallel` сессий за такт
  очередь людей если решения человека ждут `--human-queue` change и больше, новые сессии не запускаются:
                предел параллелизма — ёмкость ревью людей
  бюджет        не больше `--budget-runs` прогонов ролей за визит стадии (по умолчанию 4 — два раунда
                «ревьюер — SA»); дальше — решение человека
  аренда        один change — одна сессия: файл аренды с временем жизни, зависшая аренда снимается по сроку
  сторож        сессия без новых записей в журнале дольше `--idle` секунд останавливается
  возвраты      лимит возвратов проверяет `transition`; диспетчер его только показывает
  входы роли    у каждого сервиса change (registry.yaml, kind backend|frontend) есть чекаут: без кода роль не сверит факт
                (К5) — строка «нет входа»; последний `git fetch` чекаута старше `--fetch-age` часов — предупреждение;
                устаревший снимок каталога контрактов сервиса (гейт catalog_freshness) — предупреждение в отчёте такта

Каждая сессия работает на своей копии: клон репозитория знаний и клоны сервисов change в каталоге состояния вне
репозитория. Копия сервиса стоит на ветке change `ai/<id>-<сервис>` (локальной или из origin), а без неё — на
`origin/<target>` из процедуры сервиса `catalog/release/<сервис>.yaml` (`--target` — только для сервиса без процедуры), а не
на том, что сейчас выгружено в чекауте: proul-898 — ревьюер сверял legal-accounts по master вместо dev (ADR 058). Нет ни
ветки change, ни целевой ветки — сессия не запускается. Копия берёт коммиты, а не рабочее дерево: незакоммиченные правки
чекаута в неё не попадают. Обратно переносятся только файлы `requirements/<id>/` этого change; журнал
событий — только если он дописан, а не переписан, и новые записи сделаны ролью сессии или гейтом: чужой вердикт, запись
«человека» и переход между стадиями не переносятся. Файл, который за время сессии изменили в исходном дереве, не
затирается: это конфликт, результат сессии остаётся в копии. Файлы change переносятся все либо не переносится ни один.
Перед переносом копия проходит проверку знаний (`validate_knowledge`) по своему change: с ошибкой — например, ADR с
неразбираемым frontmatter — результат не прошёл бы ни хук, ни следующий такт. Роль получает перечень ошибок и исправляет
их в той же копии, не больше `--repairs` раз (по умолчанию один); не исправила — результат не переносится. После
переноса диспетчер пересобирает производные документы change, если они у change есть.
Всё остальное, что роль изменила в копии, не переносится и попадает в отчёт такта как нарушение. Рабочее дерево git (worktree) для копии не годится: его `.git` лежит вне копии
и в песочнице недоступен.

После такта результаты лежат в рабочем дереве незакоммиченными: оператор смотрит их и коммитит сам, а следующий такт
до коммита не пройдёт проверку здоровья. `--commit` коммитит результат сессии без нарушений в текущую ветку (без push):
хук pre-commit репозитория проверяет его как любой другой коммит, отказ хука — нарушение, правки остаются в дереве.

Команда `--runner` запускает сессию; подстановки: {work} — корень копии, {cwd} — каталог репозитория знаний в копии
относительно {work}, {prompt} — файл задания, {out} — префикс вывода ({out}.jsonl — журнал сессии), {role}, {id}, {agent} — агент роли (ревьюеры и Verifier —
без права правки, role_run.agent).
    --runner "bash <раннер> --agent {agent} --cwd {cwd} {work} {prompt} {out}"

Код выхода tick: 0 — такт выполнен, 1 — сессия не оставила результата (ни событий, ни правок своего change) или нарушила границы, 3 — проверка здоровья
не пройдена, 2 — неверный вход.
"""
from __future__ import annotations

import argparse
import contextlib
import ctypes
import errno
import fcntl
import datetime as dt
import hashlib
import json
import os
import re
import shlex
import shutil
import signal
import socket
import subprocess
import sys
import threading
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import next_step  # noqa: E402
import return_review  # noqa: E402
import split  # noqa: E402
import transition as T  # noqa: E402
from changelib import Change  # noqa: E402

CODE_KINDS = ("backend", "frontend")


class RevisionStop(Exception):
    """Входы роли (ревизии, план возврата) изменились: результат не переносится."""


def read_registry(root: Path) -> dict:
    p = Path(root) / "registry.yaml"
    if not p.is_file():
        return {}
    import yaml
    try:
        data = yaml.safe_load(p.read_text(encoding="utf-8"))
    except (OSError, yaml.YAMLError) as e:
        raise Stop(f"registry.yaml не прочитан: {e}") from None
    return data if isinstance(data, dict) else {}


def services(root: Path, ch: Change) -> dict[str, tuple[str, Path]]:
    reg = read_registry(root).get("services") or {}
    out = {}
    for svc in ch.spec().get("services") or []:
        entry = reg.get(svc) or {}
        if entry.get("kind") not in CODE_KINDS:
            continue
        local = entry.get("local_path")
        if not local:
            continue
        out[svc] = (local, (Path(root) / local).resolve())
    return out


def _story_services(st: dict) -> list[str]:
    svc = st.get("service")
    return svc if isinstance(svc, list) else [svc] if svc else []

GATES = Path(__file__).resolve().parent
RUNNABLE = ("sa", "sa-reviewer", "qa-reviewer", "arch", "verifier")
READ_ONLY = ("sa-reviewer", "qa-reviewer", "arch", "verifier")
# На каких стадиях роль запускается диспетчером: SA — только ответы на вопросы ревью; спеку и ретроспективу ведёт оператор.
STAGES = {"sa": ("sa-review", "qa-review", "arch-review"), "sa-reviewer": ("sa-review",), "qa-reviewer": ("qa-review",),
          "arch": ("arch-review",), "verifier": ("in-dev",)}
REVIEW_STAGE = {"sa-reviewer": "sa-review", "qa-reviewer": "qa-review"}
# Переходы, которые диспетчер выполняет сам по --advance: условия у них детерминированные, личного решения в них нет.
# Принятие требований (ready-for-dev) и всё после него выполняет человек.
ADVANCE = ("sa-review", "qa-review", "arch-review")
ADVANCE_ACTOR = {"role": "system", "id": "dispatch", "agent": True}
JOURNAL_FORMAT = 1
POLICY_PATHS = ("catalog", "registry.yaml", "team.yaml", "sdlc.config.json", ".sdlc/manifest.json")
COMMIT_LOCK = threading.Lock()


class Stop(Exception):
    pass


def git(repo: Path, *args: str, check: bool = True) -> str:
    r = subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True)
    if check and r.returncode:
        raise Stop(f"git {' '.join(args[:3])}: {r.stderr.strip()[:300]}")
    return r.stdout.strip()


def repo_root(knowledge: Path) -> Path:
    return Path(git(knowledge, "rev-parse", "--show-toplevel")).resolve()


def state_dir(knowledge: Path, override: Path | None) -> Path:
    if override:
        return override.resolve()
    root = repo_root(knowledge)
    return Path(os.environ.get("SDLC_DISPATCH_STATE") or Path.home() / ".cache" / "sdlc-dispatch") / f"{root.name}-{hashlib.sha256(str(root).encode()).hexdigest()[:8]}"


# --- аренда -------------------------------------------------------------------------------------------------------

def lease_path(state: Path, cid: str) -> Path:
    return state / "leases" / f"{cid}.json"


def read_lease(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None


def lease_alive(lease: dict, now: float) -> bool:
    if lease.get("expires", 0) <= now:
        return False
    if lease.get("host") == socket.gethostname():
        try:
            os.kill(int(lease.get("pid", 0)), 0)
        except (OSError, ValueError):
            return False
    return True


def acquire(state: Path, cid: str, role: str, ttl: int, now: float | None = None) -> bool:
    """Захватить change на время сессии. Истёкшая аренда и аренда умершего процесса на этом хосте снимаются."""
    now = now or time.time()
    path = lease_path(state, cid)
    path.parent.mkdir(parents=True, exist_ok=True)
    with lease_update(state):
        old = read_lease(path)
        if path.exists() and not (old and lease_alive(old, now)):
            path.unlink(missing_ok=True)
        try:
            fd = os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        except FileExistsError:
            return False
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump({"change": cid, "role": role, "pid": os.getpid(), "host": socket.gethostname(), "started": now, "expires": now + ttl}, f)
        return True


@contextlib.contextmanager
def lease_update(state: Path):
    # Проверка владельца и снятие просроченной аренды атомарны относительно других процессов.
    with (state / ".lease-update.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def release(state: Path, cid: str, *, manual: bool = False) -> None:
    path = lease_path(state, cid)
    if path.exists():
        with lease_update(state):
            current = read_lease(path) or {}
            if manual or (current.get("pid"), current.get("host")) == (os.getpid(), socket.gethostname()):
                path.unlink(missing_ok=True)



def leases(state: Path, now: float | None = None) -> list[dict]:
    now = now or time.time()
    out = []
    for p in sorted((state / "leases").glob("*.json")) if (state / "leases").is_dir() else []:
        lease = read_lease(p) or {"change": p.stem}
        out.append({**lease, "alive": lease_alive(lease, now)})
    return out


# --- здоровье -----------------------------------------------------------------------------------------------------

def health(knowledge: Path, runner: str | None, health_cmd: str | None) -> list[str]:
    errors = []
    if not (knowledge / "requirements").is_dir():
        return [f"нет каталога {knowledge / 'requirements'}"]
    try:
        root = repo_root(knowledge)
        dirty = git(root, "status", "--porcelain", "--", str(knowledge.resolve()))
        if dirty:
            errors.append(f"в каталоге знаний незакоммиченные правки ({len(dirty.splitlines())} файлов): результат сессии от них не отличить")
    except Stop as e:
        errors.append(f"каталог знаний не в git: {e}")
    for gate, args in (("validate_knowledge", [str(knowledge)]), ("transition", ["replay", str(knowledge), "--all"]),
                       ("config_check", [str(knowledge.resolve().parent)])):
        r = subprocess.run([sys.executable, str(GATES / f"{gate}.py"), *args], capture_output=True, text=True)
        if r.returncode:
            errors.append(f"{gate}: {(r.stdout + r.stderr).strip().splitlines()[-1][:300] if (r.stdout + r.stderr).strip() else 'код ' + str(r.returncode)}")
    for p in sorted((knowledge / "requirements").glob("*/events.jsonl")):
        if any(e.get("schema_version", 1) > JOURNAL_FORMAT for e in Change(knowledge, p.parent.name).events()):
            errors.append(f"{p.parent.name}: журнал событий записан более новым ядром (формат новее {JOURNAL_FORMAT})")
    if runner is not None:
        first = shlex.split(runner)[0] if runner.strip() else ""
        if not first or not (shutil.which(first) or Path(first).exists()):
            errors.append(f"раннер не найден: {first or 'пусто'}")
    if health_cmd:
        try:
            r = subprocess.run(shlex.split(health_cmd), capture_output=True, text=True, timeout=600)
            if r.returncode:
                errors.append(f"--health-cmd: код {r.returncode}: {(r.stdout + r.stderr).strip()[-200:]}")
        except (OSError, subprocess.TimeoutExpired) as e:
            errors.append(f"--health-cmd не выполнена: {e}")
    return errors


# --- план ---------------------------------------------------------------------------------------------------------

def runs_in_stage(ch: Change) -> int:
    since = ch.last_transition_index(ch.status().get("status", "draft"))
    return sum(1 for e in ch.events_since(since) if e.get("kind") == "role-run")


def reworks(ch: Change, role: str, stage: str) -> bool:
    """Доработку возвращённых требований SA ведёт без оператора, когда вход для неё лежит в пакете: замечания и решения
    владельца записаны в `notes/intake/`, и пакет отличается от сверенного последней сессией SA."""
    return role == "sa" and stage == "rework" and next_step.intake_gap(ch, stage)


def drafts(ch: Change, role: str, stage: str) -> bool:
    """SA пишет черновик спеки без оператора, только если у change есть пакет входа (changelib.INTAKE)."""
    return role == "sa" and stage == "draft" and ch.intake() is not None


def review_gap(ch: Change, row: dict) -> str | None:
    """Чья работа нужна до перехода из sa-review, если его выполняет диспетчер.

    Гейт `transition` пускает в qa-review без вердикта ревью аналитики: в потоке команды готовность подтверждает SA. Когда
    человека на переходе нет, его заменяет вердикт `sa-reviewer` pass на текущей спеке и отсутствие неотвеченных находок.
    Находки различаются по виду и владельцу: `sa-question` без decider — работа этой стадии (`open` — отвечает SA,
    `proposed` — подтверждает sa-reviewer). Ответ на вопрос другой стадии (`qa-question` в `proposed` после возврата из
    qa-review или rework) подтверждает его ревьюер на своей стадии: из sa-review он переход не держит — иначе sa-reviewer
    повторял pass на той же спеке (939e6cda), а QA своих вопросов не получал. Вердикт засчитывается только ревьюера этой
    стадии, за эту стадию, после входа в неё и на текущем снимке спеки: новая находка или правка спеки его не заменяют.

    «Точно чужой» — только вопрос ревьюера другой стадии (next_step.reviewer_stage). ADR без decider, у которого такого
    владельца нет (унаследованные `decision`, `assumption`, иной вид), переход держит, как и до разграничения по видам:
    предложенный проверяет sa-reviewer, открытый отвечает SA, и прежний pass на том же снимке его не закрывает.
    """
    if row["stage"] != "sa-review":
        return None
    own = [d for d in row.get("decisions") or [] if not d.get("decider") and d.get("kind") != "external-confirmation"
           and next_step.reviewer_stage(d) in (None, "sa-review")]
    if any(d.get("status") == "proposed" for d in own):
        return "sa-reviewer"
    if any(d.get("status") == "open" for d in own):
        return "sa"
    verdict = T.verdict_after(ch, "sa-reviewer", "sa-review", ch.spec_sha256(), ch.last_transition_index("sa-review"))
    return None if verdict and verdict.get("outcome") == "pass" else "sa-reviewer"


def over_limit(row: dict) -> list[str]:
    out = []
    for key, text in (row.get("returns") or {}).items():
        done, limit = (int(x) for x in text.split(" из "))
        if done >= limit:
            out.append(key)
    return out


# --- карточка допуска ---------------------------------------------------------------------------------------------

# Чей pass открывает принятие требований: на full — arch, на остальных маршрутах — qa-reviewer (как у transition).
READINESS_REVIEWER = {"full": ("arch", "arch-review")}
PERSONAL = "требует личного решения"  # условие о личном вердикте TL (transition.human_decision)
OPEN_DECISIONS = "открытые решения:"  # условие об ADR иных видов (transition.stage_conditions)
TL_MISSING = "личный вердикт TL на текущем SHA спеки не записан"


def reviewer_of(route: str | None) -> tuple[str, str]:
    return READINESS_REVIEWER.get(route or "", ("qa-reviewer", "qa-review"))


def head_commit(knowledge: Path, cid: str) -> dict:
    """Коммит репозитория знаний с ТЗ и есть ли незакоммиченные правки change; вне git — неизвестно."""
    try:
        root = repo_root(knowledge)
        return {"commit": git(root, "rev-parse", "HEAD"),
                "uncommitted": bool(git(root, "status", "--porcelain", "--", str(knowledge.resolve() / "requirements" / cid)))}
    except Stop:
        return {"commit": None, "uncommitted": None}


def tz_documents(ch: Change) -> list[dict]:
    """ТЗ по парам story × сервис: путь и соответствие текущей спеке.

    `docs/manifest.json` пишет сборка документов: `inputs` — SHA входов, `outputs` — SHA собранных файлов,
    ключи обеих записей относительно каталога change. ТЗ актуален, только когда манифест собран из текущей spec.yaml
    и SHA-256 самого файла совпадает с его записью в `outputs`. Изменённый после сборки файл или файл без записи
    в `outputs` (нет манифеста, документ исключён из сборки) свежесть не подтверждает, даже если `inputs` называет
    текущую спеку.
    """
    try:
        manifest = json.loads((ch.dir / "docs" / "manifest.json").read_text(encoding="utf-8"))
        inputs, outputs = manifest["inputs"], manifest["outputs"]
    except (OSError, ValueError, KeyError, TypeError):
        inputs, outputs = {}, {}
    fresh = isinstance(inputs, dict) and inputs.get("spec.yaml") == ch.spec_sha256()
    out = []
    for st in ch.spec().get("stories") or []:
        for svc in _story_services(st):
            name = f"docs/ts-{st['id']}-{svc}.md"
            try:
                actual = hashlib.sha256((ch.dir / name).read_bytes()).hexdigest()
            except OSError:
                actual = None
            out.append({"story": st["id"], "service": svc, "path": f"requirements/{ch.id}/{name}",
                        "fresh": fresh and actual is not None and isinstance(outputs, dict) and outputs.get(name) == actual})
    return out


def readiness(ch: Change, row: dict, now: dt.datetime) -> dict | None:
    """Карточка допуска к принятию требований (ready-for-dev): что видит человек перед личным решением.

    Карточка есть, только когда последний вердикт ревьюера стадии на текущем SHA спеки — `pass` (arch на full, QA на
    остальных маршрутах) и среди условий `transition check` остались только решения людей: личный вердикт TL, ADR с
    decider, подтверждение смежной команды. Прошлый fail ревьюера или отказ TL на этом снимке, правка спеки после pass,
    открытое [Qn]/[An], непринятый ответ или ADR без владельца — машинный блокер, карточки нет. Она сводит журнал и
    решения на момент запроса, ничего не записывает и вердикт не выставляет: принимает человек. Ключ — SHA спеки и
    событие pass: пока они те же, повторный опрос даёт тот же ключ (время запроса в ключ не входит).
    """
    if row.get("target") != "ready-for-dev":
        return None
    role, stage = reviewer_of(row.get("route") or ch.spec().get("route"))
    sha = ch.spec_sha256()
    since = ch.last_transition_index(stage)
    passed = T.verdict_after(ch, role, stage, sha, since)
    if not passed or passed.get("outcome") != "pass":
        return None
    tl = T.verdict_after(ch, "tl", stage, sha, since, human=True)
    if tl and tl.get("outcome") != "pass":
        return None
    human_ids = {d["id"] for d in ch.decisions() if d.get("status") in ("open", "proposed") and next_step.is_human(d)}
    tl_problems = T.person_errors(ch, tl, "tl", "ready-for-dev") if tl else [TL_MISSING]
    conditions = [b for b in row["blockers"] if (not tl and PERSONAL in b) or b in tl_problems]
    for b in row["blockers"]:
        ids = re.findall(rf"{re.escape(ch.id)}/\d+", b)
        if b.startswith(OPEN_DECISIONS) and ids and set(ids) <= human_ids:
            conditions.append(b)
    if sorted(conditions) != sorted(row["blockers"]):  # есть машинный блокер — допуск не готов
        return None
    try:
        occurred = dt.datetime.fromisoformat(str(passed.get("occurred_at")))
        hours_ago = round((now - occurred).total_seconds() / 3600, 1) if occurred.tzinfo and now.tzinfo else None
    except ValueError:
        hours_ago = None
    human = [d for d in ch.decisions() if d.get("status") in ("open", "proposed") and next_step.is_human(d)]
    external = [d for d in human if d.get("kind") == "external-confirmation"]
    personal = [d for d in human if d not in external]
    return {"key": f"{ch.id}@{sha}:{passed['event_id']}", "target": "ready-for-dev", "spec_sha256": sha,
            "review": {"role": role, "stage": stage, "event_id": passed["event_id"], "outcome": "pass",
                       "occurred_at": passed.get("occurred_at"), "hours_ago": hours_ago},
            "conditions": list(row["blockers"]),  # действующие условия transition check — только решения людей
            "remaining": {"tl_verdict": tl_problems,
                          "personal": [{"id": d["id"], "kind": d.get("kind"), "status": d.get("status"), "decider": d.get("decider")} for d in personal],
                          "external": [{"id": d["id"], "status": d.get("status"), "confirm_by": d.get("confirm_by")} for d in external]},
            "tz": {**head_commit(ch.knowledge, ch.id), "docs": tz_documents(ch)},
            "at": now.isoformat(timespec="seconds")}


def readiness_text(r: dict) -> list[str]:
    rev = r["review"]
    age = f", {rev['hours_ago']} ч назад" if rev.get("hours_ago") is not None else ""
    left, docs = r["remaining"], r["tz"]
    todo = left["tl_verdict"] + [f"`{d['id']}` ({d['kind']}, {d['status']}, решает {d['decider']})" for d in left["personal"]] \
        + [f"`{d['id']}` (external-confirmation, {d['status']}, подтверждает {d.get('confirm_by') or 'не назван'})" for d in left["external"]]
    commit = docs["commit"] or "неизвестен (каталог знаний вне git)"
    if docs["uncommitted"]:
        commit += ", есть незакоммиченные правки change"
    built = "; ".join(f"{d['path']} ({'актуален' if d['fresh'] else 'не пересобран'})" for d in docs["docs"]) or "нет"
    return [f"    допуск к {r['target']}: {rev['role']} pass {rev['event_id']} на спеке {r['spec_sha256'][:12]}{age}; ключ {r['key']}",
            "    остались решения: " + ("; ".join(todo) or "нет — переход выполняет человек"),
            f"    ТЗ: коммит {commit}; {built}",
            f"    сведено на {r['at']}; это не вердикт: принимает человек"]


def inputs(meta: Path, ch: Change, fetch_age: float, now: float | None = None) -> tuple[list[str], list[str]]:
    """Входы роли по сервисам change: (что блокирует запуск, предупреждения)."""
    known = read_registry(meta).get("services") or {}
    blockers, warnings = [], []
    now = now or time.time()
    for svc in ch.spec().get("services") or []:
        entry = known.get(svc) or {}
        if entry.get("kind") not in CODE_KINDS:
            continue
        local = entry.get("local_path")
        repo = (meta / local).resolve() if local else None
        if repo is None or not (repo / ".git").exists():
            blockers.append(f"нет кода {svc} ({local or 'local_path не задан'}): роль не сверит факт с кодом (К5) — выгрузите репозиторий")
            continue
        fetched = repo / ".git" / "FETCH_HEAD"
        if not fetched.exists():
            warnings.append(f"{svc}: git fetch в чекауте не выполнялся — копия получит устаревшие origin/*")
        elif (now - fetched.stat().st_mtime) / 3600 > fetch_age:
            warnings.append(f"{svc}: последний git fetch {int((now - fetched.stat().st_mtime) / 3600)} ч назад — копия получит устаревшие origin/*")
    return blockers, warnings


def scope_options(parser):
    parser.add_argument("--change", action="append", metavar="ID", help="обрабатывать только указанную работу; можно повторять")
    parser.add_argument("--epic", metavar="ID", help="эпик и его дочерние story из split; с --change проверяет принадлежность")


def selected_changes(knowledge: Path, change_ids, epic: str | None):
    """Без селектора прежняя общая очередь; неверный селектор не расширяет выбор."""
    selected = set(change_ids or ())
    if not selected and epic is None:
        return None
    for cid in sorted(selected | ({epic} if epic is not None else set())):
        ch = Change(knowledge, cid)
        if not ch.exists():
            raise Stop(f"нет change {cid!r} в каталоге знаний")
    if epic is None:
        return selected
    parent = Change(knowledge, epic)
    if parent.status().get("parent_change") or parent.status().get("route") == split.ROUTE:
        raise Stop(f"{epic}: для --epic требуется родительский change")
    family = {epic, *(child.id for child in split.children(knowledge, epic) if child.exists())}
    if selected - family:
        raise Stop(f"change вне эпика {epic}: {', '.join(sorted(selected - family))}")
    return selected or family


def plan(knowledge: Path, routes: set[str], roles: set[str], budget: int, state: Path, human_queue: int = 0,
         remind_after: float = 24, escalate_after: float = 72, now: dt.datetime | None = None,
         fetch_age: float = 24, advance: bool = False, selected: set[str] | None = None) -> list[dict]:
    """Строка на каждый активный change: что с ним делает такт (`action`) и почему."""
    rows = []
    meta = knowledge.resolve().parent
    root = knowledge / "requirements"
    candidates = selected if selected is not None else (p.name for p in root.iterdir() if (p / "spec.yaml").is_file())
    for cid in sorted(candidates):
        ch = Change(knowledge, cid)
        if next_step.is_mirror(knowledge.resolve(), cid) or ch.status().get("status") in next_step.FINAL:
            continue
        try:
            row = next_step.step(ch, now)
        except (ValueError, KeyError) as e:
            rows.append({"id": cid, "stage": ch.status().get("status"), "route": None, "waiting": "role:sa", "action": "operator",
                         "why": f"артефакты change не читаются: {e}", "hours_in_stage": None})
            continue
        row["readiness"] = readiness(ch, row, now or dt.datetime.now(dt.timezone.utc))
        kind, _, who = str(row["waiting"]).partition(":")
        people = None
        if kind == "human" and row.get("meanwhile"):  # людей ждём, а работа роли от их решений не зависит
            people, kind, who = who, "role", row["meanwhile"]
        if advance and kind == "transition" and row["target"] in ADVANCE:
            gap = review_gap(ch, row)
            if gap:  # переход формально открыт, но ревью аналитики на этой спеке не пройдено
                kind, who, row["waiting"] = "role", gap, f"role:{gap}"
        hours = row.get("hours_in_stage") or 0
        lease = read_lease(lease_path(state, cid))
        if kind == "role" and lease and lease_alive(lease, time.time()):
            action, why = "leased", f"идёт сессия {lease.get('role')}"
        elif kind == "role" and who not in roles:
            action, why = "operator", f"роль {who} диспетчер не запускает: запускает оператор"
            if who == "dev":
                why = "; ".join(b for b in row["blockers"] if b.startswith(T.DEV_FIX)) or why
        elif kind == "role" and row["stage"] not in STAGES[who] and not drafts(ch, who, row["stage"]) and not reworks(ch, who, row["stage"]):
            action, why = "operator", f"работу роли {who} на стадии {row['stage']} ведёт оператор"
        elif kind == "role" and row["route"] not in routes and "all" not in routes:
            action, why = "operator", f"маршрут {row['route']} не разрешён для автозапуска (--routes)"
        elif kind == "role" and runs_in_stage(ch) >= budget:
            action, why = "escalate", f"в стадии уже {runs_in_stage(ch)} прогонов ролей при бюджете {budget}: решение TL — продолжать или менять подход"
        elif kind == "role":
            action, why = "run", f"работа роли {who}"
            blockers, warnings = inputs(meta, ch, fetch_age)
            if blockers:
                action, why = "blocked", f"роль {who}: " + "; ".join(blockers)
            if warnings:
                why += "; " + "; ".join(warnings)
            if people:
                why += f"; решения людей ({people}) ждём параллельно"
        elif kind == "transition" and advance and row["target"] in ADVANCE and (row["route"] in routes or "all" in routes):
            action, why = "advance", f"условия выполнены: переход в {row['target']} выполняет диспетчер (--advance)"
        elif kind == "transition":
            action, why = "human", f"условия выполнены: переход в {row['target']} выполняет человек"
        elif kind == "human":
            late = "эскалация TL" if hours >= escalate_after else f"напомнить ({who})" if hours >= remind_after else "ждём"
            action, why = "human", f"решение человека ({who}): {late}"
        else:
            action, why = "wait", {"stories": "ждёт выпуска своих story", "story": f"ждёт story {who}",
                                   "split": f"ждёт сверки story с эпиком {who}"}.get(kind, str(row["waiting"]))
        if over_limit(row):
            why += f"; лимит возвратов исчерпан ({', '.join(over_limit(row))}): следующий возврат — только с вердиктом TL return-limit"
        if row.get("pending_review"):  # ответ ждёт ревьюера другой стадии: QA или arch получат его на своей стадии
            why += "; " + next_step.pending_review_text(row["pending_review"])
        rows.append({**row, "action": action, "why": why, "role": who if kind == "role" else None, "people": people})
    waiting_humans = sum(1 for r in rows if r["action"] == "human" or r.get("people"))
    if human_queue and waiting_humans >= human_queue:
        for r in rows:
            if r["action"] == "run":
                r["action"], r["why"] = "held", f"решения людей ждут {waiting_humans} change при пределе {human_queue}: новые сессии не запускаются"
    return rows


def render(rows: list[dict]) -> str:
    order = {"advance": 0, "run": 0, "leased": 1, "blocked": 2, "escalate": 3, "human": 4, "held": 5, "operator": 6, "wait": 7}
    label = {"advance": "переход", "run": "запуск", "leased": "идёт", "blocked": "нет входа", "escalate": "эскалация", "human": "человек",
             "held": "придержан", "operator": "оператор", "wait": "ожидание"}
    lines = []
    for r in sorted(rows, key=lambda r: (order.get(r["action"], 9), r["id"])):
        age = f", {r['hours_in_stage']} ч в стадии" if r.get("hours_in_stage") is not None else ""
        lines.append(f"[{label.get(r['action'], r['action'])}] {r['id']} [{r.get('route')}] {r.get('stage')}{age}: {r['why']}")
        if r.get("readiness"):
            lines += readiness_text(r["readiness"])
    return "\n".join(lines) if lines else "активных change ядра v4 нет"


# --- копия на прогон ----------------------------------------------------------------------------------------------

def clone(src: Path, dst: Path, ref: str | None = None) -> None:
    subprocess.run(["git", "clone", "-q", "--local", str(src), str(dst)], check=True, capture_output=True)
    git(dst, "fetch", "-q", "origin", "+refs/remotes/origin/*:refs/remotes/origin/*", check=False)  # целевые ветки исходного репозитория
    if ref:
        git(dst, "checkout", "-q", ref, check=False)


def target_branch(root: Path, svc: str, fallback: str) -> str:
    """Целевая ветка сервиса: из процедуры catalog/release/<сервис>.yaml, иначе --target."""
    import yaml
    proc = root / "catalog" / "release" / f"{svc}.yaml"
    try:
        cfg = yaml.safe_load(proc.read_text(encoding="utf-8")) if proc.is_file() else None
    except (OSError, yaml.YAMLError) as e:
        raise Stop(f"процедура {proc.name} не прочитана: {e}") from None
    target = (cfg or {}).get("target") if isinstance(cfg, dict) else None
    return f"origin/{target}" if target else fallback


def service_revisions(root: Path, ch: Change, fallback: str, *, verifier=False, required=False, live=False, handoff=False) -> dict:
    copies = services(root, ch)
    result = {}
    for name, (_, path) in copies.items():
        target = target_branch(root, name, fallback)
        target_head = git(path, "rev-parse", "--verify", "-q", target + "^{commit}", check=False)
        branch_head = git(path, "rev-parse", "--verify", "-q", f"refs/heads/ai/{ch.id}-{name}", check=False) or None
        result[name] = {"head": branch_head if handoff else (branch_head or target_head), "target": target, "target_head": target_head}
    return result

def matches_checkpoint(knowledge: Path, ch: Change, expected: dict, fallback: str) -> bool:
    root = repo_root(knowledge)
    return (git(root, "symbolic-ref", "--short", "-q", "HEAD", check=False) == expected["branch"]
            and git(root, "rev-parse", "HEAD") == expected["head"]
            and not git(root, "status", "--porcelain", "--", str(knowledge.resolve()), *POLICY_PATHS)
            and service_revisions(root, ch, fallback) == expected["inputs"]["services"])


def checkout_service(src: Path, dst: Path, branch: str, target: str) -> str:
    """Копия сервиса на ветке change, иначе на целевой ветке; возвращает имя того, на чём стоит копия.

    Локальная ветка change чекаута важнее её версии в origin: в ней могут быть ещё не отправленные коммиты Dev.
    """
    if git(src, "rev-parse", "--verify", "-q", f"refs/heads/{branch}", check=False):
        # Клон повторяет выгруженную ветку чекаута: в выгруженную ветку git не забирает, поэтому сначала отцепляем HEAD.
        git(dst, "checkout", "-q", "--detach")
        git(dst, "fetch", "-q", "origin", f"+refs/heads/{branch}:refs/heads/{branch}")
        git(dst, "checkout", "-q", branch)
        return branch
    if git(dst, "rev-parse", "--verify", "-q", f"refs/remotes/origin/{branch}", check=False):
        git(dst, "checkout", "-q", "-B", branch, f"origin/{branch}")
        return branch
    if not git(dst, "rev-parse", "--verify", "-q", f"{target}^{{commit}}", check=False):
        raise Stop(f"у сервиса нет ни ветки {branch}, ни {target}: выполните git fetch в чекауте или проверьте процедуру сервиса")
    git(dst, "checkout", "-q", "--detach", target)
    return target


def workspace(state: Path, knowledge: Path, ch: Change, role: str, stamp: str, target: str = "origin/dev", *, review=None) -> dict:
    root = repo_root(knowledge)
    work = (state / "work" / f"{ch.id}-{role}-{stamp}").resolve()
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    clone(root, work / root.name)
    svc = {}
    for name, (local, path) in services(root, ch).items():
        branch = f"ai/{ch.id}-{name}"
        dst = Path(os.path.normpath(work / root.name / local))
        if work not in dst.parents:
            continue  # путь сервиса выводит за пределы копии: не клонируем
        clone(path, dst)
        tgt = target_branch(root, name, target)
        svc[name] = {"dir": os.path.relpath(dst, work / root.name), "branch": checkout_service(path, dst, branch, tgt), "target": tgt,
                     "head": git(dst, "rev-parse", "HEAD", check=False)}
    return {"work": work, "meta": work / root.name, "knowledge": (work / root.name / knowledge.resolve().relative_to(root)),
            "head": git(work / root.name, "rev-parse", "HEAD"), "services": svc}


def dirty_services(ws: dict) -> list[tuple[str, list[str]]]:
    """Сервисы, где после сессии изменены отслеживаемые файлы или сдвинут HEAD. Неотслеживаемые (сборка, карта AC) не в счёт."""
    out = []
    for name, info in ws.get("services", {}).items():
        path = ws["meta"] / info["dir"]
        raw = subprocess.run(["git", "-C", str(path), "status", "--porcelain", "--untracked-files=no"], capture_output=True, text=True).stdout
        files = [line[3:] for line in raw.splitlines() if line[3:]]  # без strip: первый знак статуса бывает пробелом
        if info.get("head") and git(path, "rev-parse", "HEAD", check=False) != info["head"]:
            files.append("HEAD сдвинут коммитом")
        if files:
            out.append((name, files))
    return out


def final_paths(meta: Path, head: str) -> set[str]:
    """Сравнить рабочее дерево с исходным коммитом независимо от чернового индекса роли."""
    with tempfile.TemporaryDirectory(prefix="sdlc-diff-") as directory:
        env = dict(os.environ, GIT_INDEX_FILE=str(Path(directory) / "index"))
        git_cmd = ["git", "-c", "core.filemode=true", "-C", str(meta)]
        subprocess.run([*git_cmd, "read-tree", head], env=env, check=True)
        paths = set()
        for args in (["diff", "--no-renames", "--name-only", "-z", head],
                     ["ls-files", "--others", "--exclude-standard", "-z"]):
            raw = subprocess.check_output([*git_cmd, *args], env=env)
            paths.update(os.fsdecode(path) for path in raw.split(b"\0") if path)
        return paths


def import_results(ws: dict, knowledge: Path, cid: str, role: str | None = None, strict: bool = False,
                   attested: dict | None = None, checkout_bytes=None, after_install=None) -> tuple[list[str], list[str]]:
    """Перенести из копии файлы своего change. Возвращает (перенесено, нарушения).

    Ревьюеры и Verifier файлы не правят: агент OpenCode запрещает им правку, но оболочка остаётся, поэтому итог
    сверяется и здесь — изменённые spec.yaml и status.yaml, а у Verifier ещё и код сервиса, — нарушение, ничего не переносится.
    """
    meta, root = ws["meta"], repo_root(knowledge)
    allowed = (knowledge.resolve().relative_to(root) / "requirements" / cid).as_posix() + "/"
    if attested is not None:
        # Изменения рабочего дерева относительно исходного коммита. Черновики в индексе не являются выходом роли.
        paths = final_paths(meta, ws["head"])
        changed = {("M", rel) for rel in paths}
    else:
        changed = set()
        raw = subprocess.run(["git", "-C", str(meta), "status", "--porcelain", "--untracked-files=all", "-z"], capture_output=True, text=True).stdout
        for line in raw.split("\0"):  # без strip: первый знак статуса бывает пробелом
            if line[3:]:
                changed.add((line[:2].strip(), line[3:]))
        if git(meta, "rev-parse", "HEAD") != ws["head"]:
            changed |= {("M", f) for f in git(meta, "diff", "--name-only", ws["head"], "HEAD").splitlines()}
    moved, violations = [], []
    # При нативном исполнении опись выдал проверяющий. Читаем каждый передаваемый файл ровно один раз.
    # Этим же буфером проверяются журнал и контрольная сумма, затем он переносится в канонический каталог.
    verified_bytes = {}
    if attested is not None:
        if set(attested) != {rel for _, rel in changed}:
            return moved, ["после проверки изменился состав файлов нативной роли"]
        for status, rel in changed:
            src = meta / rel
            if attested[rel] is None:
                if src.is_symlink() or (src.exists() and not src.is_dir()):
                    return moved, [f"файл {rel} не соответствует проверенному удалению"]
                continue
            if "D" in status or src.is_symlink() or not src.is_file() or src.resolve() != src:
                return moved, [f"тип файла {rel} отличается от проверенного"]
            data = src.read_bytes()
            mode = 0o755 if src.stat().st_mode & 0o100 else 0o644
            if [mode, hashlib.sha256(data).hexdigest()] != attested[rel]:
                return moved, [f"изменились проверенные байты или режим {rel}"]
            verified_bytes[rel] = data
    if role in READ_ONLY:
        own = [rel for _, rel in changed if rel.startswith(allowed) and rel[len(allowed):] in ("spec.yaml", "status.yaml")]
        violations += [f"роль {role} правит {rel}: ревьюер и Verifier файлы change не правят — правку делает SA или Dev" for rel in own]
        if role == "verifier":
            violations += [f"Verifier изменил код сервиса {name}: {', '.join(files[:5])}" for name, files in dirty_services(ws)]
        if violations:
            return moved, violations
    # Сначала проверяется весь набор файлов своего change, потом он применяется целиком: частично перенесённого
    # результата не бывает. Файл вне change — нарушение, но переносу своих файлов он не мешает.
    todo, outside = [], []
    receiver = {}
    for status, rel in sorted(changed):
        if not rel.startswith(allowed):
            outside.append(f"изменён файл вне своего change: {rel}")
            continue
        src, dst = meta / rel, root / rel
        base = base_bytes(meta, ws["head"], rel)
        if attested is not None and dst.is_dir() and not dst.is_symlink():
            if attested[rel] is not None:
                # Сохраняем файлы, добавленные получателем в заменяемый каталог.
                retained = [child for child in dst.rglob("*") if (child.is_symlink() or not child.is_dir())
                            and (child.relative_to(root).as_posix() not in attested
                                 or attested[child.relative_to(root).as_posix()] is not None)]
                if retained:
                    violations.append(f"конфликт: в заменяемом каталоге {rel} появился файл {retained[0].relative_to(root)}")
                    continue
            # У Git-дерева нет байтов исходного файла в этой точке.
            if git(meta, "cat-file", "-t", ws["head"] + ":" + rel, check=False) == "tree":
                base = None
        current = dst.read_bytes() if dst.is_file() else None
        if attested is not None and current is not None:
            receiver[dst] = (dst.stat().st_mode & 0o777, hashlib.sha256(current).hexdigest())
        if attested is not None and current is not None and base is not None and current != base:
            # При eol=crlf или другом checkout-фильтре байты рабочей копии отличаются от blob.
            checkout = subprocess.run(["git", "-C", str(root), "cat-file", "--filters", "--path=" + rel,
                                       ws["head"] + ":" + rel], capture_output=True)
            if checkout.returncode == 0 and checkout.stdout == current:
                base = current
        if (attested[rel] is None if attested is not None else "D" in status or not src.exists()):
            # Производные документы change собираются из спеки: story или участник ушли из спеки — их документ исчезает.
            # Остальные файлы change роль не удаляет.
            if not rel.startswith(f"{allowed}docs/"):
                violations.append(f"удалён файл change: {rel}")
            elif current != base:
                violations.append(f"конфликт: {rel} изменён в исходном дереве после создания копии, а сессия его удалила")
            else:
                todo.append((None, dst, rel))
            continue
        if current != base:
            # Аренда держит диспетчер, но не человека: правка в исходном дереве за время сессии не затирается.
            violations.append(f"конфликт: {rel} изменён в исходном дереве после создания копии — результат сессии не перенесён, "
                              "версия роли осталась в копии")
            continue
        if rel.endswith("/events.jsonl"):
            body = verified_bytes[rel] if attested is not None else src.read_bytes()
            if base is not None and not body.startswith(base):
                violations.append(f"журнал событий переписан, а не дописан: {rel}")
                continue
            if role:
                violations += [f"{rel}: {e}" for e in foreign_events(body[len(base or b""):], role)]
        todo.append((src, dst, rel))
    if violations or (strict and outside):
        return moved, outside + violations
    if attested is not None and todo:
        installed_bytes = verified_bytes if checkout_bytes is None else checkout_bytes
        installed_entries = attested if checkout_bytes is None else {
            rel: [value[0], hashlib.sha256(checkout_bytes[rel]).hexdigest()] if value else None
            for rel, value in attested.items()
        }
        problem = install_verified_files(root, todo, installed_bytes, installed_entries, receiver, after_install)
        if problem:
            return [], outside + [problem]
        return [rel for _, _, rel in todo], outside
    for src, dst, rel in todo:
        if src is None:
            dst.unlink(missing_ok=True)
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
        moved.append(rel)
    return moved, outside


def rename_unoccupied(src: Path, dst: Path) -> None:
    """Установить запись, только если имя назначения свободно в момент переименования."""
    libc = ctypes.CDLL(None, use_errno=True)
    source, destination = os.fsencode(src), os.fsencode(dst)
    if sys.platform == "darwin" and hasattr(libc, "renamex_np"):
        result = libc.renamex_np(source, destination, 4)  # RENAME_EXCL
    elif sys.platform.startswith("linux") and hasattr(libc, "renameat2"):
        result = libc.renameat2(-100, source, -100, destination, 1)  # AT_FDCWD, RENAME_NOREPLACE
    else:
        raise OSError(errno.ENOTSUP, "платформа не поддерживает атомарное переименование без замены")
    if result:
        error = ctypes.get_errno()
        raise OSError(error, os.strerror(error), str(dst))


def check_displaced_tree(old: Path, destination: Path, expected: dict) -> None:
    """Сверить изъятое дерево перед установкой результата, пока его ещё можно вернуть целиком."""
    observed = {}
    pending = [old] if old.exists() or old.is_symlink() else []
    while pending:
        path = pending.pop()
        if path.is_symlink():
            raise OSError(f"обнаружена ссылка в изменённом дереве {destination}")
        if path.is_dir():
            children = list(path.iterdir())
            if children and not os.access(path, os.W_OK | os.X_OK):
                raise OSError(f"каталог {destination / path.relative_to(old)} не разрешает удаление содержимого")
            pending.extend(children)
        elif path.is_file():
            observed[destination / path.relative_to(old)] = (path.stat().st_mode & 0o777, hashlib.sha256(path.read_bytes()).hexdigest())
        else:
            raise OSError(f"неожиданный тип пути в дереве {destination}")
    if observed != expected:
        raise OSError(f"получатель изменил файлы во время установки {destination}")


def install_verified_files(root, todo, verified_bytes, attested, receiver, after_install=None):
    """Подготовить байты до изменения получателя и вернуть прежние пути при ошибке установки."""
    # Один переход файл ↔ каталог представлен несколькими путями Git. Заменяем самую
    # верхнюю запись группы, чтобы не потерять файлы при неполном удалении её каталога.
    destinations = {dst for _, dst, _ in todo}
    tops = sorted(path for path in destinations if not any(parent in destinations for parent in path.parents))
    # Архив открытых редактором файлов готовим на том же томе до первой видимой замены.
    history = Path(git(root, "rev-parse", "--absolute-git-dir")) / "sdlc-import-history"
    try:
        history.mkdir(mode=0o700, exist_ok=True)
        if history.stat().st_dev != root.stat().st_dev:
            return f"для атомарной доставки архив {history} и рабочее дерево должны лежать на одном томе"
        temp = Path(tempfile.mkdtemp(dir=history, prefix=".sdlc-import-"))
    except OSError as exc:
        return f"не удалось подготовить архив исходных файлов {history}: {exc}"
    keep_backup = False
    try:
        staged, backup = temp / "new", temp / "old"
        moved, installed, created = [], [], []
        try:
            for src, _, rel in todo:
                if src is not None:
                    staged_file = staged / rel
                    staged_file.parent.mkdir(parents=True, exist_ok=True)
                    staged_file.write_bytes(verified_bytes[rel])
                    staged_file.chmod(attested[rel][0])
            for dst in tops:
                rel = dst.relative_to(root)
                old, new = backup / rel, staged / rel
                # В рабочем дереве получателя не переходим по ссылкам.
                if dst.resolve() != dst:
                    raise OSError(f"изменён тип пути получателя {rel}")
                parent = dst.parent
                needed = []
                while not parent.exists():
                    needed.append(parent)
                    parent = parent.parent
                if not parent.is_dir():
                    raise OSError(f"каталог получателя недоступен: {parent}")
                for parent in reversed(needed):
                    parent.mkdir()
                    created.append(parent)
                if dst.exists():
                    old.parent.mkdir(parents=True, exist_ok=True)
                    dst.rename(old)
                    moved.append((old, dst))
                expected = {path: value for path, value in receiver.items() if path.is_relative_to(dst)}
                check_displaced_tree(old, dst, expected)
                if dst.exists() or dst.is_symlink():
                    raise OSError(f"получатель повторно создал путь {rel} во время установки")
                if new.exists():
                    rename_unoccupied(new, dst)
                    installed.append((dst, new))
            if after_install:
                after_install()
        except (OSError, Stop, subprocess.CalledProcessError) as exc:
            conflicts = {}
            delivered = {root / rel: tuple(entry) for rel, entry in attested.items() if entry is not None}
            for dst, new in reversed(installed):
                try:
                    dst.rename(new)
                    intended = {path: value for path, value in delivered.items() if path.is_relative_to(dst)}
                    check_displaced_tree(new, dst, intended)
                except OSError as error:
                    conflicts[dst] = str(error)
                    # Возвращаем редакцию получателя на видимый путь. Исходная версия останется в old/.
                    if new.exists() and not dst.exists() and not dst.is_symlink():
                        try:
                            rename_unoccupied(new, dst)
                        except OSError as error:
                            conflicts[dst] = str(error)
            for old, dst in reversed(moved):
                if dst in conflicts:
                    continue
                try:
                    if dst.exists() or dst.is_symlink():
                        raise OSError(f"путь получателя появился во время восстановления: {dst}")
                    rename_unoccupied(old, dst)
                except OSError as error:
                    conflicts[dst] = str(error)
            for parent in reversed(created):
                if any(path.is_relative_to(parent) for path in conflicts):
                    continue
                try:
                    parent.rmdir()
                except OSError as error:
                    conflicts[parent] = str(error)
            if conflicts:
                keep_backup = True
                detail = ", ".join(f"{path}: {reason}" for path, reason in conflicts.items())
                return f"конфликт восстановления после ошибки {exc}: {detail}; все версии сохранены в рабочем дереве и {temp}"
            return f"не удалось перенести проверенный набор файлов: {exc}"
    finally:
        # Даже после замены открытый дескриптор может получить позднюю запись.
        if not keep_backup and not moved and not any(new.exists() for _, new in installed):
            shutil.rmtree(temp)
    return None


def base_bytes(meta: Path, head: str, rel: str) -> bytes | None:
    """Файл копии на коммите, с которого она создана; None — файла тогда не было."""
    r = subprocess.run(["git", "-C", str(meta), "show", f"{head}:{rel}"], capture_output=True)
    return r.stdout if r.returncode == 0 else None


def foreign_events(added: bytes, role: str | None) -> list[str]:
    """Записи журнала, которых сессия роли писать не вправе: чужая роль, запись «человека», переход, восстановленная история."""
    errors = []
    for n, line in enumerate(added.decode("utf-8", errors="replace").splitlines(), 1):
        if not line.strip():
            continue
        try:
            ev = json.loads(line)
        except json.JSONDecodeError:
            errors.append(f"новая запись {n} не разбирается как JSON")
            continue
        actor = ev.get("actor") or {}
        eid = ev.get("event_id") or f"запись {n}"
        if ev.get("kind") == "status-transition":
            errors.append(f"{eid}: переход между стадиями записан сессией роли — переходы выполняет человек или диспетчер")
        elif actor.get("agent") is not True:
            errors.append(f"{eid}: запись от имени человека сделана сессией роли")
        elif actor.get("role") not in (role, "system"):
            errors.append(f"{eid}: запись роли {actor.get('role')} сделана сессией роли {role}")
        elif "trust" in ev:
            errors.append(f"{eid}: признак trust ставит только экспорт истории v3")
    return errors


def commit_results(knowledge: Path, cid: str, message: str) -> list[str]:
    """Закоммитить каталог своего change. Возвращает нарушения: отказ хука оставляет правки в дереве."""
    root = repo_root(knowledge)
    path = str((knowledge.resolve() / "requirements" / cid).relative_to(root))
    with COMMIT_LOCK:
        git(root, "add", "--", path)
        r = subprocess.run(["git", "-C", str(root), "commit", "-q", "-m", message, "--", path], capture_output=True, text=True)
    return [] if r.returncode == 0 else [f"коммит результата отклонён: {(r.stdout + r.stderr).strip()[-300:]}"]


def publish_role_output(knowledge: Path, cid: str, publication: Path, base: str, committed: bool) -> list[str]:
    """Доставить утверждённые файлы и, если запрошено, перевести ветку на их готовый коммит."""
    root = repo_root(knowledge)
    with COMMIT_LOCK:
        if git(root, "rev-parse", "HEAD") != base:
            return ["после подготовки результата изменилась вершина ветки получателя"]
        # Здесь уже отработали штатные role_run, refresh_docs и обычные хуки коммита.
        paths = final_paths(publication, base)
        outputs, baseline, materialized = {}, {}, {}
        head = git(publication, "rev-parse", "HEAD")
        if committed and git(publication, "rev-parse", head + "^") != base:
            return ["проверенный коммит результата не является прямым потомком входной версии"]
        for rel in paths:
            src = publication / rel
            if src.is_symlink() or src.resolve() != src:
                return [f"ссылка в итоговом результате роли: {rel}"]
            if src.is_file():
                data = src.read_bytes()
                mode = 0o755 if src.stat().st_mode & 0o100 else 0o644
                if committed and base_bytes(publication, head, rel) != data:
                    return [f"Git-преобразование изменило заверенные байты {rel}; исходный отчёт сохранён"]
                outputs[rel] = [mode, hashlib.sha256(data).hexdigest()]
                if committed:
                    materialized[rel] = subprocess.check_output([
                        "git", "-C", str(publication), "cat-file", "--filters", "--path=" + rel, head + ":" + rel])
            else:
                outputs[rel] = None
            previous = root / rel
            if committed and previous.is_file() and not previous.is_symlink():
                # Исходное рабочее представление может содержать LF даже при eol=crlf.
                baseline[rel] = previous.read_bytes()

        def advance_branch():
            # Это собственная копия диспетчера. Все файлы для переноса уже подготовлены,
            # а резерв для отката у получателя существует до успешного перемещения ветки.
            git(publication, "checkout", "-q", "--force", "--detach", base)
            try:
                for rel, previous in baseline.items():
                    target = publication / rel
                    if target.is_file() and target.read_bytes() != previous:
                        target.write_bytes(previous)
                if git(root, "rev-parse", "HEAD") != base:
                    raise Stop(f"вершина получателя изменилась во время доставки; проверенный коммит {head} сохранён")
                git_dir = git(root, "rev-parse", "--absolute-git-dir")
                git(root, "--git-dir=" + git_dir, "--work-tree=" + str(publication),
                    "merge", "--ff-only", "--no-edit", head)
            except (OSError, Stop, subprocess.CalledProcessError):
                git(publication, "checkout", "-q", "--force", "--detach", head)
                for rel, output in outputs.items():
                    if output is not None:
                        target = publication / rel
                        original = base_bytes(publication, head, rel)
                        if target.read_bytes() != original:
                            target.write_bytes(original)
                raise

        _, errors = import_results({"meta": publication, "head": base}, knowledge, cid, strict=True,
                                   attested=outputs, checkout_bytes=materialized if committed else None,
                                   after_install=advance_branch if committed else None)
        return errors


# --- сессия -------------------------------------------------------------------------------------------------------

def legacy_prompt(role: str, ch: Change, stage: str) -> str:
    """Разбор ADR без decider, которых задание петли не называет: открытые иных видов — SA, предложенные без проверяющего — ревьюер.

    Перечень — по ID из текущего снимка, без общих слов. Открытый вопрос другой стадии SA отвечает тоже: иначе гейт в
    следующую стадию не пустит, а подтвердит ответ ревьюер той стадии. Вопрос с явным владельцем-ревьюером другой
    стадии ревьюер здесь не трогает: его проверят там.
    """
    import review_loop
    kind = review_loop.SA_QUESTION[stage]
    listed = lambda found: ", ".join(f"`{d.get('id')}` ({d.get('kind')})" for d in found)  # noqa: E731
    if role == "sa":
        found = [d for d in ch.decisions() if d.get("status") == "open" and not next_step.is_human(d) and d.get("kind") != kind]
        if not found:
            return ""
        return (f"Кроме вопросов вида `{kind}`, разбери открытые ADR без `decider`: {listed(found)}. "
                "Вопрос факта ответь по коду сервисов и источникам со ссылкой файл:строку, ответ запиши в тело и поставь `status: proposed`. "
                "Нужен выбор человека — поставь `decider` (роль решающего), в теле — варианты и рекомендацию, статус оставь `open`. "
                "Ответ на вопрос другой стадии подтвердит её ревьюер у себя.\n")
    found = [d for d in ch.decisions() if d.get("status") == "proposed" and not next_step.is_human(d)
             and next_step.reviewer_stage(d) in (None, stage) and d.get("kind") != kind]
    if not found:
        return ""
    return (f"Кроме вопросов вида `{kind}`, проверь предложенные (`proposed`) без `decider` ADR других видов, которые ждут "
            f"проверки на этой стадии: {listed(found)}. Подтверждается кодом, контрактом или документом — `accepted` со ссылкой в теле; "
            "не подтверждается — `open` с причиной; по существу это выбор человека — оставь `open` и поставь `decider`, "
            "в теле — варианты и рекомендацию.\n")


def prompt(role: str, row: dict, ws: dict, target: str) -> str:
    cid, stage = row["id"], row["stage"]
    rel = os.path.relpath(ws["knowledge"], ws["meta"])
    svc = "; ".join(f"`{name}` — `{s['dir']}` (ветка `{s['branch']}`, целевая ветка `{s.get('target', target)}`)"
                    for name, s in ws["services"].items())
    where = f"Change `{cid}`, каталог знаний `{rel}/`, стадия `{stage}`. " + (f"Репозитории сервисов: {svc}. " if svc else "")
    for name, service in ws["services"].items():
        if pin := service.get("pin"):
            where += (f"Проверяемый MR {pin['mr']}, HEAD {pin['source_sha']}, целевой SHA {pin['target_sha']}. "
                      f"Совместная сборка для отдельной приёмки: {pin.get('joint_sha', 'не задана')}. ")
    tail = "Гейты запускай из корня репозитория знаний: `bash .sdlc/gates/run <гейт> …`. Статус change не меняй, решений за людей не записывай.\n"
    sync = sync_prompt(cid, rel) if role == "sa" and next_step.intake_gap(Change(ws["knowledge"], cid), stage) else ""
    if role == "sa" and stage == "draft":
        return draft_prompt(cid, rel) + sync + CHUNKED + (f"Репозитории сервисов: {svc}. " if svc else "") + tail
    if role == "sa" and stage == "rework":
        return (f"Ты — SA (скилл `sa`). {where}Требования возвращены на доработку: что именно доработать, записано в пакете входа.\n"
                + binding_prompt(row.get("blockers") or []) + sync + CHUNKED + tail)
    if role in ("sa", "sa-reviewer", "qa-reviewer"):
        import review_loop
        known = review_loop.SA_QUESTION if role == "sa" else review_loop.STAGES
        review_stage = stage if stage in known else REVIEW_STAGE.get(role, "qa-review")
        rnd = sum(1 for e in Change(ws["knowledge"], cid).events() if e.get("kind") == "verdict" and (e.get("stage") or {}).get("to") == review_stage) + 1
        # Путь в задании — относительный, от корня копии: абсолютный путь исходного дерева в песочнице не существует.
        text = review_loop.prompt(role, review_stage, Change(ws["knowledge"], cid), rnd, knowledge=f"{rel}/")
        text += legacy_prompt(role, Change(ws["knowledge"], cid), review_stage)
        if role == "sa":
            text += binding_prompt(row.get("blockers") or []) + sync + CHUNKED
        return text + (f"Репозитории сервисов: {svc}. " if svc else "") + tail
    if role == "arch":
        import review_loop
        # Повторное ревью архитектор получает с той же выжимкой по своему последнему вердикту; первый цикл — без неё.
        brief = review_loop.extract(Change(ws["knowledge"], cid), "arch-review", "arch", "arch-finding", knowledge=f"{rel}/")
        return (f"Ты — архитектор-ревьюер (скилл `arch-review`), у тебя пустой контекст; автору не верь. {where}"
                + brief + legacy_prompt("arch", Change(ws["knowledge"], cid), "arch-review")
                + "Проведи ревью по скиллу и запиши вердикт. " + tail)
    if role == "verifier" and (return_packet := row.get("return_review")):
        others = sorted(set(ws["services"]) - {return_packet["service"]})
        rest = ("По остальным сервисам проведи полное ревью: " + ", ".join(others) + ".\n") if others else ""
        return (f"Ты — независимый Verifier (скилл `verifier`). {where}\n"
                + return_review.brief(return_packet) + rest + "Квитанции проверок лежат в ../return-checks/. "
                + "Запиши собственный вердикт по каждому сервису. Код не правь.\n" + tail)
    return (f"Ты — Verifier (скилл `verifier`), у тебя пустой контекст. {where}Проверь diff ветки change против целевой ветки по скиллу "
            "и запиши вердикт по каждому сервису. Код не правь. Что мешает переходу сейчас: " + "; ".join(row.get("blockers") or [])[:800] + "\n" + tail)


def sync_prompt(cid: str, rel: str) -> str:
    """Задание SA привести спеку к обновлённому пакету входа: правила те же, что у черновика, решений за человека нет."""
    base = f"{rel}/requirements/{cid}"
    return (f"Пакет входа `{base}/notes/intake/` обновился после прошлой работы SA над спекой (или сверка с ним не записана). "
            f"Что изменилось, покажет `git log --stat -- {base}/notes/intake/`; начни с `README.md` пакета. Человека в этой сессии "
            "нет: вопросов не задавай.\n"
            "Приведи `spec.yaml` и ADR в соответствие с пакетом:\n"
            "- Факт попадает в спеку только со ссылкой на файл пакета или на код сервиса (файл:строка)."
            f" Ссылку на источник записывай не в текст требования, а в трассировку `{base}/notes/sources.md` (поле спеки — источник): из текста спеки собираются публичные документы, а путей к файлам пакета и номеров ADR в них быть не должно.\n"
            "- Решение владельца из пакета, не оформленное ADR, — новый ADR `proposed` с `decider` и ссылкой на файл "
            "пакета в `source`; спеку пиши по нему, принятым оно станет после личной фиксации.\n"
            "- Существующим ADR с `decider` и `external-confirmation` статус не меняй и не закрывай их: что из них новое решение "
            "затрагивает (снимает, переносит в другой change), перечисли в новом ADR — статус сменит человек.\n"
            "- То, что пакет выносит из объёма, убери из требований и назови в `out_of_scope` с адресом, куда вынесено.\n"
            "- Файлы пакета не правь.\n"
            f"Проверь спеку "
            f"(`bash .sdlc/gates/run validate_knowledge {rel}`). Что изменил в спеке и по какому файлу пакета, допиши в "
            f"`{base}/notes/intake-sync.md`.\n")


CHUNKED = ("Большой файл правь частями: один раздел или одна story за шаг, точечной заменой фрагмента; после каждой части файл "
           "остаётся валидным. Не переписывай `spec.yaml` целиком одним ответом. Если шаг оборвался, повтори его меньшим фрагментом.\n")


def operator_note(notes: list[str], role: str) -> str:
    """Указание оператора роли на этот такт (`--note роль=файл`): решение человека о подходе, а не новое требование.

    Нужно, когда раунды между ролями не сходятся и TL меняет подход: задание роли дополняется его указанием, текст
    остаётся в журнале сессии рядом с заданием.
    """
    out = []
    for item in notes:
        who, sep, path = item.partition("=")
        if not sep or not path:
            raise Stop(f"--note {item!r}: нужен вид роль=файл")
        if who != role:
            continue
        try:
            text = Path(path).read_text(encoding="utf-8").strip()
        except OSError as e:
            raise Stop(f"--note {item!r}: файл не читается: {e}")
        if text:
            out.append(text)
    return ("\nУказание оператора на эту сессию (решение человека о подходе; полномочий роли не расширяет, статус change и решения "
            "за людей по-прежнему не твои):\n" + "\n\n".join(out) + "\n") if out else ""


def binding_prompt(blockers: list[str]) -> str:
    """Задание SA на привязку интеграций к контрактам: условие входа в ревью архитектуры, имя операции не выдумывается."""
    unbound = [b for b in blockers if next_step.UNBOUND in b]
    if not unbound:
        return ""
    return ("Переходу в следующую стадию мешают интеграции без привязки к контракту:\n" + "".join(f"- {b}\n" for b in unbound[:20]) +
            "Заполни у интеграции `api` — operationId или имя топика — только из существующего контракта: спецификации сервиса на "
            "целевой ветке, каталога контрактов или контракта поставщика в источниках change; в `contract` назови файл-источник. "
            "Имя не придумывай и под проверку не подгоняй: если контракта у интеграции ещё нет, оставь `api` пустым и проверь, что "
            "недостающий контракт назван во входе от смежной команды (ADR `external-confirmation`); нет такого ADR — заведи. "
            "Что привязано и что осталось без контракта, перечисли в конце ответа.\n")


def result_errors(ws: dict, cid: str) -> list[str]:
    """Ошибки проверки знаний по своему change в копии: с ними результат сессии не прошёл бы ни хук, ни следующий такт."""
    r = subprocess.run([sys.executable, str(GATES / "validate_knowledge.py"), str(ws["knowledge"])], capture_output=True, text=True)
    if r.returncode == 0:
        return []
    found = [line.strip()[2:].strip() for line in r.stdout.splitlines() if line.strip().startswith("- ")]
    own = [e for e in found if e.startswith((f"{cid}/", f"{cid}:"))]
    return own or ([] if found else [f"проверка знаний не выполнена: {(r.stdout + r.stderr).strip()[-300:]}"])


def repair_prompt(role: str, cid: str, rel: str, problems: list[str]) -> str:
    """Задание на исправление результата в той же копии: только названные ошибки, содержание не меняется."""
    return (f"Ты продолжаешь свою работу роли `{role}` по change `{cid}` (каталог знаний `{rel}/`). Проверка результата нашла "
            "ошибки — с ними он не будет принят:\n" + "".join(f"- {e}\n" for e in problems[:20]) +
            "Исправь только их: содержание требований, решений и вердиктов не меняй, новых вопросов не заводи. "
            "Если frontmatter не разбирается как YAML, причина обычно в двоеточии или кавычке внутри значения: возьми значение "
            "в одинарные кавычки. "
            f"Проверь результат: `bash .sdlc/gates/run validate_knowledge {rel}` — ошибок по `{cid}` быть не должно.\n")


def draft_prompt(cid: str, rel: str) -> str:
    """Задание SA на черновик спеки по пакету входа: без диалога, всё нерешённое — ADR для человека."""
    base = f"{rel}/requirements/{cid}"
    return (f"Ты — SA (скилл `sa`). Change `{cid}`, каталог знаний `{rel}/`, стадия `draft`. Человека в этой сессии нет: "
            "вопросов не задавай и ответа не жди.\n"
            f"Вход — пакет `{base}/notes/intake/`. Начни с `README.md` пакета: он называет объём, источники и уже принятые решения; "
            "остальные файлы пакета читай по его оглавлению. Файлы пакета не правь.\n"
            f"Напиши `{base}/spec.yaml` по схеме `.sdlc/schemas/requirement-package.schema.json` и стандарту требований скилла. "
            "Поля `id` и `route` не меняй.\n"
            "Правила сессии без человека:\n"
            "- Факт попадает в спеку только со ссылкой на файл пакета или на код сервиса (файл:строка). Чего нет в источниках — не требование."
            f" Ссылку на источник записывай не в текст требования, а в трассировку `{base}/notes/sources.md` (поле спеки — источник): из текста спеки собираются публичные документы, а путей к файлам пакета и номеров ADR в них быть не должно.\n"
            "- Всё, что скилл велит показать человеку или спросить у него (допущения, выбор варианта, маршрут, границы объёма), оформи "
            "ADR `open` с `decider`, вариантами и рекомендацией. За человека не решай и такой ADR не закрывай.\n"
            "- Решение владельца из пакета, не оформленное ADR, — ADR `proposed` с `decider` и ссылкой на файл пакета в `source`: "
            "принятым оно станет после личной фиксации.\n"
            "- Вход, которого ждём от смежной команды, — ADR `external-confirmation` с `confirm_by`. Открытые условия не выдавай за решённые.\n"
            "- Требование вне объёма пакета в спеку не добавляй: назови его в `out_of_scope`.\n"
            f"В конце проверь спеку "
            f"(`bash .sdlc/gates/run validate_knowledge {rel}`) и вход в ревью (`bash .sdlc/gates/run transition check {rel} {cid} sa-review`); "
            "ошибки исправь. "
            f"Запиши `{base}/notes/draft-report.md`: что вошло в спеку и из какого файла пакета, что не вошло и почему, список заведённых ADR.\n")


def watch(proc: subprocess.Popen, signals: list[Path], idle: int, timeout: int, poll: float = 5.0) -> str:
    """Ждать сессию: completed, error, timeout или stalled (нет новых записей дольше idle)."""
    started = last = time.monotonic()
    seen = {}
    while True:
        try:
            rc = proc.wait(timeout=poll)
            return "completed" if rc == 0 else "error"
        except subprocess.TimeoutExpired:
            pass
        now = time.monotonic()
        for p in signals:
            try:
                size = p.stat().st_size
            except OSError:
                continue
            if seen.get(p) != size:
                seen[p], last = size, now
        reason = "timeout" if now - started > timeout else "stalled" if now - last > idle else None
        if reason:
            try:
                os.killpg(proc.pid, signal.SIGTERM)
            except OSError:
                proc.terminate()
            try:
                proc.wait(timeout=20)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except OSError:
                    proc.kill()
            return reason


def runner_error(path: Path) -> str:
    """Последняя диагностика раннера. Не загружаем длинный журнал или обычные сообщения модели в задание роли."""
    with path.open("rb") as stream:
        size = stream.seek(0, os.SEEK_END)
        stream.seek(max(0, size - 32768))
        if size > 32768:
            stream.readline(32768)
        lines = stream.read(32768).decode("utf-8", errors="replace").splitlines()
    for line in reversed(lines):
        try:
            event = json.loads(line)
        except ValueError:
            if line.strip() and not line.lstrip().startswith(("{", "[")):
                return line.strip()[:500]
            continue
        if isinstance(event, dict) and event.get("type") == "error":
            error = event.get("error")
            if isinstance(error, dict):
                data = error.get("data")
                error = (data.get("message") if isinstance(data, dict) else None) or error.get("message") or error.get("name")
            if isinstance(error, str) and error.strip():
                return " ".join(error.split())[:500]
    return ""


def rejected_checks(ch: Change, events: list[dict], root: Path, head: str) -> list[dict]:
    """Последний исход каждого гейта или вердикта внутри конкретного запуска."""
    latest = {}
    for event in events:
        if event.get("kind") not in ("gate-result", "verdict", "stop"):
            continue
        key = (event["kind"], event.get("gate_id"), (event.get("actor") or {}).get("role"),
               (event.get("stage") or {}).get("to"), json.dumps((event.get("refs") or {}).get("service"), sort_keys=True))
        latest[key] = event
    rejected = []
    for event in latest.values():
        if event.get("kind") != "stop" and event.get("outcome") not in ("fail", "stop", "unknown"):
            continue
        check = {k: event[k] for k in ("event_id", "outcome", "reason") if k in event}
        check.setdefault("outcome", "stop")
        report = (event.get("refs") or {}).get("report")
        if isinstance(report, str):
            path = (ch.dir / report).resolve()
            if path.is_relative_to(ch.dir) and path.is_file() and git(root, "ls-tree", head, "--", f":(literal){path.relative_to(root)}"):
                check["report"] = path.relative_to(ch.dir).as_posix()
        rejected.append(check)
    return rejected


def selected_return(a, row):
    path = getattr(a, "return_plan", None)
    if path and row.get("role") == "verifier" and row.get("action", "run") == "run":
        plan, stamp = return_review.read_plan(path)
        if plan["change"] == row["id"]:
            return plan, stamp
    return None, None


def session(knowledge: Path, row: dict, runner: str, state: Path, a, out=print) -> dict:
    import role_run
    cid, role = row["id"], row["role"]
    ch = Change(knowledge, cid)
    result = {"id": cid, "role": role, "exit": None, "moved": [], "violations": [], "next": None}
    ttl = a.timeout + 600
    if getattr(a, "return_plan", None):
        ttl += a.timeout
    if not acquire(state, cid, role, ttl):
        result["exit"] = "leased"
        return result
    try:
        stamp = row.get("attempt") or dt.datetime.now().strftime("%Y%m%d-%H%M%S-%f")
        ws = workspace(state, knowledge, ch, role, stamp, a.target)
        prefix = state / "logs" / f"{cid}-{role}-{stamp}"
        prefix.parent.mkdir(parents=True, exist_ok=True)
        task = Path(str(prefix) + ".prompt.md")
        note = operator_note(getattr(a, "note", None) or [], role)
        expected = row.get("expected")
        if expected:
            inputs = expected["inputs"]
            expected_services = {name: info["head"] for name, info in inputs["services"].items()}
            actual_services = {name: info["head"] for name, info in ws["services"].items()}
            if (expected["head"] != ws["head"] or expected_services != actual_services
                    or inputs["note"] != hashlib.sha256(note.encode()).hexdigest()):
                result["exit"] = "stale"
                shutil.rmtree(ws["work"], ignore_errors=True)
                return result
        result["prompt"] = str(task)
        result["head"] = ws["head"]
        result["services"] = ws["services"]
        inputs = ""
        if row.get("attempt"):
            inputs = (f"\nПопытка {row['attempt']}. Снимок знаний {ws['head']}. "
                      f"Спека {Change(ws['knowledge'], cid).spec_sha256()}. "
                      f"Коммиты сервисов: {json.dumps(ws['services'], ensure_ascii=False)}.\n"
                      f"Открытые условия по next_step: {json.dumps(row['blockers'], ensure_ascii=False)}.\n"
                      f"Папка change в копии: {expected['change'] if expected else cid}. "
                      "Прочитай spec.yaml, status.yaml, decisions/ и относящиеся к шагу записи events.jsonl.\n"
                      f"Предыдущая попытка этого change: {json.dumps(row.get('previous'), ensure_ascii=False)}.\n")
        failure = row.get("prior_failure")
        if failure:
            proof = ws["work"] / f"attempt-{failure['attempt']}.json"
            proof.write_text(json.dumps(failure, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            inputs += (f"Квитанция попытки {failure['attempt']} в рабочей копии: {os.path.relpath(proof, ws['meta'])}.\n"
                       f"Причина: {failure['reason'][:2000]}\nДоказательства (полный список в квитанции): "
                       f"{json.dumps(failure['evidence'][:6], ensure_ascii=False)}\n"
                       f"Условие повтора: {failure['retry_condition']}\n")
        copy = Change(ws["knowledge"], cid)
        if role == "verifier":
            rework = T.verifier_rework(copy, copy.spec_sha256(), copy.last_transition_index("in-dev"))
            if rework:
                raise RevisionStop("; ".join(rework))
        plan, stamp = selected_return(a, row)
        if expected and stamp != expected["inputs"].get("return_plan"):
            raise RevisionStop("план возврата изменился после постановки в очередь")
        if plan:
            name = plan["service"]
            if copy.spec_sha256() != plan["spec_sha256"]:
                raise RevisionStop("возврат требует совпадающих SHA открытого MR, цели и требований")
            repo = ws["meta"] / ws["services"][name]["dir"]
            packet = return_review.prepare(plan, repo, copy.spec_path, state / "return-receipts", a.timeout)
            result["return_review"] = dict(packet, plan_sha256=stamp)
            if not packet["ready"]:
                result.update(exit="blocked", message="обязательная проверка возврата не завершена успешно",
                              work=str(ws["work"]))
                return result
            view = ws["work"] / "return-checks"
            view.mkdir()
            for index, (check_name, check) in enumerate(packet["checks"].items(), 1):
                for field, filename in (("junit", f"{index}.junit.xml"), ("receipt", f"{index}.receipt.json")):
                    dest = view / filename
                    shutil.copyfile(check[field], dest)
                    if return_review.receipts.digest(dest) != check[field + "_sha256"]:
                        raise RevisionStop(f"{check_name}: файл доказательства изменился во время передачи")
                check["workspace_report"] = f"{index}.junit.xml"
            (view / "index.json").write_text(json.dumps(result["return_review"], ensure_ascii=False))
            row = dict(row, return_review=packet)
        task.write_text(prompt(role, row, ws, a.target) + inputs + note, encoding="utf-8")
        before = len(copy.events())

        def launch(task: Path, prefix: Path) -> tuple[str, Path]:
            if plan and (return_review.read_plan(a.return_plan)[1] != stamp
                         or ch.spec_sha256() != plan["spec_sha256"]):
                raise RevisionStop("входы возврата изменились до запуска роли")
            log = Path(str(prefix) + ".jsonl")
            cmd = [part.format(work=str(ws["work"]), cwd=ws["meta"].name, prompt=str(task), out=str(prefix), role=role, id=cid,
                               agent=role_run.agent(role)) for part in shlex.split(runner)]
            with open(str(prefix) + ".stdout", "wb") as sink:
                proc = subprocess.Popen(cmd, stdout=sink, stderr=subprocess.STDOUT, start_new_session=True)
                exit_ = watch(proc, [log, copy.events_path], a.idle, a.timeout, a.poll)
            if expected:
                stdout = Path(str(prefix) + ".stdout")
                record = {"exit": exit_, "exit_code": proc.returncode, "stdout": str(stdout)}
                if log.is_file():
                    record["log"] = str(log)
                if exit_ == "error":
                    record["diagnostic"] = (runner_error(log) if log.is_file() else "") or runner_error(stdout)
                if exit_ in ("timeout", "stalled"):
                    record["limit_seconds"] = a.timeout if exit_ == "timeout" else a.idle
                result["runner"] = record
            if not log.is_file() and Path(str(prefix) + ".stdout").stat().st_size:
                shutil.copy(str(prefix) + ".stdout", log)
            return exit_, log

        result["exit"], log = launch(task, prefix)
        logs = [log]
        # Результат, который не пройдёт проверку знаний, остановил бы коммит и следующий такт. Роль получает перечень
        # ошибок и исправляет их в той же копии; попыток — не больше `--repairs`.
        problems = result_errors(ws, cid) if result["exit"] == "completed" else []
        rel = os.path.relpath(ws["knowledge"], ws["meta"])
        for n in range(1, getattr(a, "repairs", 1) + 1):
            if not problems:
                break
            fix = Path(f"{prefix}.repair-{n}.prompt.md")
            fix.write_text(repair_prompt(role, cid, rel, problems), encoding="utf-8")
            result["repairs"] = n
            result["exit"], log = launch(fix, Path(f"{prefix}.repair-{n}"))
            logs.append(log)
            if result["exit"] != "completed":
                break
            problems = result_errors(ws, cid)
        if expected and result["exit"] != "completed":
            result["work"] = str(ws["work"])
            return result
        if expected and not matches_checkpoint(knowledge, ch, expected, a.target):
            result.update(exit="error", violations=["во время работы роли изменились входы или рабочее дерево знаний"], work=str(ws["work"]))
            return result
        # Доверенный результат, учёт запуска и производные документы готовятся в отдельной
        # рабочей копии. Ввод из редактора получателя не должен попасть в Git-коммит роли.
        output_knowledge, output_change = knowledge, ch
        checked_paths = []
        if problems:
            result["violations"] = ["результат не проходит проверку знаний и не перенесён: " + "; ".join(problems[:5])]
        else:
            checked_paths, result["violations"] = import_results(ws, output_knowledge, cid, role, strict=bool(expected), attested=None)
            result["moved"] = checked_paths
        if expected and result["violations"]:
            result["work"] = str(ws["work"])
            return result
        added = copy.events()[before:]
        result["events"] = len(added)
        recorded = False
        # Пакет входа записывается таким, каким его видела сессия: обновление за время сессии останется несверенным.
        seen = copy.intake_sha256() if result["exit"] == "completed" and not result["violations"] else None
        for log in logs:
            if log.is_file():
                try:
                    recorded = True
                    role_run.record(output_change, role, log, harness=None, intake=(seen or False) if log == logs[-1] else False, exit_={"stalled": "timeout", "timeout": "timeout", "error": "error"}.get(result["exit"]),
                                    label=f"dispatch, {row['stage']}" + (", указание оператора" if note else ""), out=lambda *_: None)
                except role_run.Stop as e:
                    recorded = False
                    out(f"{cid}: расход сессии не записан: {e}")
        if checked_paths:
            T.refresh_docs(output_change)  # документы change собираются из перенесённой спеки и журнала: роль могла их не пересобрать
        # Запись расхода есть и у сессии без результата (обрыв, зависание): без коммита она оставила бы дерево грязным,
        # и следующий такт не прошёл бы проверку здоровья.
        needs_commit = a.commit and bool(result["events"] or checked_paths or recorded)
        if needs_commit and not result["violations"]:
            result["violations"] += commit_results(output_knowledge, cid, f"ai: обновить результаты проверки {cid} на стадии {row['stage']}")
        if expected and added and not result["violations"]:
            result["observed_head"] = git(knowledge, "rev-parse", "HEAD")
            result["rejected_checks"] = rejected_checks(ch, added, repo_root(knowledge), result["observed_head"])
        if not a.keep_work and not result["violations"] and (not row.get("attempt") or result["exit"] == "completed"):
            shutil.rmtree(ws["work"], ignore_errors=True)
        else:
            result["work"] = str(ws["work"])
        after = next_step.step(ch)
        result["next"] = after["waiting"]
    except RevisionStop as e:
        result["exit"], result["message"] = ("error" if result["exit"] else "stale"), str(e)
        result["violations"] = [str(e)]
        if "ws" in locals():
            result["work"] = str(ws["work"])
    except (Stop, ValueError, TypeError, KeyError, subprocess.CalledProcessError, OSError) as e:
        result["exit"], result["violations"] = "error", [f"сессия не запущена: {e}"]
    finally:
        release(state, cid)
    return result


def catalog_warnings(knowledge: Path, rows: list[dict]) -> list[str]:
    """Устаревшие и непроверенные снимки каталога контрактов у сервисов запускаемых change: роль читает их как вход."""
    import catalog_freshness as CF
    services = {s for r in rows for s in (Change(knowledge, r["id"]).spec().get("services") or [])}
    if not services:
        return []
    try:
        found = [r for r in CF.check(knowledge.resolve().parent, services) if r["state"] != "fresh"]
    except CF.Stop:
        return []
    return [f"каталог контрактов: {r['checksum']} — {r['why']}; сверяйтесь с кодом сервиса на {r.get('target', 'целевой ветке')}"
            for r in found]


def tick(knowledge: Path, a, out=print) -> int:
    state = state_dir(knowledge, a.state_dir)
    errors = health(knowledge, a.runner, a.health_cmd)
    if errors:
        out("STOP: проверка здоровья не пройдена, сессии не запускаются:\n - " + "\n - ".join(errors))
        return 3
    rows = plan(knowledge, a.routes, a.roles, a.budget_runs, state, a.human_queue, a.remind_after, a.escalate_after,
                fetch_age=a.fetch_age, advance=getattr(a, "advance", False), selected=getattr(a, "selected", None))
    moved_on = [advance(knowledge, r, state, a.commit) for r in rows if r["action"] == "advance"]
    todo = [r for r in rows if r["action"] == "run"][:a.max_parallel]
    skipped = [r for r in rows if r["action"] == "run"][a.max_parallel:]
    for r in skipped:
        r["action"], r["why"] = "held", f"предел параллелизма {a.max_parallel}: в следующий такт"
    out(render(rows))
    for line in moved_on:
        out(line)
    failed = sum(1 for line in moved_on if "не выполнен" in line or "не закоммичен" in line)
    for line in catalog_warnings(knowledge, todo):
        out(line)
    if not todo:
        return 1 if failed else 0
    with ThreadPoolExecutor(max_workers=a.max_parallel) as pool:
        results = list(pool.map(lambda r: session(knowledge, r, a.runner, state, a, out), todo))
    bad = 0
    for res in results:
        produced = res.get("events") or res["moved"]  # SA отвечает правкой спеки и ADR, событий не пишет
        ok = res["exit"] == "completed" and not res["violations"] and produced
        bad += not ok
        fixed = f", исправлений по проверке знаний {res['repairs']}" if res.get("repairs") else ""
        out(f"{res['id']}: сессия {res['role']} — {res['exit']}, новых событий {res.get('events', 0)}, перенесено файлов {len(res['moved'])}{fixed}; дальше: {res['next']}")
        for v in res["violations"]:
            out(f"  нарушение: {v}")
        if res["exit"] == "completed" and not produced:
            out("  сессия завершилась, но не оставила ни событий, ни правок своего change: смотрите журнал сессии")
    return 1 if bad or failed else 0


def advance_result(knowledge: Path, row: dict, state: Path, commit: bool, expected: dict | None = None,
                   fallback: str = "origin/dev") -> tuple[str, str]:
    """Выполнить переход, у которого выполнены условия и нет личного решения. Сессия по этому change — в следующий такт."""
    cid, target = row["id"], row["target"]
    if not acquire(state, cid, "dispatch", 600):
        return "leased", f"{cid}: переход в {target} не выполнен — идёт сессия"
    try:
        ch = Change(knowledge, cid)
        if expected and not matches_checkpoint(knowledge, ch, expected, fallback):
            return "stale", f"{cid}: входные данные изменились перед переходом"
        try:
            T.apply(ch, target, dict(ADVANCE_ACTOR), "условия перехода выполнены; переход выполнил диспетчер (--advance)")
        except T.Stop as e:
            return "blocked", f"{cid}: переход в {target} не выполнен — {str(e).splitlines()[0][:300]}"
        if commit:
            bad = commit_results(knowledge, cid, f"ai: перевести {cid} на стадию {target}")
            if bad:
                return "uncommitted", f"{cid}: переход в {target} выполнен, но не закоммичен — {bad[0]}"
        return "completed", f"{cid}: переход {row['stage']} → {target} выполнен" + ("" if commit else "; закоммитьте результат: следующий такт требует чистого дерева")
    finally:
        release(state, cid)


def advance(knowledge: Path, row: dict, state: Path, commit: bool) -> str:
    return advance_result(knowledge, row, state, commit)[1]


def plan_options(p):
    p.add_argument("--routes", default="fast,standard", help="маршруты для автозапуска через запятую или all")
    p.add_argument("--roles", default=",".join(RUNNABLE))
    p.add_argument("--budget-runs", type=int, default=4)
    p.add_argument("--human-queue", type=int, default=5)
    p.add_argument("--remind-after", type=float, default=24, help="часов ожидания человека до напоминания")
    p.add_argument("--escalate-after", type=float, default=72, help="часов ожидания человека до эскалации TL")
    p.add_argument("--fetch-age", type=float, default=24, help="часов с последнего git fetch чекаута сервиса до предупреждения")
    p.add_argument("--json", action="store_true")
    p.add_argument("--advance", action="store_true",
                   help="выполнять переходы в sa-review, qa-review и arch-review, когда их условия выполнены (маршрут — из --routes)")


def runner_options(p):
    p.add_argument("--return-plan", type=Path,
                   help="операторский JSON возврата для одной истории, проверки выполняются до запуска Verifier")
    p.add_argument("--runner", default=os.environ.get("SDLC_DISPATCH_RUNNER"))
    p.add_argument("--idle", type=int, default=900)
    p.add_argument("--timeout", type=int, default=5400)
    p.add_argument("--poll", type=float, default=5.0, help=argparse.SUPPRESS)
    p.add_argument("--target", default="origin/dev", help="целевая ветка сервиса без процедуры catalog/release/<сервис>.yaml")
    p.add_argument("--health-cmd")
    p.add_argument("--repairs", type=int, default=1,
                   help="сколько раз вернуть роли результат, не прошедший проверку знаний (0 — не возвращать)")
    p.add_argument("--keep-work", action="store_true", help="не удалять копию после сессии")
    p.add_argument("--note", action="append", default=[], metavar="РОЛЬ=ФАЙЛ",
                   help="указание оператора роли на этот такт: текст файла дописывается к заданию сессий этой роли")
    p.add_argument("--commit", action="store_true", help="закоммитить результат сессии без нарушений (без push)")


def main(argv=None) -> int:
    args = sys.argv[1:] if argv is None else list(argv)
    if args[:1] == ["report-copy"]:
        import report_copy
        return report_copy.cli("dispatch", args[1:])
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("plan", "tick", "leases"):
        p = sub.add_parser(name)
        p.add_argument("knowledge", type=Path)
        p.add_argument("--state-dir", type=Path, help="каталог состояния вне репозитория: аренды, копии, журналы сессий")
        if name == "leases":
            p.add_argument("--release", metavar="ID", help="снять аренду вручную")
            continue
        plan_options(p)
        scope_options(p)
        if name == "tick":
            runner_options(p)
            p.add_argument("--max-parallel", type=int, default=1)
    a = ap.parse_args(argv)
    if not (a.knowledge / "requirements").is_dir():
        print(f"STOP: нет каталога {a.knowledge / 'requirements'}")
        return 2
    try:
        state = state_dir(a.knowledge, a.state_dir)
    except Stop as e:
        print(f"STOP: {e}")
        return 2
    if a.cmd == "leases":
        if a.release:
            release(state, a.release, manual=True)
            print(f"аренда {a.release} снята")
        for lease in leases(state):
            left = int(lease.get("expires", 0) - time.time())
            print(f"{lease.get('change')}: {lease.get('role')}, pid {lease.get('pid')} на {lease.get('host')}, " + (f"ещё {left} с" if lease["alive"] else "зависла — будет снята"))
        return 0
    try:
        a.selected = selected_changes(a.knowledge, a.change, a.epic)
    except (Stop, ValueError) as e:
        print(f"STOP: {e}")
        return 2
    a.routes = set(a.routes.split(","))
    a.roles = set(a.roles.split(","))
    unknown = a.roles - set(RUNNABLE)
    if unknown:
        print(f"STOP: диспетчер не запускает роли {', '.join(sorted(unknown))}; доступны: {', '.join(RUNNABLE)}")
        return 2
    if a.cmd == "plan":
        rows = plan(a.knowledge, a.routes, a.roles, a.budget_runs, state, a.human_queue, a.remind_after, a.escalate_after,
                    fetch_age=a.fetch_age, advance=a.advance, selected=a.selected)
        print(json.dumps(rows, ensure_ascii=False, indent=1) if a.json else render(rows))
        return 0
    if not a.runner:
        print("STOP: укажите --runner или SDLC_DISPATCH_RUNNER")
        return 2
    if a.max_parallel < 1:
        print("STOP: --max-parallel — положительное число")
        return 2
    return tick(a.knowledge, a)


if __name__ == "__main__":
    sys.exit(main())
