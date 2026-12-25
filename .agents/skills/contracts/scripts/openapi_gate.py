#!/usr/bin/env python3
"""openapi_gate.py — анти-дрейф гейт REST-контрактов (спека-первична, interfaceOnly+useTags).

Проверки:
  1. sanity спеки      — уникальные operationId, responses/operationId/tags у операций, нет TODO
  2. паритет спека↔код — каждый (tag, operationId) реализован `override fun <operationId>`
                          в контроллере `: <Tag>Api`; обратный аудит мёртвых override
  3. breaking vs base  — pinned oasdiff: validation, semantic breaking checks, full structured diff.

Выход: 0 = ок, 1 = нарушения. --warn-only сохраняет errors в JSON, но возвращает 0 (advisory).
PyYAML и доступный --base обязательны для запрошенной проверки; отсутствие данных = ошибка.
Сравнение поддерживает репозиторные multi-file refs; remote/dynamic refs запрещены.
Без --base выполняются только локальные sanity/parity проверки; это не compatibility gate.
openapi-consumer-v1 сравнивает прежний снимок provider API с новым: удаление API блокируется.
Для него обе версии обязательны; server parity неприменим и явно отражён в JSON.
python-fastapi-provider-v1 запускает существующие pinned project exporter/verifier
в явном Python3.13 runtime; local engineering CHECKED не означает CI authentication/admission.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import subprocess
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

OPERATIONS = ("get", "put", "post", "delete", "options", "head", "patch", "trace")


def load_spec(path: Path):
    """(dict|None, note) — PyYAML или None."""
    try:
        import yaml
        with open(path, encoding="utf-8") as f:
            spec = yaml.safe_load(f)
        if not isinstance(spec, dict) or not isinstance(spec.get("paths"), dict):
            return None, "OpenAPI document must contain a paths object"
        return spec, None
    except ImportError:
        return None, "PyYAML не установлен — проверка OpenAPI невозможна"
    except Exception as exc:
        return None, f"OpenAPI document cannot be read: {exc}"


def resolve_local_ref(node, spec):
    """Resolve local JSON pointers only; never silently ignore unavailable references."""
    seen = set()
    while isinstance(node, dict) and "$ref" in node:
        ref = node["$ref"]
        if not isinstance(ref, str) or not ref.startswith("#/") or ref in seen:
            raise ValueError(f"unsupported or circular reference: {ref}")
        seen.add(ref)
        node = spec
        for part in ref[2:].split("/"):
            part = part.replace("~1", "/").replace("~0", "~")
            if not isinstance(node, dict) or part not in node:
                raise ValueError(f"unresolved reference: {ref}")
            node = node[part]
    return node


def extract_ops(spec: dict):
    """[(method, path, operationId, tags[])] из full spec dict."""
    ops = []
    for path, item in (spec.get("paths") or {}).items():
        item = resolve_local_ref(item, spec)
        if not isinstance(item, dict):
            continue
        for method, op in item.items():
            if method not in OPERATIONS or not isinstance(op, dict):
                continue
            ops.append((method, path, op.get("operationId"), op.get("tags") or [], op))
    return ops


def find_controllers(src: Path):
    """({tag: {file, overrides:set}}, [uncovered files]) — @RestController классы.

    covered: реализуют <Tag>Api; uncovered: @RestController без генерированного интерфейса
    (эндпоинты вне спеки — кандидат тихого дрейфа) — warning. @RestControllerAdvice не считается.
    """
    result, uncovered = {}, []
    if not src.exists():
        return result, uncovered
    for kt in src.rglob("*.kt"):
        try:
            text = kt.read_text(encoding="utf-8")
        except Exception:
            continue
        if not re.search(r"@RestController\s*$", text, re.M):
            continue  # не @RestController-класс (@RestControllerAdvice и пр.)
        impls = re.findall(r":\s*([A-Z]\w*Api)\b", text)
        if not impls:
            uncovered.append(str(kt))
            continue
        for tag_api in impls:
            tag = tag_api[:-3]  # TariffApi -> Tariff
            entry = result.setdefault(tag, {"file": str(kt), "overrides": set()})
            for ov in re.finditer(r"override\s+fun\s+(\w+)\s*\(", text):
                entry["overrides"].add(ov.group(1))
    return result, uncovered


def breaking_diff(old, new):
    """Compatibility API; pinned oasdiff plus documented narrow policy guards."""
    from openapi_diff import compare_documents
    result = compare_documents(old, new)
    return [("BREAKING", item['text']) for item in result['findings'] if item['level'] >= 2]


def fastapi_parity(binding_text, spec_path):
    """Execute the reviewed existing tasks-service recipe; never accept a receipt alone.

    Runtime provisioning and review of the expected hashes belong to the caller,
    just as provisioning native Python does. This establishes LOCAL engineering
    parity, not authenticated CI execution, deployment or release admission.
    """
    def unique(pairs):
        value = {}
        for key, item in pairs:
            if key in value:
                raise ValueError('FastAPI provider duplicate binding/report field')
            value[key] = item
        return value

    if not binding_text or len(binding_text) > 4096:
        raise ValueError('FastAPI provider requires finite --provider-binding inputs')
    binding = json.loads(binding_text, object_pairs_hook=unique)
    fields = {'source_commit', 'exporter_sha256', 'verifier_sha256', 'lock_sha256',
              'ci_sha256', 'runtime', 'job', 'python_version'}
    if not isinstance(binding, dict) or set(binding) != fields:
        raise ValueError('FastAPI provider unknown/missing binding fields; commands are unsupported')
    if (binding['runtime'] != 'python3.13-uv-frozen-v1' or binding['job'] != 'quality:backend'
            or not isinstance(binding['python_version'], str)
            or not re.fullmatch(r'3\.13\.[0-9]+', binding['python_version'])):
        raise ValueError('FastAPI provider unsupported runtime/job binding')
    for field in fields - {'runtime', 'job', 'python_version'}:
        length = 40 if field == 'source_commit' else 64
        value = binding[field]
        if (not isinstance(value, str) or not re.fullmatch(f'[0-9a-f]{{{length}}}', value)
                or set(value) == {'0'}):
            raise ValueError(f'FastAPI provider invalid digest: {field}')
    root = Path.cwd().resolve()
    if spec_path.resolve() != root / 'docs/spec/openapi.json':
        raise ValueError('FastAPI provider v1 requires docs/spec/openapi.json')
    # This is a single finite existing layout and recipe, not a command runner.
    paths = {'exporter_sha256': 'services/tasks/scripts/export_openapi.py',
             'verifier_sha256': 'services/tasks/scripts/verify_openapi.py',
             'lock_sha256': 'services/tasks/uv.lock', 'ci_sha256': 'ci/checks-only.yml'}
    env = {'PATH': os.defpath, 'LANG': 'C', 'LC_ALL': 'C',
           'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_GLOBAL': os.devnull,
           'GIT_NO_REPLACE_OBJECTS': '1', 'GIT_NO_LAZY_FETCH': '1', 'GIT_ALLOW_PROTOCOL': ''}

    def execute(command, json_output=False):
        try:
            result = subprocess.run(command, cwd=root, env=env, stdin=subprocess.DEVNULL,
                                    capture_output=True, text=True, timeout=180, check=False)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise ValueError(f'FastAPI provider execution unavailable: {type(exc).__name__}') from exc
        if result.returncode:
            # Neither raw application output nor ambient secrets become evidence.
            raise ValueError(f'FastAPI provider {Path(command[0]).name}: exit {result.returncode}')
        return json.loads(result.stdout, object_pairs_hook=unique) if json_output else result.stdout.strip()

    def bind_source():
        source = binding['source_commit']
        if (execute(['git', 'rev-parse', '--show-toplevel']) != str(root)
                or execute(['git', 'rev-parse', '--verify', 'HEAD^{commit}']) != source):
            raise ValueError('FastAPI provider source_commit differs from exact repository HEAD')
        for field, relative in [*paths.items(), (None, 'docs/spec/openapi.json')]:
            path = root / relative
            if any(item.is_symlink() for item in (path, *path.parents)) or not path.is_file():
                raise ValueError(f'FastAPI provider missing/symlink input: {relative}')
            object_id = execute(['git', 'rev-parse', '--verify', f'{source}:{relative}'])
            if (execute(['git', 'cat-file', '-t', object_id]) != 'blob'
                    or execute(['git', 'hash-object', '--no-filters', '--', str(path)]) != object_id):
                raise ValueError(f'FastAPI provider source bytes differ from HEAD: {relative}')
            if field and hashlib.sha256(path.read_bytes()).hexdigest() != binding[field]:
                raise ValueError(f'FastAPI provider reviewed digest differs: {field}')

    bind_source()
    interpreter = root / 'services/tasks/.venv/bin/python'
    # Standard venv interpreter symlinks are allowed; source input symlinks are not.
    if not interpreter.is_file():
        raise ValueError('FastAPI provider project Python3.13 interpreter is missing')
    probe = "import sys; print(sys.version.split()[0])"
    version = execute([str(interpreter), '-I', '-B', '-c', probe])
    if version != binding['python_version']:
        raise ValueError('FastAPI provider interpreter differs from expected Python3.13 patch version')
    with tempfile.TemporaryDirectory(prefix='fastapi-provider-') as temporary:
        directory = Path(temporary).resolve()
        home = directory / 'home'
        home.mkdir()
        env.update(HOME=str(home), TMPDIR=str(directory))
        output = directory / 'producer'  # Must not exist before the existing exporter runs.
        producer = execute([str(interpreter), '-I', '-B', str(root / paths['exporter_sha256']),
                            '--source-root', str(root), '--output', str(output), '--check'], True)
        if (not isinstance(producer, dict) or producer.get('contract_check') != 'MATCHED'
                or producer.get('origin') != 'LOCAL' or producer.get('authenticated_ci') is not False
                or producer.get('admitted') is not False):
            raise ValueError('FastAPI provider exporter did not confirm LOCAL contract check')
        verification = execute([str(interpreter), '-I', '-B', str(root / paths['verifier_sha256']),
                                '--repository', str(root), '--expected-source', binding['source_commit'],
                                '--expected-recipe-sha256', binding['exporter_sha256'],
                                '--producer-dir', str(output), '--spec', 'docs/spec/openapi.json'], True)
        expected = {'schema_version': 1, 'profile': 'fastapi-provider-v1', 'status': 'LOCAL_MATCHED',
                    'origin': 'LOCAL', 'authenticated_ci': False, 'admitted': False,
                    'source_commit': binding['source_commit'], 'recipe_source_binding': 'HEAD_TRACKED',
                    'recipe_sha256': binding['exporter_sha256']}
        if not isinstance(verification, dict) or any(
                type(verification.get(k)) is not type(v) or verification.get(k) != v
                for k, v in expected.items()):
            raise ValueError('FastAPI provider verifier did not confirm executed source-bound LOCAL parity')
        # Runtime metadata remains a producer assertion; direct invocation and its
        # reviewed worker enforce the provisioned runtime/lock. Never relabel it CI.
        evidence = json.loads((output / 'producer.json').read_text(), object_pairs_hook=unique)
        if evidence.get('runtime', {}).get('python') != version:
            raise ValueError('FastAPI provider producer runtime differs from invoked interpreter')
        bind_source()
        if execute([str(interpreter), '-I', '-B', '-c', probe]) != version:
            raise ValueError('FastAPI provider runtime changed during check')
    return ({'status': 'CHECKED', 'engine': 'fastapi-openapi', 'execution': 'LOCAL_DIRECT',
             'source_commit': binding['source_commit'], 'recipe_sha256': binding['exporter_sha256'],
             'authenticated_ci': False, 'admitted': False}, verification)


def main():
    ap = argparse.ArgumentParser(description="REST-контракт гейт: sanity + паритет спека↔код + breaking")
    ap.add_argument("--spec", default="docs/spec/openapi.yaml")
    ap.add_argument("--src", default="src/main/kotlin")
    ap.add_argument("--profile", choices=("kotlin-provider-v1", "openapi-consumer-v1", "python-fastapi-provider-v1"),
                    default="kotlin-provider-v1")
    ap.add_argument("--provider-binding", default=None, help="finite reviewed FastAPI source/runtime binding JSON")
    ap.add_argument("--base", default=None, help="git-реф для breaking-сравнения (например origin/dev)")
    ap.add_argument("--warn-only", action="store_true")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    if args.profile != "kotlin-provider-v1" and not args.base:
        ap.error(f"{args.profile} requires --base for compatibility checking")

    if args.profile != "python-fastapi-provider-v1" and args.provider_binding is not None:
        ap.error("--provider-binding requires python-fastapi-provider-v1")
    spec_path = Path(args.spec)
    errs, warns, report = [], [], {"profile": args.profile}

    if not spec_path.exists():
        print(f"ERROR: спека не найдена: {spec_path}")
        return 1

    text = spec_path.read_text(encoding="utf-8")
    if re.search(r"\bTODO\b", text):
        errs.append(f"{spec_path}: содержит TODO")

    spec, note = load_spec(spec_path)
    if spec is None:
        print(f"ERROR: {note}")
        return 1
    semantic = None
    if args.base:
        try:
            from openapi_diff import compare_files
            semantic, spec = compare_files(spec_path, args.base)
            report["semantic"] = semantic
            if args.profile == "openapi-consumer-v1" and semantic.get("comparison") != "compared":
                errs.append("REST consumer compatibility requires a provider API snapshot in the baseline")
            if args.profile == "python-fastapi-provider-v1" and semantic.get("comparison") != "compared":
                errs.append("REST FastAPI provider compatibility requires an existing contract baseline")
            breaking = [item for item in semantic['findings'] if item['level'] >= 2]
            report["breaking"] = len(breaking)
            errs.extend(f"[{item['id']}] {item['text']}" for item in breaking)
        except (ValueError, OSError, KeyError, TypeError) as exc:
            errs.append(f"OpenAPI semantic comparison unavailable: {exc}")
    try:
        ops = extract_ops(spec)
    except ValueError as exc:
        print(f"ERROR: {exc}")
        return 1

    # ── sanity ──
    seen_ids = {}
    for method, path, opid, tags, _ in ops:
        if not opid:
            if args.profile != "openapi-consumer-v1":
                errs.append(f"{method.upper()} {path}: нет operationId")
            continue
        if opid in seen_ids:
            errs.append(f"operationId '{opid}' дублируется ({seen_ids[opid]} и {method.upper()} {path})")
        seen_ids[opid] = f"{method.upper()} {path}"
        if not tags and args.profile == "kotlin-provider-v1":
            warns.append(f"{method.upper()} {path} [{opid}]: нет tags (интерфейс <Tag>Api не сгенерируется)")
    report["operations"] = len(ops)

    # ── паритет спека↔код ──
    if args.profile == "kotlin-provider-v1":
        controllers, uncovered = find_controllers(Path(args.src))
        report["parity"] = {"status": "CHECKED", "engine": "kotlin-interface"}
    elif args.profile == "openapi-consumer-v1":
        controllers, uncovered = {}, []
        report["parity"] = {"status": "NOT_APPLICABLE", "reason": "frontend-consumer"}
    else:
        controllers, uncovered = {}, []
        report["parity"] = {"status": "NOT_CHECKED", "engine": "fastapi-openapi"}
        if not errs:
            try:
                report["parity"], report["provider_verification"] = fastapi_parity(args.provider_binding, spec_path)
            except (ValueError, OSError, KeyError, TypeError) as exc:
                errs.append(f"FastAPI provider parity unavailable: {exc}")
    report["controllers"] = sorted(controllers)
    for method, path, opid, tags, _ in ops:
        if args.profile != "kotlin-provider-v1":
            continue
        if not opid or not tags:
            continue
        tag = str(tags[0])
        ctl = controllers.get(tag) or controllers.get(tag.capitalize())
        if ctl is None:
            warns.append(f"{method.upper()} {path} [{opid}]: нет контроллера, реализующего {tag}Api (тег без кода?)")
            continue
        if opid not in ctl["overrides"]:
            errs.append(f"{method.upper()} {path}: operationId '{opid}' не реализован (нет `override fun {opid}` в {Path(ctl['file']).name})")
    spec_ids = {o for _, _, o, _, _ in ops if o}
    for tag, ctl in controllers.items():
        dead = ctl["overrides"] - spec_ids
        for d in sorted(dead):
            warns.append(f"{Path(ctl['file']).name}: `override fun {d}` без operationId в спеке (мёртвый override после удаления из спеки?)")

    for f in uncovered:
        warns.append(f"{Path(f).name}: @RestController без генерированного <Tag>Api — эндпоинты вне спеки "
                     f"(почитайте PROUL-контракты: spec-first; добавьте в docs/spec/openapi.yaml)")

    report["errors"], report["warnings"] = len(errs), len(warns)
    if args.json:
        print(json.dumps({"report": report, "errors": errs, "warnings": warns, "mode": "advisory" if args.warn_only else "required"}, ensure_ascii=False, indent=2))
    else:
        for w in warns:
            print(f"WARN: {w}")
        for e in errs:
            print(f"ERROR: {e}")
        print(f"openapi_gate: {report['operations']} операций, {len(controllers)} контроллеров, "
              f"errors={len(errs)} warnings={len(warns)}")
    return 1 if (errs and not args.warn_only) else 0


if __name__ == "__main__":
    sys.exit(main())
