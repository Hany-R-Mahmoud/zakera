// The only writer of the lessons folder. Anyone, agent or person, may propose a lesson; it is validated,
// redacted and checked against the lessons that exist. Nothing is injected into a session until its owner
// approves it: "approve" asks a person at a terminal, so an agent cannot approve its own proposal in passing.
//
//   zakera lesson add "<rule>" [--project p | --global] [--kind mistake|fix|decision|preference]
//                     [--what "what happened"] [--cause "root cause"] [--error "exact error line"]
//   zakera lesson propose --stdin | --file <path>     JSON: {"lessons":[{"rule":"...","kind":"mistake","project":"shop",...}]}
//   zakera lesson list [--status proposed|approved|rejected|expired|all] [--project p] [--json]
//   zakera lesson review                              decide on the waiting lessons one by one
//   zakera lesson approve <id>
//   zakera lesson reject <id>
//   zakera lesson expire                              mark lessons past their expiry date
//   zakera lesson status                              counts
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config.cjs');
const lib = require('./lessons.cjs');
const { locked, replace, isConflict, conflictHint } = require('./lesson-write.cjs');
const { atTerminal, answer, confirmed } = require('./terminal.cjs');

const KINDS = new Set(['mistake', 'fix', 'decision', 'preference']);

function flag(argv, name, fallback) { const i = argv.indexOf(`--${name}`); return i >= 0 ? (argv[i + 1] ?? fallback) : fallback; }
function has(argv, name) { return argv.includes(`--${name}`); }
function out(value) { process.stdout.write(`${JSON.stringify(value)}\n`); }
function fail(code, message) { process.stderr.write(`zakera lesson: ${message}\n`); return code; }

// Change only lifecycle fields. Re-serializing arbitrary Markdown can lose comments,
// unknown metadata, spacing, or a byte-order mark. Values here are dates, ids or counts.
function update(lesson, changes) {
  const raw = fs.readFileSync(lesson.file, 'utf8');
  const end = raw.indexOf('\n---') + 1;
  let head = raw.slice(0, end);
  const newline = head.includes('\r\n') ? '\r\n' : '\n';
  for (const [key, value] of Object.entries(changes)) {
    head = head.replace(new RegExp(`^${key}:[^\\n]*\\n`, 'gm'), '');
    if (value !== undefined) head += `${key}: ${value}${newline}`;
  }
  require('./lesson-write.cjs').checkedBytes(lesson);
  require('./integrity.cjs').lifecycle(lesson, changes);
  replace(lesson, head + raw.slice(end));
}

// One proposal. Returns { proposed } | { renewed } | { rejected: reason }.
function proposeOne(item, today = lib.todayISO()) {
  return locked(() => proposeLocked(item, today));
}

