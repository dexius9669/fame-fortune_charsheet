"""Общие операции над change в раскладке knowledge/requirements/<id>/.

Никакой логики процесса здесь нет — только чтение/запись артефактов и хэши.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import re
from pathlib import Path

import yaml

try:
    import fcntl
except ImportError:  # вне POSIX блокировки нет: запись остаётся как была, одним процессом
    fcntl = None

FM = re.compile(r"\A---\n(.*?)\n---\n", re.S)
TERMINAL_ADR = {"accepted", "rejected", "superseded", "deferred"}
NUMBERED = re.compile(r"^(?P<prefix>.+/)(?P<n>\d{3,})$")


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).astimezone().isoformat(timespec="seconds")


def jsonable(x):
    if isinstance(x, dict):
        return {k: jsonable(v) for k, v in x.items()}
    if isinstance(x, list):
        return [jsonable(v) for v in x]
    if isinstance(x, (dt.date, dt.datetime)):
        return x.isoformat()
    return x


def load_yaml(p: Path):
    return jsonable(yaml.safe_load(p.read_text(encoding="utf-8")) or {})


def dump_yaml(d) -> str:
    return yaml.safe_dump(d, allow_unicode=True, sort_keys=False, width=120)


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def release_procedure(knowledge: Path, service: str) -> tuple[Path, dict]:
    """Процедура выпуска сервиса из каталога репозитория знаний: catalog/release/<сервис>.yaml.

    Опорные ветки для записи результата гейта (цель, ветка релиза, база сравнения) берутся только отсюда. Пока их
    задавал вызывающий, гейт проходили, назвав целью собственную ветку или подложив файл процедуры (ревью 18.11.2026,
    H3, H8, H9). ValueError — процедуры нет или она не про этот сервис.
    """
    path = Path(knowledge).resolve().parent / "catalog" / "release" / f"{service}.yaml"
    if not path.is_file():
        raise ValueError(f"нет процедуры сервиса {service} ({path.parent.parent.name}/release/{path.name} в репозитории знаний): "
                         "опорные ветки для записи гейта берутся только из неё — заведите файл с ключами service и target")
    cfg = load_yaml(path)
    if not isinstance(cfg, dict) or cfg.get("service") != service:
        raise ValueError(f"{path.name}: ожидается словарь с service: {service}")
    return path, cfg


def anchor(knowledge: Path, service: str, key: str, default: str | None = None) -> str:
    """Опорная ветка сервиса вида origin/<ветка>: ключ процедуры target или release_from."""
    _, cfg = release_procedure(knowledge, service)
    name = cfg.get(key) or default
    if not name:
        raise ValueError(f"catalog/release/{service}.yaml: нет ключа {key}")
    return f"{cfg.get('remote') or 'origin'}/{name}"


INTAKE = "notes/intake/README.md"
SEED_OPTIONAL = ("why", "stories")  # чего в спеке заготовки ещё нет: их пишет SA по пакету входа


class Change:
    """requirements/<id>/ — пути, артефакты, события."""

    def anchor_service(self, service: str | None) -> str:
        """Сервис, чья процедура задаёт опорные ветки: названный либо единственный в спеке."""
        services = self.spec().get("services") or []
        if service:
            return service
        if len(services) != 1:
            raise ValueError("change нескольких сервисов: укажите --service")
        return services[0]

    def __init__(self, knowledge: Path, cid: str):
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", cid):
            raise ValueError(f"недопустимый change-id: {cid!r}")
        self.knowledge = Path(knowledge).resolve()
        self.id = cid
        self.dir = self.knowledge / "requirements" / cid
        self.spec_path = self.dir / "spec.yaml"
        self.status_path = self.dir / "status.yaml"
        self.events_path = self.dir / "events.jsonl"
        self.decisions_dir = self.dir / "decisions"

    # --- артефакты -------------------------------------------------------
    def exists(self) -> bool:
        return self.spec_path.is_file()

    def spec(self) -> dict:
        return load_yaml(self.spec_path)

    def spec_sha256(self) -> str:
        return sha256_bytes(self.spec_path.read_bytes())

    def status(self) -> dict:
        return load_yaml(self.status_path) if self.status_path.exists() else {}

    def write_status(self, status: dict) -> None:
        self.status_path.write_text(dump_yaml(status), encoding="utf-8")

    def intake(self) -> Path | None:
        """Пакет входа `notes/intake/README.md`: по нему SA пишет черновик спеки без диалога с человеком."""
        path = self.dir / INTAKE
        return path if path.is_file() else None

    def intake_sha256(self) -> str | None:
        """Хеш пакета входа: пути и содержимое всех файлов `notes/intake/`. По нему видно, что пакет обновился после работы SA."""
        if self.intake() is None:
            return None
        root = (self.dir / INTAKE).parent
        h = hashlib.sha256()
        for p in sorted(q for q in root.rglob("*") if q.is_file()):
            h.update(p.relative_to(root).as_posix().encode("utf-8") + b"\0" + hashlib.sha256(p.read_bytes()).digest())
        return h.hexdigest()

    def is_seed(self) -> bool:
        """Заготовка change: стадия draft, пакет входа есть, а story в спеке ещё нет — черновик не написан."""
        if self.intake() is None or self.status().get("status", "draft") != "draft":
            return False
        spec = self.spec() if self.exists() else {}
        return not (isinstance(spec, dict) and spec.get("stories"))

    def decisions(self) -> list[dict]:
        out = []
        if not self.decisions_dir.is_dir():
            return out
        for p in sorted(self.decisions_dir.glob("*.md")):
            m = FM.match(p.read_text(encoding="utf-8"))
            if not m:
                continue
            try:
                fm = jsonable(yaml.safe_load(m.group(1)) or {})
            except yaml.YAMLError as e:
                raise ValueError(f"{p}: frontmatter не разбирается как YAML: {str(e).splitlines()[0]}") from e
            fm["_file"] = p.name
            out.append(fm)
        return out

    def open_decisions(self, kind: str | None = None) -> list[dict]:
        return [d for d in self.decisions() if d.get("status") == "open" and (kind is None or d.get("kind") == kind)]

    def team(self) -> dict | None:
        """team.yaml рядом с knowledge/. None, если реестра нет."""
        p = self.knowledge.parent / "team.yaml"
        return load_yaml(p) if p.exists() else None

    def decision_errors(self) -> list[str]:
        """Решения людей: роль и логин сверяются с реестром."""
        errors = []
        team = self.team()
        for d in self.decisions():
            if not d.get("decider") or d.get("status") not in TERMINAL_ADR:
                continue
            who = d.get("decided_by")
            if not who or not d.get("decision_ref"):
                errors.append(f"{d['id']}: закрыто без decided_by и decision_ref, решение принадлежит роли {d['decider']}")
            elif team is None:
                errors.append(f"{d['id']}: нет team.yaml, роль {who} не проверить")
            else:
                member = (team.get("members") or {}).get(who) or {}
                if not member.get("active") or d["decider"] not in (member.get("roles") or []):
                    errors.append(f"{d['id']}: {who} не активный участник с ролью {d['decider']}")
        return errors

    def memory_facts(self) -> int:
        p = self.knowledge / "memory" / f"{self.id}.md"
        if not p.exists():
            return 0
        return sum(1 for l in p.read_text(encoding="utf-8").splitlines() if l.lstrip().startswith(("- ", "* ")))

    # --- события ---------------------------------------------------------
    def events(self) -> list[dict]:
        if not self.events_path.exists():
            return []
        out = []
        for i, line in enumerate(self.events_path.read_text(encoding="utf-8").splitlines(), 1):
            if line.strip():
                try:
                    out.append(json.loads(line))
                except json.JSONDecodeError as e:
                    raise ValueError(f"{self.events_path}:{i}: не JSON: {e}") from None
        return out

    def next_event_id(self, source: str) -> str:
        n = sum(1 for e in self.events() if e.get("event_id", "").startswith(f"{self.id}/{source}/"))
        return f"{self.id}/{source}/{n + 1:03d}"

    def append_event(self, event: dict) -> dict:
        """Дописать одну строку. Файл только растёт, существующие строки не меняются.

        Запись идёт под блокировкой файла. Номер события вызывающий считает заранее (next_event_id), и два процесса
        могут получить один и тот же: тогда под блокировкой номер сдвигается на следующий свободный. Итоговый
        идентификатор — в возвращённом событии.
        """
        event = {k: v for k, v in event.items() if v is not None}
        event.setdefault("schema_version", 1)
        event.setdefault("change_id", self.id)
        event.setdefault("occurred_at", now_iso())
        self.dir.mkdir(parents=True, exist_ok=True)
        with self.events_path.open("a+", encoding="utf-8") as f:
            if fcntl:
                fcntl.flock(f, fcntl.LOCK_EX)
            m = NUMBERED.match(str(event.get("event_id") or ""))
            if m:
                f.seek(0)
                taken = [NUMBERED.match(i) for i in re.findall(r'"event_id":\s*"([^"]+)"', f.read())]
                numbers = [int(t["n"]) for t in taken if t and t["prefix"] == m["prefix"]]
                if int(m["n"]) in numbers:
                    event["event_id"] = f"{m['prefix']}{max(numbers) + 1:03d}"
            f.seek(0, 2)
            f.write(json.dumps(event, ensure_ascii=False) + "\n")
            f.flush()
        return event

    def last_transition_index(self, into: str) -> int:
        """Индекс последнего события входа в стадию `into`, или -1."""
        evs = self.events()
        for i in range(len(evs) - 1, -1, -1):
            e = evs[i]
            if e.get("kind") == "status-transition" and (e.get("stage") or {}).get("to") == into:
                return i
        return -1

    def events_since(self, index: int) -> list[dict]:
        return self.events()[index + 1:] if index >= 0 else self.events()
