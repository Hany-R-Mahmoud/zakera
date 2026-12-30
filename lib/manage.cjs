'use strict';
const fs = require('node:fs');
const lib = require('./lessons.cjs');
const cli = require('./lesson-cli.cjs');
const terminal = require('./terminal.cjs');
const { locked, isConflict, conflictHint } = require('./lesson-write.cjs');

const codes = { success: 0, pending: 0, conflict: 3, not_found: 4, refused: 2, cancelled: 1 };
const state = lesson => lib.effectiveStatus(lesson.meta);
const version = lesson => Number(lesson.meta.version || 1);

function row(lesson) {
  const { meta, project, rule, body } = lesson;
  return { id: meta.id, scope: project, version: version(lesson), lesson_status: state(lesson), expires: meta.expires,
    pinned: String(meta.pinned) === 'true', rule: lib.redact(rule, Infinity), source: meta.source && lib.redact(meta.source),
    evidence: lib.redact(body.match(/^## Evidence\n(.+)$/m)?.[1]) || undefined,
    supersedes: meta.supersedes, topic_key: meta.topic_key };
}

function target(known, id, scope) {
  const matches = known.filter(l => l.meta.id === id);
  if (!id || !matches.some(l => l.project === scope)) throw Error('not_found');
  if (matches.length !== 1 || (matches[0].meta.project && matches[0].meta.project !== scope)) throw Error('conflict');
  return matches[0];
}

function check(known, shown) {
  if (!known.some(l => l.file === shown.file)) throw Error('conflict');
  const current = target(known, shown.meta.id, shown.project);
  if (current.file !== shown.file || current.revision !== shown.revision || state(current) !== state(shown)) throw Error('conflict');
  return current;
}

function history(known, lesson) {
  const family = new Set([lesson.meta.id]);
  const local = known.filter(l => l.project === lesson.project);
  for (let size = 0; size !== family.size;) {
    size = family.size;
    for (const l of local) {
      const ids = [l.meta.id, l.meta.supersedes].flat().filter(Boolean);
      if (ids.some(id => family.has(id))) ids.forEach(id => family.add(id));
    }
  }
  return local.filter(l => family.has(l.meta.id) && state(l) !== 'deleted').sort((a,b) => version(a) - version(b));
}

function parse(args) {
  const opts = { values: [] };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) { opts.values.push(arg); continue; }
    const key = arg.slice(2);
    if (Object.hasOwn(opts, key)) throw Error('refused');
    if (['global','json','approve','dry-run','due','ignore','semantic'].includes(key)) opts[key] = true;
    else if (['project','status','version','limit','candidate','merge','defer','from'].includes(key) && args[i+1] && !args[i+1].startsWith('--')) opts[key] = args[++i];
    else throw Error('refused');
  }
  if (opts.global && opts.project) throw Error('refused');
  return opts;
}

