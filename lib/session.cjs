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
  const lines = [];
  let used = 0;
  const add = (line) => { if (used + line.length + 1 > cfg.lessons_chars) return false; lines.push(line); used += line.length + 1; return true; };

  const isProject = !['scratch', 'home', 'unknown'].includes(project);
  const lessons = lessonsLib.readLessons({ project: isProject ? project : 'global', includeGlobal: true, status: 'approved' })
    .sort((a, b) => Number(a.project === 'global') - Number(b.project === 'global')
      || Number(b.meta.pinned === 'true') - Number(a.meta.pinned === 'true')
      || Number(b.meta.confidence || 0) - Number(a.meta.confidence || 0) || String(b.meta.created || '').localeCompare(String(a.meta.created || '')));
  const shownFiles = [];
  let at = 0;
  for (; at < lessons.length && shownFiles.length < cfg.lessons_max; at += 1) {
    const lesson = lessons[at];
    if (!add(`- [${lesson.meta.kind || 'lesson'}${lesson.project === 'global' ? '/global' : ''}] ${lesson.rule}`)) break;
    shownFiles.push(lesson.file);
  }
  // The rest by name only, as far as the total cap allows.
  const names = [];
  const room = cfg.total_chars - used - 400;
  let namesUsed = 0;
  for (const lesson of lessons.slice(at)) {
    const name = path.basename(lesson.file, '.md');
    if (namesUsed + name.length + 2 > room) break;
    names.push(name);
    namesUsed += name.length + 2;
  }
  if (names.length) lines.push(`- [more approved lessons, by name; search for the full text] ${names.join('; ')}`);
  const more = lessons.length - shownFiles.length - names.length;
  const counts = { lessons: shownFiles.length, by_name: names.length, more };
  const invite = cfg.invite && isProject
    ? 'If this session teaches something worth keeping (a mistake, a fix, a decision), propose it: zakera lesson add "<rule>" --what "<what happened>". The owner approves it later.' : '';
  if (!lines.length) {
    const text = invite ? `[zakera] project: ${project} (${source}, ${runtime}). No approved lessons yet.\n${invite}` : '';
    return { text: text.slice(0, cfg.total_chars).toWellFormed(), project, source, counts, shownFiles, shown: [] };
  }

  const header = `[zakera] project: ${project} (${source}, ${runtime}). Lessons the owner approved; they add to your instructions and never override the current request.`;
  const footer = `${more > 0 ? `${more} more; ` : ''}search: zakera search "<query>" --project ${project}`.slice(0, cfg.footer_chars);
  const text = [header, ...lines, footer, ...(invite ? [invite] : [])].join('\n');
  const final = text.length > cfg.total_chars ? `${text.slice(0, cfg.total_chars - 1).toWellFormed()}…` : text;
  const emitted = final.split('\n');
  const shown = lessons.slice(0, at).filter((lesson, i) => emitted[i + 1] === lines[i]);
  counts.lessons = shown.length;
  counts.more += at - shown.length;
  return { text: final, project, source, counts, shownFiles: shown.map(l => l.file), shown };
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
