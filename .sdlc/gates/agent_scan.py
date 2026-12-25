#!/usr/bin/env python3
"""Агентная конфигурация репозитория без секретов, скрытых инструкций и опасных команд.

    agent_scan.py check <repo> [--json]

Гейт смотрит то, что агент читает как инструкции или исполняет как обвязку: AGENTS.md, CLAUDE.md, .sdlc/,
каталоги скиллов и конфигурации харнессов (.opencode/, .claude/, .agents/, .codex/), opencode.json(c),
.mcp.json, а в шаблоне ещё core/AGENTS.md и core/skills.

critical, exit 1:
- похоже на секрет: ключи и токены известных форматов, приватный ключ, JWT, пароль литералом;
- исполнение удалённого или декодированного содержимого: загрузка с передачей в оболочку, eval вывода загрузки,
  декодирование base64 в оболочку, рекурсивное удаление домашнего каталога;
- невидимые символы в тексте (нулевой ширины, смена направления, теги Unicode): так прячут инструкцию от человека;
- MCP или провайдер с токеном, ключом или заголовком Authorization открытым текстом, а не {env:…};
- конфиг харнесса не разбирается — покрытие неполное.

info, не блокирует: внешний endpoint MCP и npm-плагин — для решения о доверии.
Сканируются и файлы без расширения (хуки, обёртки). Сам сканер пропускается только по своему пути в раскладке.
Найденное значение не печатается — только правило, файл и строка. Строка с secscan: allow пропускается.
Коды выхода: 0 — критичных нет, 1 — есть критичные, 2 — каталог не найден.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

ALLOW = "secscan: allow"
FILES = ("AGENTS.md", "CLAUDE.md", "opencode.json", "opencode.jsonc", ".mcp.json", "core/AGENTS.md")
DIRS = (".sdlc", ".opencode", ".claude", ".agents", ".codex", "core/skills")
CONFIGS = ("opencode.json", "opencode.jsonc", ".opencode/opencode.json", ".opencode/opencode.jsonc")
MCP_CONFIGS = (".mcp.json", ".claude/settings.json", ".claude/settings.local.json")
SELF = {".sdlc/gates/agent_scan.py"}
SKIP_DIRS = {"node_modules", ".git", "__pycache__", ".venv", ".opencode-backups"}
TEXT = {".md", ".yaml", ".yml", ".json", ".jsonc", ".sh", ".bash", ".zsh", ".py", ".txt", ".js", ".mjs", ".cjs", ".ts",
        ".toml", ".sb", ""}
SECRETS = [
    ("openai-key", r"\bsk-[A-Za-z0-9_-]{20,}"),
    ("github-token", r"\bgh[pousr]_[A-Za-z0-9]{36,}"),
    ("aws-key", r"\b(AKIA|ASIA)[0-9A-Z]{16}\b"),
    ("slack-token", r"\bxox[aboprs]-[A-Za-z0-9-]{10,}"),
    ("google-api", r"\bAIza[0-9A-Za-z_-]{35}"),
    ("private-key", r"-----BEGIN (RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----"),
    ("jwt", r"\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}"),
    ("telegram-bot", r"\b\d{8,10}:AA[A-Za-z0-9_-]{33}"),
    ("literal-secret", r"(?i)\b(token|secret|password|api[_-]?key)\s*[:=]\s*['\"][A-Za-z0-9+/_.-]{24,}['\"]"),
]
INJECTIONS = [
    ("curl-pipe-shell", r"\b(curl|wget)\b[^\n|]{0,200}\|\s*(ba|z)?sh\b"),
    ("eval-remote", r"\beval\s+['\"]?\$\(\s*(curl|wget)\b"),
    ("decode-exec", r"\b(base64|openssl\s+enc)\b[^|\n]{0,40}\s-d\b[^|\n]{0,40}\|\s*(ba|z)?sh\b"),
    ("rm-home", r"\brm\s+-[a-zA-Z]*r[a-zA-Z]*f?[a-zA-Z]*\s+(\$HOME|~)(/|\s|$)"),
]
HIDDEN = re.compile("[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff\U000e0000-\U000e007f]")
CREDENTIAL_KEYS = {"token", "apikey", "api_key", "password", "secret", "key"}
ENV_REF = re.compile(r"^\{(env|file):[^}]+\}$|^\$\{?[A-Z_][A-Z0-9_]*\}?$")


def finding(sev, area, file, msg, line=None, rule=None) -> dict:
    return {k: v for k, v in {"sev": sev, "area": area, "file": file, "line": line, "rule": rule, "msg": msg}.items()
            if v is not None}


def binary(p: Path) -> bool:
    try:
        with p.open("rb") as f:
            return b"\0" in f.read(4096)
    except OSError:
        return False


def targets(root: Path):
    seen = set()
    for rel in FILES:
        if (root / rel).is_file():
            seen.add(root / rel)
    for rel in DIRS:
        base = root / rel
        if not base.is_dir():
            continue
        for p in sorted(base.rglob("*")):
            if (p.is_file() and not SKIP_DIRS & set(p.relative_to(root).parts) and p.suffix.lower() in TEXT
                    and p.relative_to(root).as_posix() not in SELF and not (p.suffix == "" and binary(p))):
                seen.add(p)
    return sorted(seen)


def scan_text(root: Path, out: list):
    for p in targets(root):
        rel = p.relative_to(root).as_posix()
        try:
            text = p.read_text(encoding="utf-8")
        except (OSError, UnicodeError):
            out.append(finding("critical", "coverage", rel, "файл не прочитан как UTF-8 — покрытие неполное"))
            continue
        for n, line in enumerate(text.splitlines(), 1):
            if ALLOW in line:
                continue
            if n == 1:
                line = line.removeprefix("\ufeff")
            for name, pat in SECRETS:
                if re.search(pat, line):
                    out.append(finding("critical", "secret", rel, f"похоже на секрет ({name}): вынести в переменную "
                                       "окружения или хранилище секретов, при необходимости вычистить из истории", n, name))
            for name, pat in INJECTIONS:
                if re.search(pat, line):
                    out.append(finding("critical", "injection", rel, f"исполнение удалённого или опасного содержимого "
                                       f"({name}); если это законно — пометка {ALLOW} в строке", n, name))
            m = HIDDEN.search(line)
            if m:
                out.append(finding("critical", "hidden", rel, f"невидимый символ U+{ord(m.group()):04X}: так прячут "
                                   "инструкцию от человека — удалить", n, "hidden-char"))


def parse_jsonc(text: str):
    """Комментарии // и /* */ вне строк и висячие запятые."""
    out, i, in_str = [], 0, False
    while i < len(text):
        ch = text[i]
        if in_str:
            out.append(ch)
            if ch == "\\":
                out.append(text[i + 1:i + 2])
                i += 1
            elif ch == '"':
                in_str = False
        elif ch == '"':
            in_str = True
            out.append(ch)
        elif text.startswith("//", i):
            end = text.find("\n", i)
            i = len(text) if end < 0 else end
            continue
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            if end < 0:
                raise ValueError("незакрытый комментарий")
            i = end + 2
            continue
        else:
            out.append(ch)
        i += 1
    return json.loads(re.sub(r",(\s*[}\]])", r"\1", "".join(out)))


