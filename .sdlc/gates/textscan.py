"""Удаление комментариев из исходников с сохранением строковых литералов.

Адаптировано из meta.runtime/files/scripts/coverage_report.py (v3): Python через tokenize,
C-подобные языки посимвольно (вложенные блочные комментарии, тройные кавычки, шаблоны JS и Go).
Файл, который не удалось разобрать, ссылок не даёт: лучше ложный пробел, чем ложное покрытие.
"""
from __future__ import annotations

import io
import tokenize

C_LIKE = {".kt", ".kts", ".java", ".groovy", ".go", ".ts", ".tsx", ".js", ".jsx"}
HASH_LINE = {".feature", ".robot"}
NESTED_BLOCK = {".kt", ".kts"}
BACKTICK = {".go", ".ts", ".tsx", ".js", ".jsx"}


def _python(text: str) -> str:
    try:
        tokens = [(t.type, t.string) for t in tokenize.generate_tokens(io.StringIO(text).readline) if t.type != tokenize.COMMENT]
        return tokenize.untokenize(tokens)
    except (tokenize.TokenError, IndentationError, SyntaxError):
        return ""


def _c_like(text: str, suffix: str) -> str:
    out, i, n = [], 0, len(text)
    while i < n:
        if text.startswith("//", i):
            end = text.find("\n", i)
            i = n if end == -1 else end
            out.append(" ")
        elif text.startswith("/*", i):
            depth, i = 1, i + 2
            while i < n and depth:
                if suffix in NESTED_BLOCK and text.startswith("/*", i):
                    depth, i = depth + 1, i + 2
                elif text.startswith("*/", i):
                    depth, i = depth - 1, i + 2
                else:
                    i += 1
            out.append(" ")
        elif text.startswith('"""', i):
            end = text.find('"""', i + 3)
            if end == -1:
                return ""
            out.append(text[i:end + 3])
            i = end + 3
        elif text[i] in "\"'" or (text[i] == "`" and suffix in BACKTICK):
            quote, end = text[i], i + 1
            while end < n:
                if text[end] == "\\" and quote != "`":
                    end += 2
                elif text[end] == quote:
                    end += 1
                    break
                elif text[end] == "\n" and quote != "`":
                    break  # апостроф вне строки (например, в обобщениях Kotlin) не съедает файл
                else:
                    end += 1
            out.append(text[i:end])
            i = end
        else:
            out.append(text[i])
            i += 1
    return "".join(out)


def strip_comments(suffix: str, text: str) -> str:
    if suffix == ".py":
        return _python(text)
    if suffix in C_LIKE:
        return _c_like(text, suffix)
    if suffix in HASH_LINE:
        return "\n".join(l for l in text.splitlines() if not l.lstrip().startswith("#"))
    return ""