function run(op, args, nested, context) {
  const opts = parse(args);
  const flags = { approve: 'remember', limit: 'recall', status: 'list', version: 'revert', from:'revert',
    'dry-run':'clean', due:'review', candidate:'review', merge:'review', ignore:'review', defer:'review' };
  if (Object.keys(flags).some(key => opts[key] && flags[key] !== op)) throw Error('refused');
  const inbox = op === 'clean' || opts.due || opts.candidate;
  if ((opts.semantic && !inbox) || ((opts.ignore || opts.defer || opts.merge) && !opts.candidate)) throw Error('refused');
  const [id, replacement] = opts.values;
  const count = ['backup','list','review','clean'].includes(op) ? 0 : op === 'edit' ? 2 : 1;
  if (opts.values.length !== count || opts.values.some(v => !v.trim())) throw Error('refused');
  const interactive = !opts.json && terminal.atTerminal();
  const whole = op === 'backup' || (op === 'restore' && !nested);
  if (whole && (opts.project || opts.global)) throw Error('refused');
  const scope = whole ? 'all' : opts.global ? 'global' : opts.project || lib.resolveProject(process.cwd(), {readOnly:!!inbox}).project;
  if (!whole && (!scope || lib.safeProject(scope) !== scope || ['unknown','home','scratch'].includes(scope))) throw Error('refused');
  context.scope = scope;
  if (!whole && id && !['remember','recall','export','import'].includes(op)) context.id = id;
  const result = (status, next, data = {}) => ({ scope, status, next, ...data });
  const confirm = message => {
    if (!interactive) return result('refused', 'Run in a terminal without --json to confirm.');
    if (!terminal.confirmed(message + '\nType yes to continue: ')) return result('cancelled', 'No change requested.');
  };
  const known = lib.readLessons({ includeIncomplete:!!inbox });
  if (inbox) return require('./clean.cjs').run(known,scope,opts,result,interactive);
  if (whole || ['export','import'].includes(op)) return require('./transfer.cjs').run(op, id, scope, known, confirm, result);
  if (op === 'list' || op === 'review' || op === 'recall') {
    const status = op === 'review' ? 'proposed' : op === 'list' ? opts.status || 'approved' : 'approved';
    if (!['all','approved','proposed','rejected','expired','superseded','archived','deleted'].includes(status)) throw Error('refused');
    let rows = known.filter(l => (l.project === scope || ((!opts.project || op === 'recall') && l.project === 'global'))
      && (op === 'review' ? l.meta.status === 'proposed' : status === 'all' ? state(l) !== 'deleted' : state(l) === status));
    if (op === 'recall') {
      const hits = require('./search.cjs').search(id, { project: scope, approvedOnly: true, refreshAll: true,
        limit: Math.min(10, Math.max(1, Number(opts.limit) || 4)) }).hits;
      rows = hits.map(hit => rows.find(l => l.file === hit.file)).filter(Boolean);
    }
    if (op === 'review') rows = rows.filter(require('./clean.cjs').proposalDue);
    if (op === 'review' && interactive) {
      for (const lesson of rows) {
        const reply = terminal.answer(cli.preview(lesson) + 'Type yes to approve, no to reject, Enter to skip: ');
        if (!['yes','no'].includes(reply)) continue;
        if (!cli.setStatus(lesson.meta.id, reply === 'yes' ? 'approved' : 'rejected', lib.todayISO(), lesson)) throw Error('conflict');
      }
      return run('review', [...args, '--json'], nested, context);
    }
    const pending = op === 'review' && rows.length;
    return result(pending ? 'pending' : 'success', pending ? 'Run review in a terminal.' : 'Use show with a lesson ID and its scope.', { lessons: rows.map(row) });
  }
  if (op === 'remember' || op === 'edit' || op === 'revert') {
    const parent = op === 'remember' ? null : target(known, id, scope);
    if (parent && state(parent) !== 'approved') throw Error('refused');
    let old;
    if (op === 'revert') {
      const matches = history(known, parent).filter(l => version(l) === Number(opts.version) && state(l) === 'superseded'
        && (!opts.from || l.meta.id === opts.from));
      if (matches.length !== 1) throw Error(matches.length ? 'conflict' : 'not_found');
      old = matches[0];
    }
    const rule = old?.rule || replacement || id;
    if (parent && lib.isDuplicateRule(parent.rule, rule)) return result('refused', 'Supply a different rule.', row(parent));
    const proposal = locked(() => {
      const fresh = lib.readLessons();
      if (parent) check(fresh, parent);
      if (old) check(fresh, old);
      const outcome = cli.proposeLocked({ rule, project: scope, kind: parent?.meta.kind, supersedes: parent?.meta.id,
        source: old ? 'revert ' + old.meta.id : 'manual' }, lib.todayISO(), old?.meta.id);
      if (outcome.rejected) return outcome;
      return { lesson: target(lib.readLessons(), (outcome.proposed || outcome.renewed).id, scope) };
    });
    if (proposal.rejected) return result('refused', proposal.rejected === 'superseded' ? 'Use history and lesson revert to propose an older version.' : proposal.rejected);
    let { lesson } = proposal;
    const before = parent ? { previous_rule: row(parent).rule } : {};
    if (op === 'remember' && opts.approve && interactive && state(lesson) === 'proposed') {
      if (!terminal.confirmed(cli.preview(lesson) + 'Type yes to approve: ')) return result('cancelled', 'Proposal kept for review.', row(lesson));
      lesson = cli.setStatus(lesson.meta.id, 'approved', lib.todayISO(), lesson);
      if (!lesson) throw Error('conflict');
    }
    return lesson.meta.status === 'proposed' ? result('pending', 'Run review in this scope.', { ...before, ...row(lesson) })
      : result('success', 'Use recall to find this lesson.', row(lesson));
  }
  const shown = target(known, id, scope);
  context.version = version(shown);
  const status = state(shown);
  if (status === 'deleted' && !['restore','purge'].includes(op)) throw Error('not_found');
  if (op === 'show') return result('success', 'Use history to see revisions.', row(shown));
  if (op === 'history') return result('success', 'Use show for a version.', { lessons: history(known, shown).map(row) });
  if (fs.lstatSync(shown.file).nlink !== 1) throw Error('refused');
  const transitions = { archive: { approved: 'archived' }, restore: { archived: 'approved', deleted: 'archived' },
    forget: { approved: 'deleted', archived: 'deleted' }, purge: { deleted: 'purged' },
    pin: { approved: 'approved' }, unpin: { approved: 'approved' } };
  const next = transitions[op]?.[status];
  if (!next) throw Error('refused');
  const priorIds = op === 'purge' ? [shown.meta.supersedes].flat().filter(Boolean) : [];
  const predecessors = priorIds.map(key => {
    if (!known.some(l => l.meta.id === key)) return null;
    if (!known.some(l => l.meta.id === key && l.project === scope) || key === id) throw Error('conflict');
    return target(known, key, scope);
  });
  if (['forget','restore','purge'].includes(op)) {
    const stop = confirm(op + ' [' + scope + '] ' + id + ' v' + version(shown) + ' (' + status + ' to ' + next + ')\n' + row(shown).rule
      + (predecessors.includes(null) ? '\nMissing predecessor(s) will be skipped.' : '')
      + (op === 'purge' ? '\nPermanent. Backups, exports and previously sent context remain.' : ''));
    if (stop) return { ...stop, id, version: version(shown), lesson_status: status };
  }
  return locked(() => {
    const fresh = lib.readLessons();
    const lesson = check(fresh, shown);
    require('./integrity.cjs').checkIdentity(lesson);
    if (op === 'purge') {
      const verified = predecessors.map((prior,i) => {
        if (prior) return check(fresh,prior);
        if (fresh.some(l => l.meta.id === priorIds[i])) throw Error('conflict');
        return null;
      });
      // Persist the derived state before removing the edge that hid the predecessor.
      for (const prior of verified.filter(Boolean)) {
        if (state(prior) === 'superseded') cli.update(prior, { status: 'superseded' });
      }
      require('./integrity.cjs').retire(lesson);
      require('./semantic.cjs').dropIndex();
      fs.unlinkSync(lesson.file);
      return result('success', 'Use list to see remaining lessons.', { id, version: version(lesson) });
    }
    if (op === 'restore' && next === 'approved') {
      if (['changed','lifecycle_changed','retired','ledger_unreadable'].includes(lesson.meta.integrity)) throw Error('conflict');
      const topic = lesson.meta.topic_key;
      if (lib.expired(lesson.meta) || fresh.some(l => l.project === scope && state(l) === 'approved'
        && ((topic && topic === l.meta.topic_key) || lib.isDuplicateRule(l.rule, lesson.rule)))) throw Error('conflict');
    }
    const changes = { status: next, updated: lib.todayISO() };
    if (op === 'pin' || op === 'unpin') changes.pinned = op === 'pin' ? true : undefined;
    cli.update(lesson, changes);
    const updated = { ...lesson, meta: { ...lesson.meta, ...changes } };
    return result('success', next === 'approved' ? 'Use recall.' : 'Use lesson restore with this ID.', row(updated));
  });
}

