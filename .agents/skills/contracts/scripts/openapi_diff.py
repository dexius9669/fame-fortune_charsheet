"""Pinned oasdiff adapter: offline inputs, captured Git base, isolated config and refs."""
import copy
import functools
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import platform
import posixpath
import subprocess
import tarfile
import tempfile
from urllib.parse import urlsplit, unquote
import yaml

VENDOR = Path(__file__).resolve().parent.parent / 'vendor/oasdiff'
# Манифест закреплён в скилле; архивы лежат вне git, и подмена каталога не обходит проверку SHA256.
ARCHIVES = Path(os.environ.get('SDLC_OASDIFF_DIR') or VENDOR)
TIMEOUT = 90
# Held until process exit: each process extracts its verified executable once.
_RUNTIME = tempfile.TemporaryDirectory(prefix='oasdiff-runtime-')


def run(args, cwd, allowed=(0,), binary=False):
    env = {k: v for k, v in os.environ.items() if not k.startswith(('GIT_', 'OASDIFF_'))}
    env.update(GIT_CONFIG_NOSYSTEM='1', GIT_CONFIG_GLOBAL=os.devnull, GIT_TERMINAL_PROMPT='0')
    try:
        result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, text=not binary, timeout=TIMEOUT)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise ValueError(f'OpenAPI check unavailable: {exc}') from exc
    if result.returncode not in allowed:
        raise ValueError(f'{Path(args[0]).name} failed ({result.returncode}): {result.stderr[-2000:]}')
    return result


def _pinned_binary(path, manifest):
    """Бинарник из закреплённого образа. Хэш сверяется с манифестом: переменная не даёт подменить движок."""
    binary = Path(path)
    if not binary.is_file():
        raise ValueError(f'oasdiff binary not found: {binary}')
    digest = hashlib.sha256(binary.read_bytes()).hexdigest()
    if digest not in manifest.get('image', {}).get('binary_sha256', {}).values():
        raise ValueError('oasdiff executable checksum mismatch')
    version = run([str(binary), '--version'], binary.parent).stdout.strip()
    if version.replace('version v', 'version ') != f"oasdiff version {manifest['version']}":
        raise ValueError('oasdiff version mismatch')
    return binary, manifest['version']


@functools.lru_cache(maxsize=1)
def engine():
    manifest = json.loads((VENDOR / 'manifest.json').read_text())
    if os.environ.get('SDLC_OASDIFF_BIN'):
        return _pinned_binary(os.environ['SDLC_OASDIFF_BIN'], manifest)
    system, machine = platform.system().lower(), platform.machine().lower()
    key = 'darwin' if system == 'darwin' else f'{system}-' + {'x86_64': 'amd64', 'aarch64': 'arm64', 'arm64': 'arm64'}.get(machine, machine)
    if key not in manifest['assets']:
        raise ValueError(f'No pinned oasdiff for {system}/{machine}')
    asset = manifest['assets'][key]
    archive = ARCHIVES / asset['file']
    if not archive.is_file():
        raise ValueError(f"oasdiff archive not found: {archive}; set SDLC_OASDIFF_BIN or SDLC_OASDIFF_DIR")
    if hashlib.sha256(archive.read_bytes()).hexdigest() != asset['sha256']:
        raise ValueError('oasdiff archive checksum mismatch')
    with tarfile.open(archive) as bundle:
        entry = bundle.getmember('oasdiff')
        if not entry.isfile():
            raise ValueError('oasdiff executable must be a regular file')
        data = bundle.extractfile(entry).read()
    if hashlib.sha256(data).hexdigest() != asset['binary_sha256']:
        raise ValueError('oasdiff executable checksum mismatch')
    binary = Path(_RUNTIME.name) / 'oasdiff'
    binary.write_bytes(data)
    binary.chmod(0o700)
    version = run([str(binary), '--version'], binary.parent).stdout.strip()
    if version != f"oasdiff version {manifest['version']}":
        raise ValueError('oasdiff version mismatch')
    return binary, manifest['version']


def reference_file(current, ref):
    if not isinstance(ref, str):
        raise ValueError('$ref must be a string')
    uri = urlsplit(ref)
    if uri.scheme or uri.netloc or uri.query or '\\' in ref:
        raise ValueError(f'Only repository-local references are allowed: {ref}')
    if not uri.path:
        return current
    name = posixpath.normpath(posixpath.join(posixpath.dirname(current), unquote(uri.path)))
    if name.startswith('/') or name == '..' or name.startswith('../') or '\x00' in name:
        raise ValueError(f'Reference escapes repository: {ref}')
    return name


class UniqueLoader(yaml.SafeLoader):
    pass


def unique_mapping(loader, node, deep=False):
    result = {}
    for key_node, value_node in node.value:
        key = loader.construct_object(key_node, deep=deep)
        if key in result:
            raise ValueError(f'duplicate YAML key: {key}')
        result[key] = loader.construct_object(value_node, deep=deep)
    return result


UniqueLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, unique_mapping)


def references(value, ancestors=frozenset()):
    if isinstance(value, (dict, list)):
        if id(value) in ancestors:
            raise ValueError('Cyclic YAML aliases are not supported; use JSON Schema $ref')
        ancestors = ancestors | {id(value)}
    if isinstance(value, dict):
        if '$dynamicRef' in value or '$dynamicAnchor' in value:
            raise ValueError('Dynamic JSON Schema references are not supported by the pinned engine')
        if '$ref' in value:
            yield value['$ref']
        for child in value.values():
            yield from references(child, ancestors)
    elif isinstance(value, list):
        for child in value:
            yield from references(child, ancestors)


def graph(entry, read):
    pending, files, parsed = [entry], {}, {}
    while pending:
        path = pending.pop()
        if path in files:
            continue
        if len(files) >= 512:
            raise ValueError('OpenAPI reference graph exceeds 512 files')
        data = read(path)
        if len(data) > 20 * 1024 * 1024:
            raise ValueError(f'OpenAPI input too large: {path}')
        try:
            doc = yaml.load(data, Loader=UniqueLoader)
        except yaml.YAMLError as exc:
            raise ValueError(f'Invalid YAML in {path}: {exc}') from exc
        files[path], parsed[path] = data, doc
        pending.extend(reference_file(path, ref) for ref in references(doc))
    main = parsed[entry]
    if not isinstance(main, dict) or not re_version(main.get('openapi')) or not isinstance(main.get('paths'), dict):
        raise ValueError('Expected an OpenAPI 3.0/3.1/3.2 document with paths')
    if (main.get('components') or {}).get('pathItems'):
        raise ValueError('components.pathItems is not supported by the pinned engine; use in-repository path files')
    return files, parsed


def re_version(value):
    return isinstance(value, str) and value.split('.')[:2] in [['3','0'], ['3','1'], ['3','2']]


def source_graph(spec_path, base=None):
    path = Path(spec_path).absolute()
    root = Path(run(['git', 'rev-parse', '--show-toplevel'], path.parent).stdout.strip()).resolve()
    if not path.resolve().is_relative_to(root):
        raise ValueError('Spec path outside repository')
    relative = path.relative_to(root).as_posix() if path.is_relative_to(root) else path.resolve().relative_to(root).as_posix()
    commit = run(['git', 'rev-parse', '--verify', '--end-of-options', f'{base}^{{commit}}'], root).stdout.strip() if base else None

    def read(name):
        if commit:
            entry = run(['git', 'ls-tree', commit, '--', name], root).stdout
            if not entry.startswith(('100644 blob ', '100755 blob ')):
                raise ValueError(f'Missing or non-regular baseline input: {name}')
            return run(['git', 'show', f'{commit}:{name}'], root, binary=True).stdout
        file = root / name
        if not file.resolve().is_relative_to(root) or any(p.is_symlink() for p in [file, *file.parents] if p != root and p.is_relative_to(root)):
            raise ValueError(f'Symlink/escaped OpenAPI input: {name}')
        return file.read_bytes()

    if commit and not run(['git', 'ls-tree', commit, '--', relative], root).stdout:
        return None, relative, commit
    return graph(relative, read), relative, commit


def resolve_node(parsed, file, node):
    seen = set()
    while isinstance(node, dict) and '$ref' in node:
        ref = node['$ref']
        key = (file, ref)
        if key in seen:
            raise ValueError('Cyclic path-item/parameter reference')
        seen.add(key)
        file = reference_file(file, ref)
        node = parsed[file]
        fragment = unquote(urlsplit(ref).fragment)
        if fragment and not fragment.startswith('/'):
            raise ValueError('Path-item/parameter anchors are not supported by Kotlin parity checker')
        for part in fragment.lstrip('/').split('/') if fragment else []:
            node = node[part.replace('~1', '/').replace('~0', '~')]
    return copy.deepcopy(node), file


def parity_document(parsed, entry):
    """Resolve path and parameter identities; oasdiff owns schema semantics."""
    main = copy.deepcopy(parsed[entry])
    for path, original in main['paths'].items():
        item, file = resolve_node(parsed, entry, original)
        for owner in [item] + [v for k, v in item.items() if k in ('get','post','put','patch','delete','options','head','trace')]:
            if 'parameters' in owner:
                owner['parameters'] = [resolve_node(parsed, file, p)[0] for p in owner['parameters']]
        main['paths'][path] = item
    return main