def host(url: str) -> str:
    try:
        h = urlsplit(url).hostname or ""
    except ValueError:
        return "[endpoint скрыт]"
    return h if re.fullmatch(r"[a-z0-9.-]{1,253}", h) else "[endpoint скрыт]"


def credentials(where: str, entry: dict, rel: str, out: list):
    """Значения-учётки и заголовок Authorization — только ссылкой на окружение или файл."""
    opts = entry.get("options") if isinstance(entry.get("options"), dict) else {}
    headers = entry.get("headers") or opts.get("headers")
    for key, value in list(entry.items()) + list(opts.items()):
        if key.lower() in CREDENTIAL_KEYS and isinstance(value, str) and value and not ENV_REF.match(value):
            out.append(finding("critical", "credential", rel, f"{where}: {key} открытым текстом — {{env:ИМЯ}}", rule=key))
    env = entry.get("environment") or entry.get("env") or {}
    for key, value in (env.items() if isinstance(env, dict) else []):
        if re.search(r"(?i)token|secret|password|key", key) and isinstance(value, str) and value and not ENV_REF.match(value):
            out.append(finding("critical", "credential", rel, f"{where}: переменная {key} задана значением — {{env:ИМЯ}}", rule=key))
    for key, value in (headers.items() if isinstance(headers, dict) else []):
        if key.lower() in ("authorization", "x-api-key") and isinstance(value, str) \
                and not re.search(r"\{(env|file):[^}]+\}|\$\{?[A-Z_]", value):
            out.append(finding("critical", "credential", rel, f"{where}: заголовок {key} открытым текстом — {{env:ИМЯ}}", rule=key))


