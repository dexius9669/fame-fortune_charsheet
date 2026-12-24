"""report_copy: защищённое однократное копирование source.txt -> out/report.txt.
Один домен, одна попытка, один журнал фактов в SQLite (одна строка JSON).
root — абсолютный str, прочие числа — int. Функции: provision, enable, stop,
rotate, revoke, execute, reconcile, accept, undo, status; CLI: cli(lane, argv).
"""
import contextlib, fcntl, hashlib, json, os, secrets, sqlite3, stat, time
from pathlib import Path

REF_SHA = '67ae67de70b8eabf01baf244cd70511c1c1d35665080fbb04fb13cd9aca09ca4'
SCHEMA = 4
DB_NAME = 'report.db'
STAGE_NAME = '.report.stage'
_LOCK_WAIT = 4.8


class ReportError(Exception):
    pass


class _Dispute(Exception):
    def __init__(self, msg):
        super().__init__(msg)
        self.msg = msg


def _point(name):
    """Точка прерывания; по умолчанию pass (переопределяется в тестах)."""
    pass


def _req(cond, msg):
    if not cond:
        raise ReportError(msg)


def _deadline():
    return time.monotonic() + min(_LOCK_WAIT, 4.0)


def _sha256(data):
    return hashlib.sha256(data).hexdigest()


