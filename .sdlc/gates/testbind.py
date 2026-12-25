"""Привязка тегов @ac-* к конкретным тестам в исходниках.

Привязкой считается то, что относится к тесту по синтаксису:
  Kotlin, Java, Groovy, Go — doc-комментарий или аннотация сразу над тестом, строка внутри тела;
                             doc-комментарий над классом относится ко всем его тестам;
  Python — декоратор, docstring или строка в теле test_*; то же для класса;
  Gherkin — тег сценария.
Обычные комментарии // # /* */ привязкой не считаются: это заметка, а не связь с тестом.
Заголовки тестов JS и TS находятся по самому JUnit: тег должен быть в имени теста.
"""
from __future__ import annotations

import ast
import re
from dataclasses import dataclass
from pathlib import Path

from textscan import C_LIKE

TAG = re.compile(r"@ac-[a-z0-9]+(?:-[a-z0-9]+)*")
TEST_ANNOTATION = re.compile(r"@(?:\w+\.)*(?:Test|ParameterizedTest|RepeatedTest|TestFactory|TestTemplate)\b")
DECL = re.compile(r"\bfun\s+(?:<[^>]*>\s*)?(?:\w+\.)?(`[^`]+`|\w+)\s*\(|\bvoid\s+(\w+)\s*\(|\bdef\s+(\w+)\s*\(|\bfunc\s+(Test\w+)\s*\(")
CLASS = re.compile(r"\b(?:class|object|interface)\s+(\w+)")
DISPLAY = re.compile(r'@DisplayName\s*\(\s*"((?:[^"\\]|\\.)*)"')


@dataclass(frozen=True)
class TestRef:
    file: str
    klass: str
    names: tuple[str, ...]  # метод и @DisplayName; так имя может попасть в JUnit
    parameterized: bool = False  # Gradle пишет такие случаи как «[1] аргумент», без имени метода

    go_module_known: bool = False

def _blank(text: str, suffix: str) -> tuple[str, list[tuple[int, int]]]:
    """Код с вымаранными комментариями (позиции сохранены) и диапазоны doc-комментариев."""
    chars, docs, i, n = list(text), [], 0, len(text)

    def wipe(a: int, b: int) -> None:
        for k in range(a, min(b, n)):
            if chars[k] != "\n":
                chars[k] = " "

    while i < n:
        if text.startswith("//", i):
            end = text.find("\n", i)
            end = n if end == -1 else end
            if suffix == ".go":
                docs.append((i, end))
            wipe(i, end)
            i = end
        elif text.startswith("/*", i):
            start, depth, j = i, 1, i + 2
            while j < n and depth:
                if suffix in (".kt", ".kts") and text.startswith("/*", j):
                    depth, j = depth + 1, j + 2
                elif text.startswith("*/", j):
                    depth, j = depth - 1, j + 2
                else:
                    j += 1
            if text.startswith("/**", start) and not text.startswith("/**/", start):
                docs.append((start, j))
            wipe(start, j)
            i = j
        elif text.startswith('"""', i):
            end = text.find('"""', i + 3)
            i = n if end == -1 else end + 3
        elif text[i] in "\"'`":
            quote, j = text[i], i + 1
            while j < n and text[j] != quote and (text[j] != "\n" or quote == "`"):
                j += 2 if text[j] == "\\" and quote != "`" else 1
            i = j + 1
        else:
            i += 1
    return "".join(chars), docs


def _go_package(path: Path, code: str) -> tuple[str, bool]:
    parent = path.resolve().parent
    for directory in (parent, *parent.parents):
        manifest = directory / "go.mod"
        if manifest.is_file():
            module = re.search(r'^\s*module\s+(?:"([^"]+)"|([^\s/][^\s]*))', manifest.read_text(encoding="utf-8"), re.MULTILINE)
            if module:
                return (Path(module.group(1) or module.group(2)) / parent.relative_to(directory)).as_posix(), True
            break
    package = re.search(r"^\s*package\s+(\w+)", code, re.MULTILINE)
    return (package.group(1).removesuffix("_test") if package else ""), False