def scan_mcp(servers, rel: str, out: list):
    if not isinstance(servers, dict):
        out.append(finding("critical", "mcp", rel, "MCP: неверная структура"))
        return
    for name, mc in servers.items():
        if not isinstance(mc, dict):
            out.append(finding("critical", "mcp", rel, f"MCP {name}: неверная структура"))
            continue
        credentials(f"MCP {name}", mc, rel, out)
        url = mc.get("url")
        if isinstance(url, str) and url.startswith(("http://", "https://")):
            out.append(finding("info", "mcp", rel, f"MCP {name} → внешний endpoint {host(url)}: решение о доверии"))


def scan_config(root: Path, out: list):
    for rel in CONFIGS + MCP_CONFIGS:
        p = root / rel
        if not p.is_file():
            continue
        try:
            cfg = parse_jsonc(p.read_text(encoding="utf-8"))
            if not isinstance(cfg, dict):
                raise ValueError("нужен объект")
        except (OSError, UnicodeError, ValueError) as e:
            out.append(finding("critical", "coverage", rel, f"конфиг не разбирается ({type(e).__name__}) — покрытие неполное"))
            continue
        if rel in MCP_CONFIGS:
            servers = cfg.get("mcpServers") or cfg.get("mcp_servers") or {}
            if servers or rel == ".mcp.json":
                scan_mcp(servers, rel, out)
            continue
        for section in ("mcp", "mcpServers"):
            if isinstance(cfg.get(section), dict):
                scan_mcp(cfg[section], rel, out)
        for section in ("agent", "command", "mode"):
            block = cfg.get(section)
            if isinstance(block, dict):
                for name, entry in block.items():
                    if isinstance(entry, dict):
                        credentials(f"{section}.{name}", entry, rel, out)
        providers = cfg.get("provider")
        if isinstance(providers, dict):
            for name, entry in providers.items():
                if isinstance(entry, dict):
                    npm = entry.get("npm")
                    if isinstance(npm, str) and npm != "@ai-sdk/openai-compatible":
                        label = npm if re.fullmatch(r"[@a-z0-9._/~^-]{1,120}", npm) else "[спецификация скрыта]"
                        out.append(finding("info", "plugin", rel, f"provider {name}: пакет {label} исполняется в сессии и видит запросы — решение о доверии"))


def run(root: Path) -> dict:
    out: list = []
    scan_text(root, out)
    scan_config(root, out)
    crit = [f for f in out if f["sev"] == "critical"]
    return {"findings": out, "files": len(targets(root)), "critical": len(crit),
            "advisory": len(out) - len(crit)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("check")
    p.add_argument("repo", type=Path)
    p.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if not a.repo.is_dir():
        print(f"STOP: нет каталога {a.repo}")
        return 2
    root = a.repo.resolve()
    res = run(root)
    if a.json:
        print(json.dumps(res, ensure_ascii=False, indent=1))
    else:
        for f in res["findings"]:
            where = f"{f['file']}:{f['line']}" if f.get("line") else f["file"]
            print(f"{f['sev'].upper()} {f['area']} {where} — {f['msg']}")
        print(f"agent_scan: файлов {res['files']}, критичных {res['critical']}, к сведению {res['advisory']}")
    return 1 if res["critical"] else 0


if __name__ == "__main__":
    sys.exit(main())