def _sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for c in iter(lambda: f.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()


def _read_file(path):
    with open(path, 'rb') as f:
        return f.read()


def _build_fingerprint():
    base = Path(__file__).resolve().parent
    parts = [_sha256_file(base / n) for n in ('dispatch.py', 'orchestrate.py', 'report_copy.py')]
    return _sha256('\n'.join(parts).encode())


def _fsync_dir(path):
    fd = os.open(path, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _db_path(root):
    return os.path.join(root, DB_NAME)


def _append_event(d, etype, **extra):
    ev = {'type': etype, 'at': time.time()}
    ev.update(extra or {})
    d.setdefault('events', []).append(ev)


def _open(root, create=False, deadline=None):
    path = _db_path(root)
    if not create and not os.path.exists(path):
        raise ReportError('database missing')
    uri = Path(path).as_uri() + ('?mode=rwc' if create else '?mode=rw')
    if deadline is None:
        timeout = min(0.1, _LOCK_WAIT)
    else:
        timeout = min(0.1, max(0.0, deadline - time.monotonic()))
    conn = None
    try:
        conn = sqlite3.connect(uri, uri=True, timeout=timeout, isolation_level=None)
        if create:
            conn.execute('CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, data TEXT NOT NULL)')
        return conn
    except sqlite3.Error as e:
        if conn is not None:
            conn.close()
        raise ReportError('database error: %s' % e)


@contextlib.contextmanager
def _lock(root, deadline):
    fd = os.open(root, os.O_RDONLY)
    locked = False
    try:
        while True:
            if time.monotonic() >= deadline:
                raise ReportError('lock timeout')
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
                locked = True
                break
            except OSError:
                if time.monotonic() >= deadline:
                    raise ReportError('lock timeout')
                time.sleep(0.01)
        if time.monotonic() >= deadline:
            raise ReportError('lock timeout')
        yield
    finally:
        try:
            if locked:
                fcntl.flock(fd, fcntl.LOCK_UN)
        finally:
            os.close(fd)


def _txn(root, fn=None, data=None, deadline=None):
    if deadline is None:
        deadline = _deadline()
    conn = _open(root, create=data is not None, deadline=deadline)
    try:
        if time.monotonic() >= deadline:
            raise ReportError('lock timeout')
        conn.execute('BEGIN IMMEDIATE')
        if data is not None:
            new = data
        else:
            row = conn.execute('SELECT data FROM journal WHERE id=1').fetchone()
            if row is None:
                raise ReportError('journal missing')
            new = json.loads(row[0])
            if time.monotonic() >= deadline:
                raise ReportError('lock timeout')
            fn(new)
        conn.execute('INSERT OR REPLACE INTO journal (id, data) VALUES (1, ?)', (json.dumps(new),))
        conn.execute('COMMIT')
        return new
    except _Dispute as exc:
        try:
            conn.execute('COMMIT')
        except Exception:
            pass
        raise ReportError(exc.msg)
    except BaseException as exc:
        try:
            conn.execute('ROLLBACK')
        except Exception:
            pass
        if isinstance(exc, ReportError):
            raise
        raise ReportError('journal failure: %s' % exc) from exc
    finally:
        conn.close()


def _read_data(root, deadline=None):
    conn = _open(root, deadline=deadline)
    try:
        row = conn.execute('SELECT data FROM journal WHERE id=1').fetchone()
        if row is None:
            raise ReportError('journal missing')
        return json.loads(row[0])
    finally:
        conn.close()


def _op(root, owner, generation, fn, allow_revoked=False):
    _check_types(root, owner, generation)
    deadline = _deadline()
    with _lock(root, deadline):
        def wrap(d):
            _check_authority(d, owner, generation)
            _check_binding(d, root)
            if not allow_revoked and d.get('revoked'):
                raise ReportError('revoked')
            fn(d)
        _txn(root, wrap, deadline=deadline)


def _ctime_ns(st):
    return getattr(st, 'st_ctime_ns', int(st.st_ctime * 1e9))


def _check_types(root, owner, generation):
    _req(isinstance(root, str) and os.path.isabs(root), 'root must be absolute str')
    _req(isinstance(owner, str) and bool(owner), 'owner must be str')
    _req(isinstance(generation, int) and not isinstance(generation, bool), 'generation must be int')


def _check_authority(d, owner, generation):
    _req(d['schema'] == SCHEMA, 'schema mismatch')
    _req(d['owner'] == owner, 'owner mismatch')
    _req(d['generation'] == generation, 'generation mismatch')


def _check_binding(d, root):
    _req(_build_fingerprint() == d['build'], 'build mismatch')
    rs = os.lstat(root)
    _req(stat.S_ISDIR(rs.st_mode) and (rs.st_mode & 0o777) == 0o700, 'root must be private 0700 dir')
    _req((rs.st_dev, rs.st_ino) == (d['root_dev'], d['root_ino']), 'root changed')
    try:
        os_ = os.lstat(os.path.join(root, 'out'))
    except FileNotFoundError:
        raise ReportError('out missing')
    _req(stat.S_ISDIR(os_.st_mode) and (os_.st_dev, os_.st_ino) == (d['out_dev'], d['out_ino']), 'out changed')
    try:
        dbs = os.lstat(_db_path(root))
    except FileNotFoundError:
        raise ReportError('db missing')
    _req(stat.S_ISREG(dbs.st_mode) and (dbs.st_dev, dbs.st_ino) == (d['db_dev'], d['db_ino']), 'db changed')


def _check_source(d, root):
    src = os.path.join(root, 'source.txt')
    try:
        ss = os.lstat(src)
    except FileNotFoundError:
        raise ReportError('source missing')
    _req(stat.S_ISREG(ss.st_mode) and ss.st_nlink == 1, 'source not regular')
    _req((ss.st_dev, ss.st_ino, _ctime_ns(ss)) == (d['src_dev'], d['src_ino'], d['src_ctime']), 'source changed')
    _req(ss.st_size == d['src_size'], 'source size changed')
    _req(_sha256_file(src) == d['src_sha'], 'source content changed')


def _verify_prepared_path(d, path):
    name = os.path.basename(path)
    try:
        st = os.lstat(path)
    except FileNotFoundError:
        raise ReportError(name + ' missing')
    _req((st.st_dev, st.st_ino) == (d['prepared_dev'], d['prepared_ino']), name + ' inode mismatch')
    content = _read_file(path)
    _req(_sha256(content) == d['prepared_sha'] and len(content) == d['prepared_size'], name + ' content changed')
    return st, content


def _verify_out(d, root):
    return _verify_prepared_path(d, os.path.join(root, 'out', 'report.txt'))


def _verify_stage(d, root):
    return _verify_prepared_path(d, os.path.join(root, STAGE_NAME))


def _verify_pending_names(d, root):
    for p in (os.path.join(root, 'out', 'report.txt'), os.path.join(root, STAGE_NAME)):
        if os.path.lexists(p):
            _verify_prepared_path(d, p)


def _check_accepted_safe(d, root):
    rc = d.get('receipt')
    _req(isinstance(rc, dict), 'receipt missing')
    _req(rc.get('id') == d['id'], 'receipt id mismatch')
    _req(rc.get('dev') == d['prepared_dev'] and rc.get('ino') == d['prepared_ino'], 'receipt inode mismatch')
    _req(rc.get('sha') == d['prepared_sha'] and rc.get('size') == d['prepared_size'], 'receipt mismatch')
    _verify_stage(d, root)
    _verify_out(d, root)

def _mark_dispute(d, msg=None):
    d['state'] = 'dispute'
    d['rights'] = 'disabled'
    d['enabled'] = 0
    d['reserved'] = 1
    if d.get('responsible') is None:
        d['responsible'] = d['owner']
    if d.get('deadline') is None:
        d['deadline'] = int(time.time()) + 300
    _append_event(d, 'dispute', reason=msg or 'unknown')


def _dispute_now(root, d, msg, deadline):
    def fn(dd):
        _mark_dispute(dd, msg)
    _txn(root, fn, deadline=deadline)
    raise ReportError(msg)


def _unlink_mine(d, path):
    if not os.path.lexists(path):
        return
    _verify_prepared_path(d, path)
    os.unlink(path)


def _finish_undo(d, root, deadline):
    outdir = os.path.join(root, 'out')
    out = os.path.join(outdir, 'report.txt')
    stage = os.path.join(root, STAGE_NAME)
    try:
        if os.path.lexists(out):
            _check_undo_ready(d, root)
            _unlink_mine(d, out)
            _fsync_dir(outdir)
            _point('undo_output')
        if os.path.lexists(stage):
            _check_undo_ready(d, root)
            _unlink_mine(d, stage)
            _fsync_dir(root)
            _point('undo_stage')
    except ReportError as e:
        _dispute_now(root, d, str(e), deadline)

    def finish(dd):
        dd['undo_pending'] = 0
        dd['state'] = 'undone'
        _append_event(dd, 'undone')
    _txn(root, finish, deadline=deadline)


def _public(d):
    return {'state': d['state'], 'attempt': d['attempt'], 'used': d['used'],
            'reserved': d['reserved'], 'accepted': d['accepted'],
            'generation': d['generation'], 'owner': d['owner'], 'epoch': d['epoch'],
            'enabled': d.get('enabled', 0),
            'id': d.get('id'),
            'responsible': d.get('responsible'),
            'deadline': d.get('deadline'),
            'rights': d.get('rights', 'disabled'),
            'revoked': d.get('revoked', 0),
            'accepted_by': d.get('accepted_by'),
            'accepted_at': d.get('accepted_at'),
            'undo_pending': d.get('undo_pending', 0)}


def _public_with_id(d):
    p = _public(d)
    p['id'] = d.get('id')
    return p


def _safe_request(s):
    if not isinstance(s, str) or not s or len(s) > 64 or s[0] in '-.':
        return False
    return all(c.isalnum() or c in '._-' for c in s)


def _create_stage(root):
    data = _read_file(os.path.join(root, 'source.txt'))
    stage = os.path.join(root, STAGE_NAME)
    fd = os.open(stage, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        os.write(fd, data)
        os.fsync(fd)
    except BaseException:
        os.close(fd)
        try:
            os.unlink(stage)
        except OSError:
            pass
        raise
    else:
        os.close(fd)
    _fsync_dir(root)


def _blank(rs, ss, sha, build, od, db, owner, gen, epoch, expires):
    return {'schema': SCHEMA, 'rights': 'disabled', 'state': 'idle', 'enabled': 0, 'revoked': 0,
            'generation': gen, 'owner': owner, 'epoch': int(epoch), 'expires': int(expires),
            'attempt': 0, 'used': 0, 'reserved': 0, 'accepted': 0,
            'request': None, 'lane': None, 'id': None, 'issued': None,
            'issued_owner': None, 'issued_generation': None, 'issued_epoch': None,
            'accepted_by': None, 'accepted_at': None, 'accepted_owner': None, 'accepted_generation': None,
            'undo_pending': 0, 'responsible': None, 'deadline': None,
            'events': [],
            'root_dev': rs.st_dev, 'root_ino': rs.st_ino,
            'out_dev': od.st_dev, 'out_ino': od.st_ino,
            'db_dev': db.st_dev, 'db_ino': db.st_ino,
            'src_dev': ss.st_dev, 'src_ino': ss.st_ino, 'src_ctime': _ctime_ns(ss),
            'src_size': ss.st_size, 'src_sha': sha, 'build': build,
            'prepared_dev': None, 'prepared_ino': None,
            'prepared_size': None, 'prepared_sha': None, 'receipt': None}


def provision(root, owner, generation, epoch, expires):
    _req(isinstance(root, str) and os.path.isabs(root), 'root must be absolute str')
    _req(isinstance(owner, str) and bool(owner), 'owner must be str')
    for v, n in ((generation, 'generation'), (epoch, 'epoch'), (expires, 'expires')):
        _req(isinstance(v, int) and not isinstance(v, bool), n + ' must be int')
    deadline = _deadline()
    with _lock(root, deadline):
        rs = os.lstat(root)
        _req(stat.S_ISDIR(rs.st_mode) and (rs.st_mode & 0o777) == 0o700, 'root must be private 0700 dir')
        _req(os.listdir(root) == ['source.txt'], 'root must contain only source.txt')
        src = os.path.join(root, 'source.txt')
        ss = os.lstat(src)
        _req(stat.S_ISREG(ss.st_mode) and ss.st_nlink == 1, 'source must be a single regular file')
        sha = _sha256_file(src)
        _req(sha == REF_SHA, 'source hash mismatch')
        os.mkdir(os.path.join(root, 'out'), 0o700)
        build = _build_fingerprint()
        od = os.lstat(os.path.join(root, 'out'))
        _open(root, create=True, deadline=deadline).close()
        db = os.lstat(_db_path(root))
        _txn(root, data=_blank(rs, ss, sha, build, od, db, owner, generation, epoch, expires), deadline=deadline)


def enable(root, owner, generation):
    def fn(d):
        _req(time.time() < d['expires'], 'expired')
        _req(d['state'] != 'dispute', 'dispute unresolved')
        _req(not d.get('undo_pending'), 'undo pending')
        _req(d['rights'] == 'disabled' and not d.get('enabled'), 'not stopped')
        d['rights'] = 'enabled'
        d['enabled'] = 1
    _op(root, owner, generation, fn)


def stop(root, owner, generation):
    def fn(d):
        d['rights'] = 'disabled'
        d['enabled'] = 0
    _op(root, owner, generation, fn)


def rotate(root, owner, generation, new_owner):
    _req(isinstance(new_owner, str) and bool(new_owner), 'new_owner must be str')
    holder = {'error': None}
    def fn(d):
        _req(d['rights'] == 'disabled' and not d.get('enabled'), 'must be stopped')
        _req(not d['reserved'], 'outcome unresolved')
        _req(time.time() < d['expires'], 'expired')
        _req(d['state'] != 'dispute', 'dispute unresolved')
        _req(not d.get('undo_pending'), 'undo pending')
        if d['state'] == 'accepted':
            try:
                _check_accepted_safe(d, root)
            except ReportError as e:
                _mark_dispute(d, str(e))
                holder['error'] = str(e)
                return
        old_owner = d['owner']
        old_generation = d['generation']
        new_generation = old_generation + 1
        _append_event(d, 'rotate', old_owner=old_owner, new_owner=new_owner,
                      old_generation=old_generation, new_generation=new_generation)
        d['owner'] = new_owner
        d['generation'] = new_generation
        d['rights'] = 'disabled'
        d['enabled'] = 0
        d['reserved'] = 0
        if not d['attempt']:
            d['state'] = 'idle'
    _op(root, owner, generation, fn)
    if holder['error'] is not None:
        raise ReportError(holder['error'])
    _point('rotated')


def revoke(root, owner, generation):
    def fn(d):
        _req(not d.get('revoked'), 'already revoked')
        d['rights'] = 'revoked'
        d['revoked'] = 1
        d['enabled'] = 0
    _op(root, owner, generation, fn, allow_revoked=True)


def execute(root, owner, generation, epoch, request, lane):
    _check_types(root, owner, generation)
    _req(isinstance(epoch, int) and not isinstance(epoch, bool), 'epoch must be int')
    _req(lane in ('dispatch', 'orchestrate'), 'bad lane')
    _req(_safe_request(request), 'bad request')
    deadline = _deadline()
    with _lock(root, deadline):
        holder = {'new': False}

        def _authority(d):
            _check_authority(d, owner, generation)
            _check_binding(d, root)
            _req(not d.get('revoked'), 'revoked')
            _req(d['epoch'] == epoch, 'epoch mismatch')

        def _full(d):
            _req(d['rights'] == 'enabled' and d.get('enabled'), 'not enabled')
            _req(time.time() < d['expires'], 'expired')
            _check_binding(d, root)
            _check_source(d, root)

        def _reserve(d):
            _authority(d)
            if d['attempt']:
                _req(d['request'] == request, 'different request')
                _req(d.get('issued_owner') == owner and d.get('issued_generation') == generation,
                     'outcome already spent by another generation')
                return
            _full(d)
            d['attempt'] = d['used'] = d['reserved'] = 1
            d['accepted'] = 0
            d['request'] = request
            d['lane'] = lane
            d['id'] = secrets.token_hex(8)
            d['issued'] = time.time()
            d['issued_owner'] = owner
            d['issued_generation'] = generation
            d['issued_epoch'] = epoch
            d['state'] = 'issued'
            _append_event(d, 'issued', id=d['id'], request=request, lane=lane)
            holder['new'] = True
            _point('before_commit')

        data = _txn(root, _reserve, deadline=deadline)
        _point('issued')

        if not holder['new']:
            if data['state'] in ('accepted', 'undone'):
                if not data.get('id'):
                    raise ReportError('terminal outcome missing id; run reconcile explicitly')
                return _public_with_id(data)
            if data['state'] == 'awaiting_review':
                if not data.get('id') or data.get('receipt') is None:
                    raise ReportError('awaiting_review outcome missing receipt; run reconcile explicitly')
                try:
                    _check_issued(data, root)
                except ReportError as e:
                    raise ReportError('replay verification failed; run reconcile explicitly: %s' % e)
                rc = data.get('receipt')
                if not isinstance(rc, dict) or rc.get('id') != data['id']:
                    raise ReportError('receipt id mismatch; run reconcile explicitly')
                return _public_with_id(data)
            raise ReportError('outcome not completed or disputed; run reconcile explicitly')

        stage = os.path.join(root, STAGE_NAME)
        _create_stage(root)
        st = os.lstat(stage)

        def _prepare(d):
            sha = _sha256_file(stage)
            _req(sha == d['src_sha'] and st.st_size == d['src_size'], 'stage content mismatch')
            d['prepared_dev'] = st.st_dev
            d['prepared_ino'] = st.st_ino
            d['prepared_size'] = st.st_size
            d['prepared_sha'] = sha
        _txn(root, _prepare, deadline=deadline)
        _point('prepared')

        def _link(d):
            _authority(d)
            _full(d)
            outdir = os.path.join(root, 'out')
            out = os.path.join(outdir, 'report.txt')
            _req(not os.listdir(outdir), 'out not empty')
            try:
                sst = os.lstat(stage)
            except FileNotFoundError:
                raise ReportError('stage missing')
            _req((sst.st_dev, sst.st_ino) == (d['prepared_dev'], d['prepared_ino']), 'stage mismatch')
            stage_content = _read_file(stage)
            _req(_sha256(stage_content) == d['src_sha'] and len(stage_content) == d['src_size'],
                 'stage changed before link')
            os.link(stage, out)
            _fsync_dir(outdir)
            _point('linked')
            ost = os.lstat(out)
            _req((ost.st_dev, ost.st_ino) == (d['prepared_dev'], d['prepared_ino']), 'output inode mismatch')
            content = _read_file(out)
            sha = _sha256(content)
            _req(sha == d['prepared_sha'] and len(content) == d['prepared_size'], 'output content mismatch')
            d['receipt'] = {'id': d['id'], 'size': len(content), 'sha': sha,
                            'dev': ost.st_dev, 'ino': ost.st_ino}
        _txn(root, _link, deadline=deadline)
        _point('receipt')

        def _close(d):
            d['state'] = 'awaiting_review'
            d['rights'] = 'disabled'
            d['enabled'] = 0
        return _public_with_id(_txn(root, _close, deadline=deadline))


def reconcile(root, owner, generation):
    _check_types(root, owner, generation)
    deadline = _deadline()
    with _lock(root, deadline):
        d = _read_data(root, deadline=deadline)
        _check_authority(d, owner, generation)
        _check_binding(d, root)
        _req(not d.get('revoked'), 'revoked')

        if d.get('undo_pending'):
            if d.get('state') == 'dispute':
                raise ReportError('dispute unresolved')
            try:
                _check_undo_ready(d, root)
            except ReportError as e:
                _dispute_now(root, d, str(e), deadline)
            _point('undo_pending')
            _finish_undo(d, root, deadline)
            return

        if not d['attempt']:
            return
        if d['state'] == 'accepted' and not d.get('undo_pending'):
            try:
                _check_accepted_safe(d, root)
            except ReportError as e:
                def fn(dd):
                    _mark_dispute(dd, str(e))
                _txn(root, fn, deadline=deadline)
            return
        if d['state'] in ('accepted', 'undone', 'dispute'):
            return

        if d.get('prepared_ino') is None:
            def fn(dd):
                _mark_dispute(dd, 'outcome cannot be corroborated')
            _txn(root, fn, deadline=deadline)
            return

        try:
            _check_issued(d, root)
        except ReportError as e:
            def fn(dd):
                _mark_dispute(dd, str(e))
            _txn(root, fn, deadline=deadline)
            return

        if d.get('receipt') is not None:
            if (d['state'] != 'awaiting_review' or d.get('rights') != 'disabled'
                    or d.get('enabled') or not d['reserved']):
                def fn(dd):
                    dd['state'] = 'awaiting_review'
                    dd['rights'] = 'disabled'
                    dd['enabled'] = 0
                    dd['reserved'] = 1
                _txn(root, fn, deadline=deadline)
            return

        st, content = _verify_out(d, root)
        def fn(dd):
            dd['receipt'] = {'id': dd['id'], 'size': len(content), 'sha': _sha256(content),
                             'dev': st.st_dev, 'ino': st.st_ino}
            dd['state'] = 'awaiting_review'
            dd['rights'] = 'disabled'
            dd['enabled'] = 0
            dd['reserved'] = 1
        _txn(root, fn, deadline=deadline)


def accept(root, owner, generation, reviewer):
    _req(isinstance(reviewer, str) and bool(reviewer), 'reviewer must be str')
    def fn(d):
        _check_authority(d, owner, generation)
        _req(not d.get('revoked'), 'revoked')
        _req(time.time() < d['expires'], 'expired')
        _check_binding(d, root)
        _check_source(d, root)
        _req(reviewer != d['owner'], 'owner cannot review')
        _req(d['state'] == 'awaiting_review', 'not awaiting review')
        _req(d['accepted'] == 0, 'already accepted')
        _req(d.get('attempt') == 1, 'no attempt')
        _req(d.get('issued_owner') == owner, 'issued owner mismatch')
        _req(d.get('issued_generation') == generation, 'issued generation mismatch')
        _req(d.get('issued_epoch') == d['epoch'], 'epoch mismatch')
        rc = d.get('receipt')
        _req(isinstance(rc, dict), 'receipt missing')
        _req(rc.get('id') == d['id'], 'receipt id mismatch')
        _req(rc.get('dev') == d['prepared_dev'] and rc.get('ino') == d['prepared_ino'], 'receipt inode mismatch')
        _req(rc.get('sha') == d['prepared_sha'] and rc.get('size') == d['prepared_size'], 'receipt mismatch')
        _verify_stage(d, root)
        _verify_out(d, root)
        d['accepted'] = 1
        d['accepted_by'] = reviewer
        d['accepted_at'] = time.time()
        d['accepted_owner'] = d['owner']
        d['accepted_generation'] = d['generation']
        d['reserved'] = 0
        d['state'] = 'accepted'
        _append_event(d, 'accepted', reviewer=reviewer)
    _op(root, owner, generation, fn)


def undo(root, owner, generation):
    _check_types(root, owner, generation)
    deadline = _deadline()
    with _lock(root, deadline):
        d = _read_data(root, deadline=deadline)
        _check_authority(d, owner, generation)
        _req(not d.get('revoked'), 'revoked')
        _check_binding(d, root)

        if d['state'] == 'undone' and not d.get('undo_pending'):
            return

        if d.get('undo_pending'):
            if d.get('state') == 'dispute':
                raise ReportError('dispute unresolved')
            try:
                _check_undo_ready(d, root)
            except ReportError as e:
                _dispute_now(root, d, str(e), deadline)
            _point('undo_pending')
            _finish_undo(d, root, deadline)
            return

        _req(time.time() < d['expires'], 'expired')
        _req(d['state'] == 'accepted' and d['accepted'] == 1, 'not accepted')
        _req(d.get('accepted_owner') == owner and d.get('accepted_generation') == generation, 'not own accepted')
        _check_binding(d, root)
        _check_source(d, root)

        try:
            _verify_out(d, root)
            _verify_stage(d, root)
        except ReportError as e:
            _dispute_now(root, d, str(e), deadline)

        def mark(dd):
            dd['undo_pending'] = 1
            _append_event(dd, 'undo_pending')
        d = _txn(root, mark, deadline=deadline)
        _point('undo_pending')
        _finish_undo(d, root, deadline)


def status(root):
    _req(isinstance(root, str), 'root must be str')
    deadline = _deadline()
    with _lock(root, deadline):
        return _public(_read_data(root, deadline=deadline))


def cli(lane, argv):
    if lane not in ('dispatch', 'orchestrate') or not isinstance(argv, (list, tuple)) or len(argv) != 5:
        print(json.dumps({'error': 'bad arguments'}))
        return 2
    root, owner, generation, epoch, request = argv
    if not isinstance(root, str) or not isinstance(owner, str) or not isinstance(request, str):
        print(json.dumps({'error': 'bad arguments'}))
        return 2
    try:
        generation = int(generation)
        epoch = int(epoch)
    except (TypeError, ValueError):
        print(json.dumps({'error': 'bad arguments'}))
        return 2
    if not _safe_request(request):
        print(json.dumps({'error': 'bad request'}))
        return 2
    try:
        result = execute(root, owner, generation, epoch, request, lane)
    except ReportError as e:
        print(json.dumps({'error': str(e)}))
        return 1
    except Exception:
        print(json.dumps({'error': 'internal error'}))
        return 3
    print(json.dumps(result))
    return 0


def _check_undo_ready(d, root):
    _req(d.get('state') != 'dispute', 'dispute unresolved')
    _req(not d.get('revoked'), 'revoked')
    _req(time.time() < d['expires'], 'expired')
    _req(d.get('undo_pending'), 'no undo pending')
    _req(d.get('accepted_owner') == d['owner'], 'not own accepted')
    _req(d.get('accepted_generation') == d['generation'], 'accept generation changed')
    _check_binding(d, root)
    _check_source(d, root)
    rc = d.get('receipt')
    _req(isinstance(rc, dict), 'receipt missing')
    _req(rc.get('id') == d['id'], 'receipt id mismatch')
    _req(rc.get('dev') == d['prepared_dev'] and rc.get('ino') == d['prepared_ino'], 'receipt inode mismatch')
    _req(rc.get('sha') == d['prepared_sha'] and rc.get('size') == d['prepared_size'], 'receipt mismatch')
    _verify_pending_names(d, root)


def _check_issued(d, root):
    _req(time.time() < d['expires'], 'expired')
    _check_binding(d, root)
    _check_source(d, root)
    _req(d.get('prepared_ino') is not None, 'not prepared')
    _verify_stage(d, root)
    rc = d.get('receipt')
    if rc is not None:
        _req(isinstance(rc, dict), 'receipt invalid')
        _req(rc.get('id') == d['id'], 'receipt id mismatch')
        _req(rc.get('dev') == d['prepared_dev'] and rc.get('ino') == d['prepared_ino'], 'receipt inode mismatch')
        _req(rc.get('sha') == d['prepared_sha'] and rc.get('size') == d['prepared_size'], 'receipt mismatch')
        _verify_out(d, root)
    else:
        _verify_out(d, root)
