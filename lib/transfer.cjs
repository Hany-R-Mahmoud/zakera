'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config.cjs');
const lib = require('./lessons.cjs');
const { locked, replace, checkedBytes } = require('./lesson-write.cjs');
const { proposeLocked, validateProposal, rejectedRecently } = require('./lesson-cli.cjs');

function directory(dir) {
  if (dir.split(path.sep).includes('..')) throw Error('refused');
  const full = path.resolve(dir);
  for (let p = full; p !== path.dirname(p); p = path.dirname(p)) {
    if (process.platform === 'darwin' && ['/var','/tmp'].includes(p) && fs.realpathSync(p) === '/private' + p) break;
    if (!fs.lstatSync(p).isDirectory()) throw Error('refused');
  }
  return fs.realpathSync(full);
}

function snapshot(lessons) {
  return lessons.map(l => {
    const text = fs.readFileSync(l.file, 'utf8');
    if (crypto.createHash('sha256').update(text).digest('hex') !== l.revision) throw Error('conflict');
    return { project: path.basename(path.dirname(l.file)), name: path.basename(l.file), text };
  });
}

function backupDir(create = true) {
  const dir = path.join(config.home(), 'backups', 'memory');
  for (const part of [config.home(), path.dirname(dir), dir]) {
    if (create) fs.mkdirSync(part, { recursive: true, mode: 0o700 });
    const stat = fs.lstatSync(part, { throwIfNoEntry: false });
    if (!stat) throw Error(create ? 'refused' : 'not_found');
    if (!stat.isDirectory() || (part === dir && (stat.mode & 0o077))) throw Error('refused');
  }
  return dir;
}

function signature(dir, data, create) {
  const file = path.join(dir, '.key');
  if (create && !fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32), { mode: 0o600, flag: 'wx' });
  if (!fs.lstatSync(file).isFile()) throw Error('refused');
  return crypto.createHmac('sha256', fs.readFileSync(file)).update(data).digest('hex');
}

function save(entries) {
  const dir = backupDir();
  const data = JSON.stringify(entries);
  const id = crypto.randomUUID();
  replace({ file: path.join(dir, id + '.json') }, JSON.stringify({ data, mac: signature(dir, data, true) }));
  return id;
}

function load(id) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw Error('refused');
  const dir = backupDir(false);
  const file = path.join(dir, id + '.json');
  if (!fs.existsSync(file)) throw Error('not_found');
  if (!fs.lstatSync(file).isFile()) throw Error('refused');
  const { data, mac } = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (signature(dir, data, false) !== mac) throw Error('refused');
  return JSON.parse(data);
}

function verify(known) {
  const current = lib.readLessons();
  const revisions = new Map(current.map(l => [l.file, l.revision]));
  if (current.length !== known.length || known.some(l => revisions.get(l.file) !== l.revision)) throw Error('conflict');
}

function restore(entries, known, semantic) {
  verify(known);
  const existing = new Map(known.map(l => [l.file, l]));
  const writes = entries.map(({ project, name, text }) => {
    if (!project || [project,name].some(v => v !== path.basename(v) || v === '.' || v === '..') || !name.endsWith('.md')) throw Error('refused');
    const dir = path.join(config.lessonsRoot(), project);
    const parent = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (parent && !parent.isDirectory()) throw Error('refused');
    const file = path.join(dir, name);
    const lesson = existing.get(file);
    if (!lesson && fs.lstatSync(file, { throwIfNoEntry: false })) throw Error('conflict');
    existing.delete(file);
    return { lesson: lesson || { file }, text };
  });
  const recovery = save(snapshot(known));
  semantic.dropIndex();
  const changed = [];
  try {
    for (const { lesson, text } of writes) {
      const dir = path.dirname(lesson.file);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      if (!fs.lstatSync(dir).isDirectory()) throw Error('refused');
      const before = lesson.revision && checkedBytes(lesson);
      replace(lesson, text);
      changed.push({ file: lesson.file, before, revision: crypto.createHash('sha256').update(text).digest('hex') });
    }
    for (const lesson of existing.values()) {
      const before = checkedBytes(lesson);
      fs.unlinkSync(lesson.file);
      changed.push({ file: lesson.file, before });
    }
  } catch (error) {
    if (!changed.length) throw error;
    error.recovery = recovery;
    error.rollbackErrors = [];
    for (const item of changed.reverse()) {
      try {
        if (item.before) replace(item, item.before);
        else {
          checkedBytes(item);
          fs.unlinkSync(item.file);
        }
      } catch (failure) {
        error.rollbackErrors.push(failure.code || 'unknown');
      }
    }
    throw error;
  }
  return recovery;
}

