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
const { atTerminal, answer, confirmed } = require('./terminal.cjs');

const KINDS = new Set(['mistake', 'fix', 'decision', 'preference']);

function flag(argv, name, fallback) { const i = argv.indexOf(`--${name}`); return i >= 0 ? (argv[i + 1] ?? fallback) : fallback; }
function has(argv, name) { return argv.includes(`--${name}`); }
function out(value) { process.stdout.write(`${JSON.stringify(value)}\n`); }
function fail(code, message) { process.stderr.write(`zakera lesson: ${message}\n`); return code; }

// One proposal. Returns { proposed } | { renewed } | { rejected: reason }.
function proposeOne(item, today = lib.todayISO()) {
  const cfg = config.settings().lesson;
  if (!item || typeof item !== 'object') return { rejected: 'not_an_object' };
  const rule = lib.redact(item.rule, cfg.rule_max_chars + 1);
  if (rule.length < 12) return { rejected: 'rule_too_short' };
  if (rule.length > cfg.rule_max_chars) return { rejected: 'rule_too_long' };
  const kind = item.kind || 'mistake';
  if (!KINDS.has(kind)) return { rejected: 'invalid_kind' };
  const project = item.scope === 'global' || item.project === 'global' ? 'global' : lib.safeProject(item.project);
  if (!project || ['unknown', 'scratch', 'home'].includes(project)) return { rejected: 'project_required' };
  const confidence = item.confidence === undefined ? 0.8 : Number(item.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) return { rejected: 'invalid_confidence' };

  const known = lib.readLessons({ project, includeGlobal: true, status: 'all' });
  const same = (lesson) => lib.isDuplicateRule(lesson.rule, rule, cfg.dedupe_overlap);
  // A rejection is sticky: the same lesson is not proposed again while the rejection is inside the expiry window.
  const rejectedBefore = known.find((lesson) => lesson.meta.status === 'rejected' && same(lesson)
    && String(lesson.meta.rejected_at || lesson.meta.updated || today) >= lib.addDays(today, -cfg.expiry_days));
  if (rejectedBefore) return { rejected: 'previously_rejected', id: rejectedBefore.meta.id };
  const duplicate = known.find((lesson) => lesson.meta.status !== 'rejected' && same(lesson));
  if (duplicate) {
    // Seen again: the lesson that exists lives longer; no second file.
    const meta = { ...duplicate.meta, updated: today, expires: lib.addDays(today, cfg.expiry_days), seen_count: Number(duplicate.meta.seen_count || 1) + 1 };
    if (meta.status === 'expired') meta.status = 'proposed';
    fs.writeFileSync(duplicate.file, lib.serializeLesson(meta, duplicate.body));
    return { renewed: { id: meta.id, status: meta.status, file: config.short(duplicate.file) } };
  }

  const id = lib.lessonId(project, rule);
  const meta = { type: 'lesson', id, project, kind, status: 'proposed', confidence: Math.round(confidence * 100) / 100,
    created: today, updated: today, expires: lib.addDays(today, cfg.expiry_days), seen_count: 1, ...(typeof item.source === 'string' ? { source: lib.redact(item.source, 60) } : {}) };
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
  // One file per id: a rejection that aged out is reopened in place instead of leaving two files with one id.
  const aged = known.find((lesson) => lesson.meta.id === id);
  const file = aged ? aged.file : path.join(dir, `${today}-${lib.slugify(rule)}-${id.slice(2, 6)}.md`);
  fs.writeFileSync(file, lib.serializeLesson(meta, body));
  return { proposed: { id, project, file: config.short(file) } };
}

function proposeMany(lessons) {
  const max = config.settings().lesson.max_per_call;
  const result = { operation: 'lesson-propose', proposed: [], renewed: [], rejected: [] };
  if (lessons.length > max) result.rejected.push({ reason: 'too_many_lessons', limit: max });
  for (const item of lessons.slice(0, max)) {
    const one = proposeOne(item);
    if (one.proposed) result.proposed.push(one.proposed);
    else if (one.renewed) result.renewed.push(one.renewed);
    else result.rejected.push({ reason: one.rejected, ...(one.id ? { id: one.id } : {}), rule: lib.redact(item?.rule, 80) });
  }
  return result;
}

function add(argv) {
  const rule = argv.find((arg, i) => i > 0 && !arg.startsWith('--') && !['--project', '--kind', '--what', '--cause', '--error'].includes(argv[i - 1]));
  if (!rule) return fail(64, 'usage: add "<rule>" [--project p | --global] [--kind mistake|fix|decision|preference] [--what text] [--cause text] [--error text]');
  let project = has(argv, 'global') ? 'global' : flag(argv, 'project', '');
  if (!project) {
    const here = lib.resolveProject(process.cwd());
    if (['git', 'folder'].includes(here.source)) project = here.project;
  }
  // A temporary folder or the home folder is not a project: say so instead of filing the lesson somewhere odd.
  if (!project) return fail(64, 'this folder is not a project: pass --project <name> or --global');
  const result = proposeMany([{ rule, project, kind: flag(argv, 'kind', 'mistake'), what_happened: flag(argv, 'what', ''), root_cause: flag(argv, 'cause', ''), error_signature: flag(argv, 'error', ''), source: 'manual' }]);
  out(result);
  if (result.proposed.length) process.stderr.write('Proposed. It reaches the agents after its owner approves it in a terminal: zakera lesson review\n');
  return result.rejected.length ? 1 : 0;
}