function display(data) {
  const lines = [data.operation + ' — ' + data.status + (data.scope ? ' [' + data.scope + ']' : '')];
  if (data.counts) lines.push(JSON.stringify(data.counts) + ' · ' + data.bytes + ' bytes · semantic: ' + data.semantic);
  for (const item of data.candidates || []) {
    lines.push(item.kind + ' ' + item.key, item.reason, 'Active affected: ' + item.active_affected + ' · rule characters: ' + item.active_chars);
    if (item.file) lines.push(item.file);
    if (item.next) lines.push(item.next);
    for (const source of item.sources) lines.push('  ' + JSON.stringify(source));
    for (const original of item.originals || []) lines.push('  Replaces ' + JSON.stringify(original));
    if (item.character_delta !== undefined) lines.push('Rule character change: ' + item.character_delta + ' · disk bytes freed: 0');
    lines.push('Options: ' + item.choices.join(', '));
  }
  if (data.previous_rule) lines.push('- ' + data.previous_rule);
  for (const item of data.lessons || (data.id ? [data] : [])) {
    lines.push([item.id, '[' + item.scope + ']', item.version && 'v' + item.version, item.lesson_status, item.pinned && 'pinned'].filter(Boolean).join(' '));
    if (item.expires) lines.push('  Expires: ' + item.expires);
    if (item.rule) lines.push((data.previous_rule ? '+ ' : '  ') + item.rule);
    if (item.source) lines.push('  Source: ' + item.source);
    if (item.evidence) lines.push('  Evidence: ' + item.evidence);
  }
  for (const {row,reason} of data.reasons || []) lines.push(`Row ${row}: ${reason}`);
  for (const key of ['backup','recovery','count','skipped','duplicates','rejected','ids','failed_row','remaining','failure','leftovers','index','until','active_affected','character_delta','disk_bytes_freed']) {
    if (data[key] !== undefined) lines.push(key + ': ' + data[key]);
  }
  lines.push(data.next);
  return lines.join('\n');
}

function execute([operation, ...args], nested = false) {
  let output;
  const context = {};
  try { output = run(operation, args, nested, context); }
  catch (error) {
    const status = isConflict(error) ? 'conflict' : Object.hasOwn(codes, error.message) ? error.message : 'refused';
    output = { ...context, status, next: status === 'conflict' ? conflictHint(error) : 'Check scope, arguments and file permissions.' };
  }
  return { operation, ...output };
}

function main(argv, nested = false) {
  const data = execute(argv, nested);
  console.log(argv.includes('--json') ? JSON.stringify(data) : display(data));
  return codes[data.status];
}

module.exports = { main, execute };