function portable(rule) {
  return lib.redact(rule, Infinity).replace(/(?:\/(?:Users|home|private|var|tmp)\/|[A-Za-z]:[\\/]|~\/)\S+/g, '[path]');
}

function run(op, arg, scope, known, confirm, result) {
  if (op === 'backup') {
    const entries = snapshot(known);
    locked(() => verify(known));
    return result('success', 'Use restore with this backup ID.', { backup: save(entries), count: entries.length });
  }
  if (op === 'restore') {
    const entries = load(arg);
    const stop = confirm('Replace all ' + known.length + ' lessons across all scopes with ' + entries.length + ' from ' + arg + '? A recovery backup will be saved.');
    if (stop) return stop;
    const semantic = require('./semantic.cjs');
    let recovery;
    try {
      recovery = locked(() => restore(entries, known, semantic));
    } catch (error) {
      const conflict = error.message === 'conflict' || ['STORE_BUSY', 'LESSON_CHANGED'].includes(error.code);
      const status = conflict ? 'conflict' : 'refused';
      const failure = error.code || status;
      if (!error.rollbackErrors) return result(status, conflict ? 'Check the latest lessons and retry.' : 'Check storage and permissions before retrying.', { failure });
      const errors = error.rollbackErrors;
      const rollback = errors.length ? 'incomplete' : 'complete';
      const next = errors.length ? 'Inspect the store before using the recovery backup.' : 'Previous lessons restored.';
      return result(status, `Restore failed (${failure}). Rollback ${rollback}: ${errors.length} errors${errors.length ? ' (' + errors.join(', ') + ')' : ''}. ${next}`,
        { recovery: error.recovery, failure, rollback, rollback_errors: errors });
    }
    let index;
    try { index = semantic.rebuild().status; } catch { index = 'degraded'; }
    return result('success', index === 'degraded' ? 'Run rebuild when the engine is available.' : 'Check list.', { recovery, index, count: entries.length });
  }
  const local = known.filter(l => l.project === scope);
  if (op === 'export') {
    if (['.', '..'].includes(path.basename(arg))) throw Error('refused');
    const dir = path.join(directory(path.dirname(arg)), path.basename(arg));
    const rows = local.filter(l => !['deleted','rejected'].includes(lib.effectiveStatus(l.meta)));
    fs.mkdirSync(dir, { mode: 0o700 });
    for (const [i, lesson] of rows.entries()) {
      const { id, version, supersedes, kind } = lesson.meta;
      const meta = { type: 'lesson', project: scope, id, kind, version: version || 1, status: 'proposed' };
      if (supersedes) meta.supersedes = supersedes;
      if (![id,kind,...[supersedes].flat()].filter(Boolean).every(v => /^[\w.-]+$/.test(v)) || !/^\d+$/.test(meta.version)) throw Error('refused');
      replace({ file: path.join(dir, i + '.md') }, lib.serializeLesson(meta, '# ' + portable(lesson.rule)));
    }
    return result('success', 'Import the directory in the destination scope.', { count: rows.length });
  }
  const dir = directory(arg);
  const items = fs.readdirSync(dir, { withFileTypes: true }).map(entry => {
    if (!entry.isFile() || !entry.name.endsWith('.md')) throw Error('refused');
    const file = path.join(dir, entry.name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536) throw Error('refused');
    const { meta, body } = lib.parseFrontmatter(fs.readFileSync(file, 'utf8'));
    if (meta.type !== 'lesson' || !/^# [^\n]+\n?$/.test(body) || !/^\d+$/.test(meta.version || 1)
      || /[\x00-\x09\x0b-\x1f\x7f]/.test(body)) throw Error('refused');
    const origin = /^[\w.-]{1,32}$/.test(meta.id) ? meta.id : 'lesson';
    return { project: scope, kind: meta.kind, rule: portable(lib.ruleOf(body)), source: 'import ' + origin + ' v' + (meta.version || 1) };
  });
  const pending = [];
  let skipped = 0;
  for (const item of items) {
    if ([...local,...pending].some(l => lib.isDuplicateRule(l.rule, item.rule))) skipped++;
    else pending.push(item);
  }
  if (!pending.length) return result('success', 'No new proposals.', { skipped });
  const stop = confirm('Import into [' + scope + '] as proposals: ' + pending.length + '. Skip duplicates/conflicts: ' + skipped);
  if (stop) return { ...stop, skipped, count: pending.length };
  const ids = [];
  locked(() => {
    verify(known);
    for (const item of pending) {
      const outcome = proposeLocked(item, lib.todayISO());
      if (outcome.proposed) ids.push(outcome.proposed.id);
      else skipped++;
    }
  });
  return result(ids.length ? 'pending' : 'refused', 'Run review in this scope.', { ids, skipped });
}

module.exports = { run };
