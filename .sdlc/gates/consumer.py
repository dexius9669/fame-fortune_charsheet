#!/usr/bin/env python3
"""Настройки потребителя для гейтов: `sdlc.config.json` в корне репозитория.

    consumer.py show <repo>   что действует: профили самостоятельности переходов

Ключи `sdlc.config.json`, все необязательны:

  autonomy           профили самостоятельности переходов (гейт transition). Без ключа все решения людей обязательны.
                     {"shadow": "<профиль>", "profiles": {"<имя>": {"auto": {"in-release": ["<гейт>", …]},
                     "services": ["<сервис>", …]}}}. auto — переход, на котором личное решение заменяют записи pass
                     названных гейтов на проверенной сборке; services — на каких сервисах профиль разрешён (без ключа —
                     на любых); shadow — профиль, по которому гейт записывает свой вердикт рядом с решением человека,
                     ничего не блокируя. Профиль на конкретном change включает личное решение TL (--gate autonomy).

Коды выхода: 0 — ок, 1 — STOP (настройки не разбираются), 2 — нет каталога.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

NAME = "sdlc.config.json"


class ConfigError(ValueError):
    pass


def load(root: Path) -> dict:
    """Настройки потребителя; файла нет — пустые. Неразборчивый файл — ошибка, а не «настроек нет»."""
    path = Path(root) / NAME
    if not path.is_file():
        return {}
    try:
        cfg = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError) as e:
        raise ConfigError(f"{NAME} не разбирается: {type(e).__name__}") from None
    if not isinstance(cfg, dict):
        raise ConfigError(f"{NAME}: нужен объект")
    return cfg


# Переходы, на которых личное решение можно заменить записями гейтов. Принятие требований (ready-for-dev) и решение
# о выпуске (released) сюда не входят: исполняемой проверки «требование истолковано верно» нет, а включение на проде —
# внешний необратимый эффект. Список расширяется по итогам измерений теневого режима, а не настройкой потребителя.
AUTO_TARGETS = ("in-release",)
GATE_RE = re.compile(r"[a-z][a-z0-9-]{1,40}")


def autonomy(root: Path) -> dict:
    """Профили самостоятельности: {"shadow": имя | None, "profiles": {имя: {"auto": {переход: [гейты]}, "services": [...] | None}}}."""
    raw = load(root).get("autonomy")
    if raw is None:
        return {"shadow": None, "profiles": {}}
    if not isinstance(raw, dict) or not isinstance(raw.get("profiles", {}), dict):
        raise ConfigError(f"{NAME}: autonomy — объект с ключом profiles")
    profiles = {}
    for name, p in (raw.get("profiles") or {}).items():
        if not isinstance(name, str) or not GATE_RE.fullmatch(name) or not isinstance(p, dict) or not isinstance(p.get("auto"), dict) or not p["auto"]:
            raise ConfigError(f"{NAME}: autonomy.profiles.{name}: нужен непустой auto — {{\"<переход>\": [\"<гейт>\", …]}}")
        for target, gates in p["auto"].items():
            if target not in AUTO_TARGETS:
                raise ConfigError(f"{NAME}: autonomy.profiles.{name}.auto.{target}: личное решение заменяется только на переходах "
                                  f"{chr(44).join(AUTO_TARGETS)}")
            if not isinstance(gates, list) or not gates or not all(isinstance(g, str) and GATE_RE.fullmatch(g) for g in gates):
                raise ConfigError(f"{NAME}: autonomy.profiles.{name}.auto.{target}: непустой список гейтов — без доказательств "
                                  "решение человека не заменяется")
        services = p.get("services")
        if services is not None and (not isinstance(services, list) or not all(isinstance(x, str) and x for x in services)):
            raise ConfigError(f"{NAME}: autonomy.profiles.{name}.services — список сервисов")
        profiles[name] = {"auto": {t: list(g) for t, g in p["auto"].items()}, "services": services}
    shadow = raw.get("shadow")
    if shadow is not None and shadow not in profiles:
        raise ConfigError(f"{NAME}: autonomy.shadow: профиля {shadow!r} нет в profiles")
    return {"shadow": shadow, "profiles": profiles}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("show")
    p.add_argument("repo", type=Path)
    a = ap.parse_args(argv)
    root = a.repo.resolve()
    if not root.is_dir():
        print(f"STOP: нет каталога {a.repo}", file=sys.stderr)
        return 2
    try:
        print(json.dumps({"autonomy": autonomy(root), "source": NAME if (root / NAME).is_file() else None},
                         ensure_ascii=False, indent=2))
    except ConfigError as e:
        print(f"STOP: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