function validateProposal(item) {
  const cfg = config.settings().lesson;
  if (!item || typeof item !== 'object') return { rejected: 'not_an_object' };
  if (['rule', 'what_happened', 'root_cause', 'source', 'evidence', 'error_signature', 'project'].some((key) => lib.redactAssignments(String(item[key] ?? '')) === null))
    return { rejected: 'remove_unsafe_secret_and_retry' };
  if (item.project && lib.redact(item.project, Infinity) !== String(item.project).trim().replace(/\s+/g, ' ')) return { rejected: 'invalid_project' };
  const rule = lib.redact(item.rule, cfg.rule_max_chars + 1);
  if (rule.length < 12) return { rejected: 'rule_too_short' };
  if (rule.length > cfg.rule_max_chars) return { rejected: 'rule_too_long' };
  const kind = item.kind || 'mistake';
  if (!KINDS.has(kind)) return { rejected: 'invalid_kind' };
  const project = item.scope === 'global' || item.project === 'global' ? 'global' : lib.safeProject(item.project);
  if (!project || ['unknown', 'scratch', 'home'].includes(project)) return { rejected: 'project_required' };
  const confidence = item.confidence === undefined ? 0.8 : Number(item.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return { rejected: 'invalid_confidence' };
  return { project, rule, kind, confidence };
}

function rejectedRecently(lesson, today) {
  return lesson.meta.status === 'rejected'
    && String(lesson.meta.rejected_at || lesson.meta.updated || today) >= lib.addDays(today, -180);
}

function planProposal(item, today, known, revertId, merge) {
  const validated = validateProposal(item);
  if (validated.rejected) return validated;
  const { project, rule, kind, confidence } = validated;
  const parents = merge ? merge.sources.map(source => findLesson(source.meta.id, known)) : [];
  if (merge && (parents.length < 2 || new Set(parents).size !== parents.length
    || parents.some((p,i) => !p || p.project !== project || p.revision !== merge.sources[i].revision
      || lib.effectiveStatus(p.meta,today) !== 'approved' || (p.meta.topic_key && p.meta.topic_key !== item.topic_key)))) {
    throw Error('conflict');
  }
  const parent = item.supersedes === undefined ? null : findLesson(item.supersedes, known);
  if (item.supersedes !== undefined && (!parent || !item.supersedes || parent.project !== project || lib.effectiveStatus(parent.meta, today) !== 'approved'))
    return { rejected: 'invalid_predecessor' };
  const topic = item.topic_key ?? parent?.meta.topic_key;
  if (topic !== undefined && (typeof topic !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}._/-]{0,99}$/u.test(topic)
    || lib.redact(topic, Infinity) !== topic || (parent?.meta.topic_key && parent.meta.topic_key !== topic))) return { rejected: 'invalid_topic' };
  const same = (lesson) => lesson.project === project && lib.isDuplicateRule(lesson.rule, rule);
  // Rejection suppression is independent of an approved lesson's lifetime.
  const rejectedBefore = known.find(lesson => rejectedRecently(lesson, today) && same(lesson));
  if (rejectedBefore) return { rejected: 'previously_rejected', id: rejectedBefore.meta.id };
  // Only an explicit revert can reuse wording from this parent's committed ancestry.
  const ancestors = new Set();
  if (revertId) {
    const pending = [parent];
    while (pending.length) {
      const current = pending.pop();
      for (const id of [current.meta.supersedes].flat().filter(Boolean)) {
        const prior = findLesson(id, known);
        if (!prior || ancestors.has(prior) || prior.project !== project || prior.meta.status !== 'superseded'
          || (prior.meta.project && prior.meta.project !== project) || (prior.meta.topic_key && prior.meta.topic_key !== topic)) continue;
        ancestors.add(prior);
        pending.push(prior);
      }
    }
    const selected = findLesson(revertId, known);
    if (!ancestors.has(selected) || !same(selected)) throw Error('conflict');
  }
  const matches = known.filter(lesson => lesson.meta.status !== 'rejected' && same(lesson)
    && !parents.includes(lesson) && !ancestors.has(lesson));
  if (merge && matches.length) return { rejected: 'duplicate_rule' };
  const duplicate = matches.find(l => ['approved','proposed'].includes(lib.effectiveStatus(l.meta, today))) || matches[0];
  if (duplicate) {
    const state = lib.effectiveStatus(duplicate.meta, today);
    if (state === 'superseded') {
      let current = duplicate;
      const seen = new Set();
      while (current?.meta.superseded_by && !seen.has(current)) {
        seen.add(current);
        current = findLesson(current.meta.superseded_by, known);
      }
      return { rejected: 'superseded', id: current?.project === project ? current.meta.id : undefined };
    }
    if (state === 'archived') return { rejected: 'restore_required', id: duplicate.meta.id };
    if (state === 'deleted') return { rejected: 'deleted' };
    if (parent && duplicate.meta.supersedes !== parent.meta.id) return { rejected: 'duplicate_rule' };
    if (state !== 'expired' || duplicate.meta.status === 'proposed') {
      if (!['approved','proposed'].includes(duplicate.meta.status)) return { rejected: 'inactive' };
      const meta = duplicate.meta;
      if (topic && meta.topic_key !== topic) return { rejected: 'topic_conflict' };
      if (parent && meta.base_revision !== parent.revision) throw Error('conflict');
      return { duplicate };
    }
  }

  const previous = parent || duplicate;
  if (previous && (!previous.meta.id || !findLesson(previous.meta.id, known)
    || (previous.meta.project && previous.meta.project !== project))) return { rejected: 'invalid_predecessor' };
  const predecessors = merge ? parents : previous ? [previous] : [];
  const version = 1 + Math.max(0,...predecessors.map(p => Number(p.meta.version || 1)));
  if (!Number.isSafeInteger(version) || (predecessors.length && version < 2)) return { rejected: 'invalid_version' };
  const key = topic ?? previous?.meta.topic_key;
  if (key && known.some(l => l.project === project && l.meta.topic_key === key && l !== previous && !parents.includes(l) && lib.effectiveStatus(l.meta,today) === 'approved'))
    return { rejected: 'topic_requires_supersedes' };
  return { project, rule, kind, confidence, version, key, previous, parents };
}