def location_guard(old, new):
    """oasdiff 1.33.0 misses a newly required header when a query has the same name.

    Regression-tested supplement limited to that identity collision. Full structural
    diff sees the added parameter, but upstream's breaking check matches by name.
    """
    findings = []
    for path, item in old['paths'].items():
        for method in ('get','post','put','patch','delete','options','head','trace'):
            if method not in item or method not in new['paths'].get(path, {}):
                continue
            current = new['paths'][path]
            before = {(p['in'],p['name']):p for p in item.get('parameters', []) + item[method].get('parameters', [])}
            after = {(p['in'],p['name']):p for p in current.get('parameters', []) + current[method].get('parameters', [])}
            for (location, name), value in after.items():
                if value.get('required') is True and (location,name) not in before and any(n == name for _, n in before):
                    findings.append({'id':'gate-required-parameter-location-collision', 'level':3,
                                     'operation':method.upper(),'path':path,
                                     'text':f'added required {location} parameter {name}; same name in another location does not make it optional'})
    return findings


def authentication_guard(old, new):
    """Upstream treats added security alternatives as INFO, including no-auth -> auth.

    Only loss of anonymous access is supplemented; adding an OR alternative to an
    already protected operation remains compatible. Other security checks are upstream.
    """
    findings = []
    for path, item in old['paths'].items():
        for method in ('get','post','put','patch','delete','options','head','trace'):
            if method not in item or method not in new['paths'].get(path, {}):
                continue
            before = item[method].get('security', old.get('security', []))
            after = new['paths'][path][method].get('security', new.get('security', []))
            if (not before or {} in before) and after and {} not in after:
                findings.append({'id':'gate-anonymous-access-removed', 'level':3,
                                 'operation':method.upper(),'path':path,
                                 'text':'authentication is now required for a previously anonymous operation'})
    return findings


def compare_graphs(old, new, entry, base_commit=None):
    binary, version = engine()
    with tempfile.TemporaryDirectory(prefix='oasdiff-check-') as temp:
        root = Path(temp)
        config = root / 'gate-config.yaml'
        config.write_text('{}\n')
        for label, source in [('base', old), ('revision', new)]:
            if source is None:
                continue
            for name, data in source[0].items():
                dest = root / label / name
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
        run(['git', 'init', '-q'], root)
        run(['git', 'add', '--', 'revision'] + (['base'] if old else []), root)
        run(['git', '-c', 'core.hooksPath=' + os.devnull, '-c', 'commit.gpgsign=false', '-c', 'user.name=OpenAPI Gate',
             '-c', 'user.email=gate@example.invalid', 'commit', '-qm', 'Captured contract inputs'], root)

        def call(action, inputs, extra=(), allowed=(0,)):
            response = run([str(binary), action, *inputs, '--config', str(config), '--allow-external-refs=false',
                            '--format', 'json', *extra], root, allowed)
            try:
                return response.returncode, json.loads(response.stdout or '{}')
            except ValueError as exc:
                raise ValueError('oasdiff did not return valid JSON') from exc

        warnings = []
        for label in ['revision'] + (['base'] if old else []):
            rc, findings = call('validate', [f'HEAD:{label}/{entry}'], ['--fail-on', 'WARN'], (0, 1))
            if not isinstance(findings, list):
                raise ValueError('Invalid oasdiff validation result')
            if rc:
                raise ValueError(f'{label} OpenAPI validation failed: ' + json.dumps(findings, ensure_ascii=False))
            warnings.extend(findings)
        findings, difference = [], {}
        if old:
            inputs = [f'HEAD:base/{entry}', f'HEAD:revision/{entry}']
            rc, findings = call('breaking', inputs, ['--fail-on', 'WARN', '--flatten-allof', '--auto-upgrade'], (0, 1))
            if not isinstance(findings, list) or any(not isinstance(f, dict) or f.get('level') not in (1, 2, 3) for f in findings):
                raise ValueError('Invalid oasdiff breaking result')
            if bool(rc) != any(f['level'] >= 2 for f in findings):
                raise ValueError('oasdiff exit status and findings disagree')
            _, difference = call('diff', inputs, ['--flatten-allof', '--auto-upgrade'])
            before, after = parity_document(old[1], entry), parity_document(new[1], entry)
            findings.extend(location_guard(before, after))
            findings.extend(authentication_guard(before, after))
        return {'engine': 'oasdiff', 'version': version, 'base_commit': base_commit,
                'comparison': 'compared' if old else 'new-contract', 'checked': True,
                'findings': findings, 'diff': difference, 'validation_notes': warnings,
                'source_sha256': {label: {name: hashlib.sha256(data).hexdigest() for name, data in source[0].items()}
                                  for label, source in [('base', old), ('revision', new)] if source}}


def compare_files(spec_path, base):
    new, entry, _ = source_graph(spec_path)
    old, _, commit = source_graph(spec_path, base)
    return compare_graphs(old, new, entry, commit), parity_document(new[1], entry)


def compare_documents(old, new):
    def capture(doc):
        return graph('api.json', lambda name: json.dumps(doc).encode() if name == 'api.json' else (_ for _ in ()).throw(ValueError('external document not supplied')))
    return compare_graphs(capture(old), capture(new), 'api.json')