function propose(argv) {
  let raw;
  if (has(argv, 'file')) { try { raw = fs.readFileSync(flag(argv, 'file', ''), 'utf8'); } catch { return fail(2, 'cannot read the input file'); } }
  else if (has(argv, 'stdin')) raw = fs.readFileSync(0, 'utf8');
  else return fail(64, 'usage: propose --stdin | --file <path>');
  let payload;
  try { payload = JSON.parse(raw || '{}'); } catch { return fail(2, 'invalid JSON'); }
  out(proposeMany(Array.isArray(payload.lessons) ? payload.lessons : []));
  return 0;
}

function findLesson(id) { return lib.readLessons({ status: 'all' }).find((lesson) => lesson.meta.id === id) || null; }

// Writes the decision into the lesson file. Returns the lesson, or null when the id is unknown.
function setStatus(id, status, today = lib.todayISO()) {
  const lesson = findLesson(id);
  if (!lesson) return null;
  const meta = { ...lesson.meta, status, updated: today, [status === 'approved' ? 'approved_at' : 'rejected_at']: today };
  fs.writeFileSync(lesson.file, lib.serializeLesson(meta, lesson.body));
  return { ...lesson, meta };
}

function approve(argv) {
  const lesson = argv[1] ? findLesson(argv[1]) : null;
  if (!argv[1]) return fail(64, 'usage: approve <id>');
  if (!lesson) return fail(1, `unknown lesson ${argv[1]}`);
  if (!atTerminal()) return fail(77, 'approval needs a person: run this command yourself in a terminal');
  if (!confirmed(`Approve this lesson for project "${lesson.project}"?\n  ${lesson.rule}\nType yes to approve: `)) return fail(1, 'not approved');
  setStatus(argv[1], 'approved');
  out({ operation: 'lesson-approve', id: argv[1], status: 'approved', file: config.short(lesson.file) });
  return 0;
}

// Walks through the lessons that wait for a decision, one question each.
function review() {
  const waiting = lib.readLessons({ status: 'proposed' });
  if (!waiting.length) { process.stdout.write('No lesson waits for your approval.\n'); return 0; }
  if (!atTerminal()) return fail(77, 'approval needs a person: run this command yourself in a terminal');
  const counts = { approved: 0, rejected: 0, left: 0 };
  for (const [i, lesson] of waiting.entries()) {
    const what = /^## What happened\n([^\n]+)/m.exec(lesson.body)?.[1];
    const reply = answer(`\n${i + 1} of ${waiting.length}  [${lesson.project}/${lesson.meta.kind}]\n  ${lesson.rule}\n${what && what !== '-' ? `  Why: ${what}\n` : ''}Type yes to approve, no to reject, or press Enter to leave it for later: `);
    const status = { yes: 'approved', no: 'rejected' }[reply];
    if (status) setStatus(lesson.meta.id, status);
    counts[status || 'left'] += 1;
  }
  process.stdout.write(`\nApproved ${counts.approved}, rejected ${counts.rejected}, left for later ${counts.left}.\n`);
  return 0;
}

function reject(argv) {
  if (!argv[1]) return fail(64, 'usage: reject <id>');
  const lesson = setStatus(argv[1], 'rejected');
  if (!lesson) return fail(1, `unknown lesson ${argv[1]}`);
  out({ operation: 'lesson-reject', id: argv[1], status: 'rejected', file: config.short(lesson.file) });
  return 0;
}

function expire() {
  const today = lib.todayISO();
  const expired = [];
  for (const lesson of lib.readLessons({ status: 'all' })) {
    if (!['proposed', 'approved'].includes(lesson.meta.status) || !lib.expired(lesson.meta, today)) continue;
    fs.writeFileSync(lesson.file, lib.serializeLesson({ ...lesson.meta, status: 'expired', updated: today }, lesson.body));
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
    .sort((a, b) => String(b.meta.created || '').localeCompare(String(a.meta.created || '')))
    .map((lesson) => ({ id: lesson.meta.id, project: lesson.project, kind: lesson.meta.kind, status: lesson.meta.status, created: lesson.meta.created, expires: lesson.meta.expires, rule: lesson.rule, file: config.short(lesson.file) }));
  if (has(argv, 'json')) { out({ operation: 'lesson-list', lessons: rows }); return 0; }
  if (!rows.length) { process.stdout.write(`No lessons with status "${status}".\n`); return 0; }
  for (const row of rows) process.stdout.write(`${row.id}  [${row.project}/${row.kind}] ${row.status} (${row.created})\n  ${row.rule}\n`);
  return 0;
}

function status() {
  const counts = { proposed: 0, approved: 0, rejected: 0, expired: 0 };
  const projects = new Set();
  for (const lesson of lib.readLessons({ status: 'all' })) { counts[lesson.meta.status] = (counts[lesson.meta.status] || 0) + 1; projects.add(lesson.project); }
  return { counts, projects: projects.size, folder: config.short(config.lessonsRoot()) };
}

function main(argv) {
  try {
    switch (argv[0]) {
      case 'add': return add(argv);
      case 'propose': return propose(argv);
      case 'list': return list(argv);
      case 'approve': return approve(argv);
      case 'reject': return reject(argv);
      case 'review': return review();
      case 'expire': return expire();
      case 'status': out({ operation: 'lesson-status', ...status() }); return 0;
      default: return fail(64, 'usage: zakera lesson add|propose|list|review|approve|reject|expire|status');
    }
  } catch (error) { return fail(2, String(error?.message || error).slice(0, 300)); }
}

module.exports = { main, proposeOne, proposeMany, setStatus, status };