function proposeLocked(item, today, revertId, merge, allowRenewal = true) {
  const known = lib.readLessons({ status: 'all' });
  const plan = planProposal(item, today, known, revertId, merge);
  if (plan.rejected) return plan;
  if (plan.duplicate) {
    if (!allowRenewal) return { rejected: 'duplicate_rule' };
    const { meta, file } = plan.duplicate;
    const integrity = require('./integrity.cjs');
    // A duplicate must not change the exact proposal bytes needed to retry ledger-first approval.
    const ledger = meta.status === 'proposed' && !meta.integrity && integrity.load();
    const recovering = ledger && ledger.records[integrity.key(plan.duplicate.project, meta.id)]?.approval_revision === plan.duplicate.revision
      && integrity.recoveringApproval(plan.duplicate, ledger);
    if (!recovering) update(plan.duplicate, { seen_count: Number(meta.seen_count || 1) + 1 });
    return { renewed: { id: meta.id, status: meta.status, file: config.short(file) } };
  }
  const { project, rule, kind, confidence, version, key, previous, parents } = plan;
  const cfg = config.settings().lesson;
  let id = lib.lessonId(project, rule);
  const meta = { type: 'lesson', id, project, kind, status: 'proposed', confidence: Math.round(confidence * 100) / 100,
    version, ...(key && { topic_key: key }),
    ...(previous && { supersedes: previous.meta.id, base_revision: previous.revision }),
    ...(merge && { supersedes: parents.map(p => p.meta.id), base_revisions: parents.map(p => p.revision), merge_key: merge.key }),
    created: today, updated: today, seen_count: 1, ...(typeof item.source === 'string' ? { source: lib.redact(item.source, 60) } : {}) };
  const section = (title, value, limit) => `## ${title}\n${lib.redact(value, limit) || '-'}\n`;
  const body = [`# ${rule}`, '',
    section('What happened', item.what_happened, 600),
    section('Root cause', item.root_cause, 400),
    ...(typeof item.evidence === 'string' && item.evidence.trim() ? [section('Evidence', item.evidence, cfg.evidence_max_chars)] : []),
    // Optional: the exact error line the lesson is about; a failed tool call with this line brings the lesson back.
    ...(typeof item.error_signature === 'string' && item.error_signature.trim() ? [section('Error signature', item.error_signature, 200)] : []),
  ].join('\n');
  const dir = path.join(config.lessonsRoot(), project);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.lstatSync(dir).isDirectory()) throw Error('Invalid lesson directory');
  const ids = new Set(known.map((lesson) => lesson.meta.id));
  const integrity = require('./integrity.cjs'), ledger = integrity.load();
  const locationOwners = integrity.locationOwners(ledger);
  for (const key of Object.keys(ledger.records)) ids.add(JSON.parse(key)[1]);
  let file;
  for (let n = 0; !file; n++) {
    if (n) id = lib.lessonId(project, rule + '#' + n);
    if (ids.has(id)) continue;
    const candidate = path.join(dir, `${today}-${lib.slugify(rule)}-${id.slice(2, 6)}.md`);
    if (integrity.identityChanged({project,file:candidate,meta:{id}},locationOwners)) continue;
    try {
      replace({ file: candidate }, lib.serializeLesson({ ...meta, id }, body));
      file = candidate;
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const similar = relatedLesson(known, project, rule);
  return { proposed: { id, project, file: config.short(file), ...(similar && { similar_to: similar.meta.id }) } };
}

function relatedLesson(known, project, rule) {
  return known.find((other) => (other.project === project || other.project === 'global')
    && lib.effectiveStatus(other.meta) === 'approved'
    && (lib.normalizeRule(rule) === lib.normalizeRule(other.rule)
      || lib.overlap(rule, other.rule) >= Math.min(0.75, config.settings().lesson.dedupe_overlap)));
}

function proposeMany(lessons) {
  const max = config.settings().lesson.max_per_call;
  const result = { operation: 'lesson-propose', proposed: [], renewed: [], rejected: [] };
  if (lessons.length > max) result.rejected.push({ reason: 'too_many_lessons', limit: max });
  for (const [index, item] of lessons.slice(0, max).entries()) {
    let one;
    try { one = proposeOne(item); }
    catch (error) {
      result.status = isConflict(error) ? 'conflict' : 'refused';
      result.next = isConflict(error) ? conflictHint(error) : 'Check storage and permissions before retrying.';
      result.failed_row = index + 1;
      result.unattempted = lessons.length - index - 1;
      break;
    }
    if (one.proposed) result.proposed.push(one.proposed);
    else if (one.renewed) result.renewed.push(one.renewed);
    else result.rejected.push({ reason: one.rejected, ...(one.id ? { id: one.id } : {}) });
  }
  return result;
}

function add(argv) {
  const rule = argv.find((arg, i) => i > 0 && !arg.startsWith('--') && !['--project', '--kind', '--what', '--cause', '--error', '--topic', '--supersedes'].includes(argv[i - 1]));
  if (!rule) return fail(64, 'usage: add "<rule>" [--project p | --global] [--kind mistake|fix|decision|preference] [--what text] [--cause text] [--error text]');
  let project = has(argv, 'global') ? 'global' : flag(argv, 'project', '');
  if (!project) {
    const here = lib.resolveProject(process.cwd());
    if (['git', 'folder'].includes(here.source)) project = here.project;
  }
  // A temporary folder or the home folder is not a project: say so instead of filing the lesson somewhere odd.
  if (!project) return fail(64, 'this folder is not a project: pass --project <name> or --global');
  for (const name of ['topic', 'supersedes']) {
    if (has(argv, name) && (!flag(argv, name) || flag(argv, name).startsWith('--'))) return fail(64, `--${name} needs a value`);
  }
  const result = proposeMany([{ rule, project, topic_key: flag(argv, 'topic'), supersedes: flag(argv, 'supersedes'),
    kind: flag(argv, 'kind', 'mistake'), what_happened: flag(argv, 'what', ''), root_cause: flag(argv, 'cause', ''), error_signature: flag(argv, 'error', ''), source: 'manual' }]);
  out(result);
  if (result.proposed.length) process.stderr.write('Proposed. It reaches the agents after its owner approves it in a terminal: zakera lesson review\n');
  return result.failed_row ? 2 : result.rejected.length ? 1 : 0;
}

function propose(argv) {
  let raw;
  if (has(argv, 'file')) { try { raw = fs.readFileSync(flag(argv, 'file', ''), 'utf8'); } catch { return fail(2, 'cannot read the input file'); } }
  else if (has(argv, 'stdin')) raw = fs.readFileSync(0, 'utf8');
  else return fail(64, 'usage: propose --stdin | --file <path>');
  let payload;
  try { payload = JSON.parse(raw || '{}'); } catch { return fail(2, 'invalid JSON'); }
  const result = proposeMany(Array.isArray(payload?.lessons) ? payload.lessons : []);
  out(result);
  return result.failed_row ? 2 : 0;
}

function findLesson(id, known = lib.readLessons()) {
  const matches = known.filter((lesson) => lesson.meta.id === id);
  return matches.length === 1 ? matches[0] : null;
}

// Share eligibility, not a cached decision: approval re-reads these parents under the lock.
function approvalParents(lesson, known, today) {
  const meta = lesson.meta;
  const merging = Array.isArray(meta.supersedes);
  const ids = merging ? meta.supersedes : meta.supersedes ? [meta.supersedes] : [];
  const revisions = merging ? meta.base_revisions : [meta.base_revision];
  if (merging && (ids.length < 2 || new Set(ids).size !== ids.length || !Array.isArray(revisions)
    || revisions.length !== ids.length || meta.project !== lesson.project)) return null;
  const parents = ids.map(key => findLesson(key, known));
  const integrity = require('./integrity.cjs');
  const stored = lib.parseFrontmatter(require('./lesson-write.cjs').checkedBytes(lesson).toString('utf8')).meta;
  const recovering = stored.status === 'proposed' && integrity.recoveringApproval(lesson);
  const rereview = stored.status !== 'proposed' && ['changed','lifecycle_changed'].includes(meta.integrity) && integrity.trustedEdges(lesson);
  if (parents.some((p,i) => !p || p.project !== lesson.project
    || (recovering && (p.revision !== revisions[i] || (p.meta.integrity && p.meta.integrity!=='legacy_unverified')
      || (p.meta.project && p.meta.project!==p.project)))
    || (rereview || recovering ? p.meta.status!=='superseded' || p.meta.superseded_by!==meta.id : p.revision !== revisions[i] || (merging ? lib.effectiveStatus(p.meta,today) !== 'approved' || (p.meta.project && p.meta.project !== p.project)
      : !['approved','expired'].includes(p.meta.status)))
    || (p.meta.topic_key && p.meta.topic_key !== meta.topic_key))) return null;
  if (parents.length && Number(meta.version) !== 1 + Math.max(...parents.map(p => Number(p.meta.version || 1)))) return null;
  if (meta.topic_key && known.some(l => l.project === lesson.project && !parents.includes(l) && l.meta.topic_key === meta.topic_key && lib.effectiveStatus(l.meta,today) === 'approved')) return null;
  return parents;
}

function preview(lesson) {
  const known = lib.readLessons();
  const merging = Array.isArray(lesson.meta.supersedes);
  const similar = !merging && (lesson.meta.supersedes ? findLesson(lesson.meta.supersedes, known) : relatedLesson(known, lesson.project, lesson.rule));
  let parents = null;
  if (merging) {
    try { parents = approvalParents(lesson, known, lib.todayISO()); }
    catch (error) {
      // An ineligible proposal must still be readable so its owner can skip or reject it.
      if (!isConflict(error)) throw error;
    }
  }
  const sources = parents || [];
  const text = (item) => lib.redact(item.rule, Infinity);
  const details = lesson.body.split('\n').slice(1).map((line) => lib.redact(line, Infinity)).filter(Boolean).join('\n');
  const days = config.settings().lesson.expiry_days;
  lesson.reviewedDays = days;
  lesson.reviewedParents = merging ? parents : lesson.meta.supersedes && similar ? [similar] : [];
  return `[${lesson.project}/${lesson.meta.kind}] expires: ${lesson.meta.expires || '-'}; on approval: ${days ? days + ' days' : 'permanent'}\n`
    + (lesson.meta.integrity==='identity_changed' ? 'Cannot approve: identity changed at an enrolled filename. ' + require('./integrity.cjs').identityRecovery + '\n' : '')
    + (lib.expired(lesson.meta) ? 'Proposal expired. Review the text and expiry before deciding.\n' : '')
    + 'Rejection suppresses matching proposals for 180 days.\n'
    + (lesson.meta.supersedes ? `Replaces ${lesson.meta.supersedes} (version ${lesson.meta.version})\n` : '')
    + (merging && !parents ? 'Cannot approve: a merge source or proposal is missing, ambiguous, changed or inactive.\n' : '')
    + (!merging && lesson.meta.supersedes && (!similar || similar.revision !== lesson.meta.base_revision) ? 'Cannot approve: the original is missing or changed. Review the latest version.\n' : '')
    + sources.map(p => `  ${p.meta.id} v${p.meta.version || 1}: ${text(p)}\n`).join('')
    + (merging ? `Active rules affected: ${sources.length}. Rule character change: ${lesson.rule.length - sources.reduce((n,p) => n + p.rule.length,0)}. Disk bytes freed: 0.\n` : '')
    + `  ${text(lesson)}\n${details}\n`
    + (similar ? `  Compare with ${similar.meta.id} [${similar.project}]: ${text(similar)}\n` : '');
}

// Writes the decision into the lesson file. Returns the lesson, or null when the id is unknown.
function setStatus(id, status, today = lib.todayISO(), shown) {
  return locked(() => decide(id, status, today, shown));
}

function decide(id, status, today, shown) {
  const known = lib.readLessons();
  const lesson = findLesson(id, known);
  if (!lesson || lesson.meta.status !== 'proposed' || !['approved', 'rejected'].includes(status)) return null;
  if (shown && (lesson.file !== shown.file || lesson.revision !== shown.revision)) return null;
  require('./integrity.cjs').checkIdentity(lesson);
  const meta = lesson.meta;
  const changes = { status, updated: today, [status === 'approved' ? 'approved_at' : 'rejected_at']: today };
  if (status === 'approved') {
    const parents = approvalParents(lesson, known, today);
    if (!parents) return null;
    if (shown) {
      const reviewed = shown.reviewedParents;
      if (reviewed?.length !== parents.length || parents.some((parent, index) =>
        parent.file !== reviewed[index].file || parent.revision !== reviewed[index].revision)) return null;
    }
    const days = config.settings().lesson.expiry_days;
    if (shown && shown.reviewedDays !== days) return null;
    changes.expires = days ? lib.addDays(today, days) : undefined;
    if (changes.expires && !/^\d{4}-\d{2}-\d{2}$/.test(changes.expires)) throw Error('Expiry date out of range');
  }
  if (status === 'approved') require('./integrity.cjs').approval(lesson,changes);
  update(lesson, changes);
  return { ...lesson, meta: { ...meta, ...changes } };
}

function approve(argv) {
  const lesson = argv[1] ? findLesson(argv[1]) : null;
  if (!argv[1]) return fail(64, 'usage: approve <id>');
  if (!lesson) return fail(1, `unknown lesson ${argv[1]}`);
  if (!atTerminal()) return fail(77, 'approval needs a person: run this command yourself in a terminal');
  if (lesson.meta.status !== 'proposed') return fail(1, 'only proposed lessons can be approved');
  if (!confirmed(`${preview(lesson)}Type yes to approve: `)) return fail(1, 'not approved');
  if (!setStatus(argv[1], 'approved', lib.todayISO(), lesson)) return fail(1, 'lesson changed, review it again');
  out({ operation: 'lesson-approve', id: argv[1], status: 'approved', file: config.short(lesson.file) });
  return 0;
}

// Walks through the lessons that wait for a decision, one question each.
function review() {
  const waiting = lib.readLessons().filter((lesson) => lesson.meta.status === 'proposed' && require('./clean.cjs').proposalDue(lesson));
  if (!waiting.length) { process.stdout.write('No lesson waits for your approval.\n'); return 0; }
  if (!atTerminal()) return fail(77, 'approval needs a person: run this command yourself in a terminal');
  const counts = { approved: 0, rejected: 0, left: 0 };
  for (const [i, lesson] of waiting.entries()) {
    const reply = answer(`\n${i + 1} of ${waiting.length}  ${preview(lesson)}Type yes to approve, no to reject, or press Enter to leave it for later: `);
    const status = reply === 'yes' ? 'approved' : reply === 'no' ? 'rejected' : null;
    if (status && !setStatus(lesson.meta.id, status, lib.todayISO(), lesson)) return fail(1, 'lesson changed, review it again');
    counts[status || 'left'] += 1;
  }
  process.stdout.write(`\nApproved ${counts.approved}, rejected ${counts.rejected}, left for later ${counts.left}.\n`);
  return 0;
}

function reject(argv) {
  if (!argv[1]) return fail(64, 'usage: reject <id>');
  const lesson = setStatus(argv[1], 'rejected');
  if (!lesson) return fail(1, 'only a proposed lesson can be rejected');
  out({ operation: 'lesson-reject', id: argv[1], status: 'rejected', file: config.short(lesson.file) });
  return 0;
}

function expire() {
  const today = lib.todayISO();
  const expired = [];
  for (const lesson of lib.readLessons({ status: 'all' })) {
    // Keep the stored proposal state so an overdue proposal remains reviewable.
    if (lesson.meta.status !== 'approved' || !lib.expired(lesson.meta, today)) continue;
    update(lesson, { status: 'expired', updated: today });
    expired.push(lesson.meta.id);
  }
  out({ operation: 'lesson-expire', expired });
  return 0;
}

function list(argv) {
  const status = flag(argv, 'status', 'proposed');
  const requested = flag(argv, 'project', '');
  const project = lib.safeProject(requested);
  if (requested && !project) return fail(64, 'invalid project name');
  const rows = lib.readLessons({ status, project: project || undefined, includeGlobal: Boolean(project) })
    .filter(({meta}) => meta.status !== 'deleted' || status === 'deleted')
    .sort((a, b) => String(b.meta.created || '').localeCompare(String(a.meta.created || '')))
    .map(({meta, project, rule, file}) => ({ id: meta.id, project, kind: meta.kind, status: lib.effectiveStatus(meta), created: meta.created, expires: meta.expires,
      version: Number(meta.version || 1), topic_key: meta.topic_key, supersedes: meta.supersedes, superseded_by: meta.superseded_by, rule, file: config.short(file) }));
  if (has(argv, 'json')) { out({ operation: 'lesson-list', lessons: rows }); return 0; }
  if (!rows.length) { process.stdout.write(`No lessons with status "${status}".\n`); return 0; }
  for (const row of rows) process.stdout.write(`${row.id}  [${row.project}/${row.kind}] ${row.status} (${row.created})\n  ${row.rule}\n`);
  return 0;
}

function status() {
  const counts = { proposed: 0, approved: 0, rejected: 0, expired: 0 };
  const projects = new Set();
  for (const lesson of lib.readLessons({ status: 'all' })) { counts[lib.effectiveStatus(lesson.meta)] = (counts[lib.effectiveStatus(lesson.meta)] || 0) + 1; projects.add(lesson.project); }
  return { counts, projects: projects.size, folder: config.short(config.lessonsRoot()) };
}

function main(argv) {
  try {
    switch (argv[0]) {
      case 'show': case 'history': case 'edit': case 'pin': case 'unpin':
      case 'archive': case 'restore': case 'revert': case 'purge':
        return require('./manage.cjs').main(argv, true);
      case 'add': return add(argv);
      case 'propose': return propose(argv);
      case 'list': return list(argv);
      case 'approve': return approve(argv);
      case 'reject': return reject(argv);
      case 'review': return review();
      case 'expire': return locked(expire);
      case 'migrate': return require('./lesson-migration.cjs').main(argv);
      case 'status': out({ operation: 'lesson-status', ...status() }); return 0;
      default: return fail(64, 'usage: zakera lesson add|propose|list|review|approve|reject|expire|migrate|status');
    }
  } catch (error) { return fail(2, String(error?.message || error).slice(0, 300)); }
}

module.exports = { main, proposeOne, proposeMany, proposeLocked, validateProposal, planProposal, preview, update, setStatus, status };