def _c_like(path: Path, text: str) -> dict[str, set[TestRef]]:
    suffix = path.suffix
    code, docs = _blank(text, suffix)
    tests, classes = [], []
    for m in DECL.finditer(code):
        name = next(g for g in m.groups() if g)
        head = code[max(0, m.start() - 600):m.start()]
        # Аннотации этого объявления — после предыдущего блока или оператора.
        anns = re.split(r"[{};]", head)[-1]
        if suffix == ".go" or TEST_ANNOTATION.search(anns):
            names = [name.strip("`")]
            names += DISPLAY.findall(anns)
            body = code.find("{", m.end())
            tests.append({"start": m.start() - len(anns), "decl": m.start(), "body": body if body != -1 else m.end(), "names": names,
                          "parameterized": "@ParameterizedTest" in anns})
    for m in CLASS.finditer(code):
        classes.append((m.start(), m.group(1)))

    go_package, module_known = _go_package(path, code) if suffix == ".go" else (None, False)

    def owner(pos: int) -> str:
        if go_package is not None:
            return go_package
        return next((c for p, c in reversed(classes) if p <= pos), path.stem)

    def ref(t: dict) -> TestRef:
        return TestRef(str(path), owner(t["decl"]), tuple(t["names"]), t["parameterized"], module_known)

    out: dict[str, set[TestRef]] = {}

    def bind(tag: str, refs) -> None:
        out.setdefault(tag, set()).update(refs)

    for a, b in docs:
        tags = TAG.findall(text[a:b])
        if not tags:
            continue
        tail = code[b:]
        rest = tail.lstrip()
        # Сразу за комментарием могут идти только аннотации, затем объявление.
        while rest.startswith("@"):
            m = re.match(r"@[\w.]+(\s*\((?:[^()]|\([^()]*\))*\))?\s*", rest)
            if not m:
                break
            rest = rest[m.end():]
        offset = b + len(tail) - len(rest)
        # Объявление должно идти сразу: допускаются только модификаторы.
        mods = re.match(r"(?:(?:public|protected|private|internal|static|final|suspend|override|open|abstract|synchronized)\s+)*", rest).end()
        hit = next((t for t in tests if t["decl"] == offset + mods), None)
        if hit:
            for tag in tags:
                bind(tag, [ref(hit)])
            continue
        if suffix != ".go":
            m = re.match(r"(?:(?:public|internal|private|abstract|open|final|data|sealed|static)\s+)*(?:class|object)\s+(\w+)", rest)
            if m:
                members = [t for t in tests if owner(t["decl"]) == m.group(1)]
                for tag in tags:
                    bind(tag, [ref(t) for t in members])
    # Теги в коде: строка аннотации над тестом или строка в теле теста.
    for m in TAG.finditer(code):
        following = next((t for t in tests if t["start"] <= m.start() < t["body"]), None)
        if following:
            bind(m.group(), [ref(following)])
            continue
        before = [t for t in tests if t["body"] <= m.start()]
        if before:
            bind(m.group(), [ref(before[-1])])
    return out


def _python(path: Path, text: str) -> dict[str, set[TestRef]]:
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return {}
    out: dict[str, set[TestRef]] = {}

    def strings(node) -> set[str]:
        found: set[str] = set()
        for n in ast.walk(node):
            if isinstance(n, ast.Constant) and isinstance(n.value, str):
                found.update(TAG.findall(n.value))
        return found

    def is_test(n) -> bool:
        return isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name.startswith("test")

    for n in tree.body:
        if is_test(n):
            for tag in strings(n):
                out.setdefault(tag, set()).add(TestRef(str(path), path.stem, (n.name,)))
        elif isinstance(n, ast.ClassDef):
            members = [m for m in n.body if is_test(m)]
            shared = set(TAG.findall(ast.get_docstring(n) or ""))
            for d in n.decorator_list:
                shared |= strings(d)
            for m in members:
                ref = TestRef(str(path), n.name, (m.name,))
                for tag in strings(m) | shared:
                    out.setdefault(tag, set()).add(ref)
    return out


def _feature(path: Path, text: str) -> dict[str, set[TestRef]]:
    out: dict[str, set[TestRef]] = {}
    pending: list[str] = []
    for line in text.splitlines():
        s = line.strip()
        if s.startswith("#"):
            continue
        if s.startswith("@"):
            pending += TAG.findall(s)
            continue
        m = re.match(r"(?:Scenario Outline|Scenario|Сценарий|Структура сценария)\s*:\s*(.+)", s)
        if m:
            for tag in pending:
                out.setdefault(tag, set()).add(TestRef(str(path), path.stem, (m.group(1).strip(),)))
        if s:
            pending = []
    return out


def bindings(path: Path, text: str) -> dict[str, set[TestRef]]:
    if path.suffix == ".py":
        return _python(path, text)
    if path.suffix == ".feature":
        return _feature(path, text)
    if path.suffix in C_LIKE:
        return _c_like(path, text)
    return {}
