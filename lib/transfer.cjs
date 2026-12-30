'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config.cjs');
const lib = require('./lessons.cjs');
const { locked, replace, checkedBytes, isConflict, conflictHint } = require('./lesson-write.cjs');
const { proposeLocked, validateProposal, planProposal } = require('./lesson-cli.cjs');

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
      const conflict = isConflict(error);
      const status = conflict ? 'conflict' : 'refused';
      const failure = error.code || status;
      if (!error.rollbackErrors) return result(status, conflict ? conflictHint(error) : 'Check storage and permissions before retrying.', { failure });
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
    const documents = rows.map(lesson => {
      const { id, version, supersedes, kind } = lesson.meta;
      const meta = { type: 'lesson', project: scope, id, kind, version: version || 1, status: 'proposed' };
      if (supersedes) meta.supersedes = supersedes;
      const rule = portable(lesson.rule);
      if (!id || ![id,kind,...[supersedes].flat()].filter(Boolean).every(v => /^[\w.-]+$/.test(v))
        || !/^\d+$/.test(meta.version) || !Number.isSafeInteger(Number(meta.version)) || Number(meta.version) < 1
        || validateProposal({ project:scope, kind, rule }).rejected) throw Error('refused');
      return lib.serializeLesson(meta, '# ' + rule);
    });
    // Reserve exclusively. The staging subdirectory makes a partial export unimportable.
    fs.mkdirSync(dir, { mode: 0o700 });
    const staging = path.join(dir, '.pending');
    const owner = fs.lstatSync(dir);
    let stageOwner;
    const written = [];
    const owns = (file, stat) => {
      const current = fs.lstatSync(file, { throwIfNoEntry:false });
      return !!stat && current?.dev === stat.dev && current?.ino === stat.ino;
    };
    const checkOwnership = () => {
      if (!owns(dir, owner) || !owns(staging, stageOwner)) throw Error('conflict');
    };
    try {
      fs.mkdirSync(staging, { mode: 0o700 });
      stageOwner = fs.lstatSync(staging);
      for (const [i, text] of documents.entries()) {
        checkOwnership();
        const file = path.join(staging, i + '.md');
        const fd = fs.openSync(file, 'wx', 0o600);
        const item = { file, owner:fs.fstatSync(fd), revision:crypto.createHash('sha256').update(text).digest('hex') };
        written.push(item);
        try {
          // Record ownership before writing: ENOSPC can leave a partial file.
          fs.writeFileSync(fd, text, { flush:true });
        } catch (error) {
          // A short write is removable only if its bytes are the prefix we wrote.
          try {
            checkOwnership();
            if (owns(file, item.owner)) {
              const bytes = fs.readFileSync(file);
              if (Buffer.from(text).subarray(0, bytes.length).equals(bytes)) item.revision = crypto.createHash('sha256').update(bytes).digest('hex');
            }
          } catch { /* Preserve the original storage failure. */ }
          throw error;
        } finally { fs.closeSync(fd); }
      }
      for (const item of written) {
        checkOwnership();
        if (!owns(item.file, item.owner)) throw Error('conflict');
        checkedBytes(item);
        const destination = path.join(dir, path.basename(item.file));
        fs.linkSync(item.file, destination);
        item.destination = destination;
        checkOwnership();
        if (!owns(item.file, item.owner) || !owns(destination, item.owner)) throw Error('conflict');
        fs.unlinkSync(item.file);
        item.file = null;
      }
      checkOwnership();
      for (const item of written) {
        if (!owns(item.destination, item.owner)) throw Error('conflict');
        checkedBytes({ file:item.destination, revision:item.revision });
      }
      const expected = new Set(['.pending', ...written.map(item => path.basename(item.destination))]);
      if (fs.readdirSync(dir).some(name => !expected.has(name))) throw Error('conflict');
      fs.rmdirSync(staging);
    } catch (error) {
      for (const item of written) {
        for (const file of [item.file,item.destination].filter(Boolean)) {
          try {
            if (owns(dir, owner) && (file === item.destination || owns(staging, stageOwner)) && owns(file, item.owner)) {
              checkedBytes({ file, revision:item.revision });
              fs.unlinkSync(file);
            }
          } catch { /* Report leftovers below; never remove a replacement. */ }
        }
      }
      // Partial writes belong to us too, but modified files do not. Keep the marker
      // whenever cleanup is incomplete, so the destination cannot be imported.
      const leftovers = [];
      try {
        if (owns(dir, owner) && owns(staging, stageOwner)) {
          if (fs.readdirSync(dir).some(name => name !== '.pending')) leftovers.push('.pending');
          else fs.rmdirSync(staging);
        }
      }
      catch { leftovers.push('.pending'); }
      try { if (owns(dir, owner)) fs.rmdirSync(dir); else leftovers.push('destination'); }
      catch { leftovers.push('destination'); }
      return result('refused', leftovers.length ? 'Export failed. Inspect the incomplete destination before retrying.' : 'Export failed. Retry after checking storage.',
        { failure:error.code || (isConflict(error) ? 'conflict' : 'refused'), leftovers });
    }
    return result('success', 'Import the directory in the destination scope.', { count: rows.length });
  }
  const dir = directory(arg);
  const items = fs.readdirSync(dir, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name)).map(entry => {
    if (!entry.isFile() || !entry.name.endsWith('.md')) throw Error('refused');
    const file = path.join(dir, entry.name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > 65536) throw Error('refused');
    const { meta, body } = lib.parseFrontmatter(fs.readFileSync(file, 'utf8'));
    if (meta.type !== 'lesson' || !/^# [^\n]+\n?$/.test(body) || !/^\d+$/.test(meta.version || 1)
      || !Number.isSafeInteger(Number(meta.version || 1)) || Number(meta.version || 1) < 1
      || /[\x00-\x09\x0b-\x1f\x7f]/.test(body)) throw Error('refused');
    const origin = /^[\w.-]{1,32}$/.test(meta.id) ? meta.id : 'lesson';
    return { project: scope, kind: meta.kind, rule: portable(lib.ruleOf(body)), source: 'import ' + origin + ' v' + (meta.version || 1) };
  });
  const today = lib.todayISO();
  const pending = [], reasons = [];
  for (const [i,item] of items.entries()) {
    const { rule, rejected, duplicate } = planProposal(item, today, known);
    let reason = rejected;
    if (!reason && (duplicate || pending.some(p => lib.isDuplicateRule(p.item.rule,rule)))) reason = 'duplicate_rule';
    if (reason) reasons.push({ row:i+1, reason });
    else pending.push({ row:i+1, item:{...item, rule} });
  }
  const duplicates = reasons.filter(r => r.reason === 'duplicate_rule').length;
  const summary = { count:pending.length, skipped: reasons.length, duplicates, rejected: reasons.length - duplicates, reasons };
  if (!pending.length) return result(summary.rejected ? 'refused' : 'success', 'No new proposals.', summary);
  const stop = confirm(`Import into [${scope}] as proposals: ${pending.length}. Duplicates: ${duplicates}. Rejected: ${summary.rejected}.`
    + pending.map(p => `\nRow ${p.row} [${p.item.kind || 'mistake'}]: ${p.item.rule}`).join('')
    + reasons.map(r => `\nRow ${r.row}: ${r.reason}`).join(''));
  if (stop) return { ...stop, ...summary, count: pending.length };
  const ids = [];
  return locked(() => {
    verify(known);
    if (today !== lib.todayISO()) throw Error('conflict');
    for (const {item,row} of pending) {
      try {
        const outcome = proposeLocked(item, today, undefined, undefined, false);
        if (!outcome.proposed) throw Error('conflict');
        ids.push(outcome.proposed.id);
      } catch (error) {
        // A proposal can be committed before a subsequent cleanup error. Include
        // that ID too; never compensate by deleting a user's saved proposal.
        try {
          const committed = lib.readLessons().filter(l => l.project === scope && l.meta.status === 'proposed'
            && !known.some(prior => prior.file === l.file) && !ids.includes(l.meta.id) && l.rule === item.rule);
          ids.push(...committed.map(l => l.meta.id));
        } catch { /* Keep the original failure and the IDs already confirmed. */ }
        return result(isConflict(error) ? 'conflict' : 'refused', 'Check the failed row and retry. Saved proposals will be skipped.',
          { ...summary, ids, failed_row:row, remaining:pending.slice(ids.length).map(p=>p.row), failure:error.code || 'write_failed' });
      }
    }
    return result('pending', 'Run review in this scope.', { ...summary, ids });
  });
}

module.exports = { run };
