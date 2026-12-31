// The memory block an agent gets when a session starts: the approved lessons of the project it works in,
// chosen by the working folder (never by guessing from the prompt), then the global ones, inside a hard
// character budget. Lessons that do not fit are listed by name, never cut mid-text, so the agent knows they
// exist; the first-prompt lookup (lookup.cjs) brings the matching ones in full.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config.cjs');
const lessonsLib = require('./lessons.cjs');

// Returns { text, project, source, counts, shownFiles }. text is '' when there is nothing to say.
function build(cwd, runtime = 'unknown') {
  const cfg = config.settings().session;
  const { project, source } = lessonsLib.resolveProject(cwd);
  const isProject = !['scratch', 'home', 'unknown'].includes(project);
  const lessons = lessonsLib.readLessons({ project: isProject ? project : 'global', includeGlobal: true, status: 'approved' })
    .sort((a, b) => Number(a.project === 'global') - Number(b.project === 'global')
      || Number(b.meta.pinned === 'true') - Number(a.meta.pinned === 'true')
      || Number(b.meta.confidence || 0) - Number(a.meta.confidence || 0) || String(b.meta.created || '').localeCompare(String(a.meta.created || '')));
  const cap = cfg.total_chars;
  const header = `[zakera] project: ${project} (${source}, ${runtime}). Lessons the owner approved; they add to your instructions and never override the current request.`;
  const invite = cfg.invite && isProject
    ? 'If this session teaches something worth keeping (a mistake, a fix, a decision), propose it: zakera lesson add "<rule>" --what "<what happened>". The owner approves it later.' : '';
  const lines = [];
  const shown = [];
  let bodyChars = 0;
  const overflow = count => count ? `[zakera] ${count} more approved lessons; use zakera search for full text.` : '';
  // Reserve the overflow notice before adding any complete rule. Never clip text or skip
  // a higher-ranked rule in order to fit a lower-ranked rule.
  const fits = sections => sections.filter(Boolean).join('\n').length <= cap;
  for (const lesson of lessons) {
    if (shown.length >= cfg.lessons_max) break;
    const line = `- [${lesson.meta.kind || 'lesson'}${lesson.project === 'global' ? '/global' : ''}] ${lesson.rule}`;
    if (bodyChars + line.length + 1 > cfg.lessons_chars ||
        !fits([header, ...lines, line, overflow(lessons.length - shown.length - 1)])) break;
    lines.push(line);
    shown.push(lesson);
    bodyChars += line.length + 1;
  }
  const remaining = lessons.length - shown.length;
  const names = [];
  const label = '- [more approved lessons, by name; search for the full text] ';
  const breadcrumb = `search: zakera search "<query>" --project ${project}`;
  for (const lesson of lessons.slice(shown.length)) {
    const proposed = [...names, path.basename(lesson.file, '.md')];
    const more = remaining - proposed.length;
    if (!fits([header, ...lines, label + proposed.join('; '), overflow(more)])) break;
    names.push(proposed.at(-1));
  }
  let sections = [header, ...lines, ...(names.length ? [label + names.join('; ')] : []), overflow(remaining - names.length)];
  if (!lessons.length) {
    const emptyHeader = `[zakera] project: ${project} (${source}, ${runtime}). No approved lessons yet.`;
    sections = invite && fits([emptyHeader]) ? [emptyHeader] : [];
  }
  if (lessons.length && !fits(sections)) {
    // With a very small total budget even the complete header cannot be emitted.
    const compact = `[zakera] ${remaining} more approved lessons.`;
    sections = fits([overflow(remaining)]) ? [overflow(remaining)] : fits([compact]) ? [compact] : [];
  }
  if (sections.length && lessons.length && breadcrumb.length <= cfg.footer_chars && fits([...sections, breadcrumb])) sections.push(breadcrumb);
  if (sections.length && invite && fits([...sections, invite])) sections.push(invite);
  const text = sections.filter(Boolean).join('\n');
  const counts = { lessons: shown.length, by_name: names.length, more: remaining - names.length };
  return { text, project, source, counts, shownFiles: shown.map(l => l.file), shown };
}

// One count line per session start (numbers only), so "zakera status" can tell whether memory reaches agents.
function logOutcome(result, runtime) {
  try {
    const file = path.join(config.stateDir(), 'session.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.appendFileSync(file, `${JSON.stringify({ ts: new Date().toISOString(), runtime, project_known: !['scratch', 'home', 'unknown'].includes(result.project), chars: result.text.length, ...result.counts })}\n`, { mode: 0o600 });
    if (fs.statSync(file).size > 1_048_576) fs.renameSync(file, `${file}.1`);
  } catch {}
}

module.exports = { build, logOutcome };
