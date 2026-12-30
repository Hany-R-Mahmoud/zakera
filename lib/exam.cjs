// A fixed exam for the search: questions with the lesson each one should find, and requests that should find
// nothing. Run it after any change to the model, the prompts, the indexed text or the cut-offs. A result
// below the pass marks means the change makes search worse. Prints counts only.
//
//   zakera exam [exam.json]     exit 0 passed, 1 failed, 2 could not judge (model down, too few questions)
//
// The exam file: { "lessons_dir": "lessons", "pass": { "<set>": share, "<set>-automatic": share,
// "no-lesson-max": share }, "items": [{ "set", "lesson": "<id>", "project", "q" }] }.
// With "lessons_dir" (a folder next to the file) the exam runs on those lessons and a throwaway index, so the
// bundled exam judges the model on your machine without touching your own lessons. Without it, it runs on yours.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Points this process at sample lessons with the user's settings and a temporary index. Call it before the
// first search. Returns the temporary folder; the caller removes it.
function sampleHome(lessons) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-exam-'));
  const config = require('./config.cjs');
  try { fs.copyFileSync(config.configFile(), path.join(scratch, 'config.json')); } catch {}
  process.env.ZAKERA_ENGINE_SOCKET = config.socketFile();
  process.env.ZAKERA_LESSONS = lessons;
  process.env.ZAKERA_HOME = scratch;
  return scratch;
}

const DEMO = ['العميل اتخصم منه مرتين لما عدنا المحاولة', 'الأيقونة ظاهرة في الناحية الغلط في النسخة العربي', 'someone is guessing passwords on the sign-in form'];

// zakera demo: three real searches in the sample lessons, so a new installation shows something at once.
function demo() {
  const scratch = sampleHome(path.join(__dirname, '../exam/lessons'));
  try {
    const { search } = require('./search.cjs');
    const rules = new Map(require('./lessons.cjs').readLessons({ status: 'approved' }).map((lesson) => [lesson.file, lesson.rule]));
    process.stdout.write('Three questions to 24 sample lessons, answered on this Mac. Your own lessons are not used.\n');
    let byMeaning = 0;
    for (const query of DEMO) {
      const hit = search(query, { project: 'shop', limit: 1, minScore: 0, timeoutMs: 20_000, refreshAll: true }).hits[0];
      if (hit?.meaning !== undefined) byMeaning += 1;
      process.stdout.write(`\n  asked   ${query}\n  lesson  ${rules.get(hit?.file) || 'none'}\n`);
    }
    process.stdout.write(byMeaning === DEMO.length ? '\nFound by meaning.\n' : '\nThe engine is not answering, so this was word search only. Run: zakera doctor\n');
    return byMeaning === DEMO.length ? 0 : 1;
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
}

function main(argv) {
  const file = path.resolve(argv[0] || path.join(__dirname, '../exam/exam.json'));
  const exam = JSON.parse(fs.readFileSync(file, 'utf8'));
  const scratch = exam.lessons_dir ? sampleHome(path.resolve(path.dirname(file), exam.lessons_dir)) : '';
  try {
    const config = require('./config.cjs');
    const lessonsLib = require('./lessons.cjs');
    const { search } = require('./search.cjs');
    const auto = Number(config.settings().semantic?.min_score_auto ?? 0);
    const lessons = lessonsLib.readLessons({ status: 'approved' });
    const files = new Map(lessons.map(lesson => [lesson.meta.id, lesson.file]));
    const required = Object.keys(exam.pass || {}).map(name => name === 'no-lesson-max' ? 'no-lesson' : name.replace(/-automatic$/, ''));
    const items = exam.items;
    const bundled = file === path.join(__dirname, '../exam/exam.json');
    if (!Array.isArray(items) || files.size !== lessons.length || files.has(undefined) || files.has('')
      || items.some(item => !item?.set || typeof item.q !== 'string' || !item.q.trim()
        || (item.set !== 'no-lesson' && !files.has(item.lesson)))
      || required.some(set => !items.some(item => item.set === set))
      || (bundled && ['questions','egyptian','no-lesson'].some(set => items.filter(item => item.set === set).length !== 24))) {
      process.stdout.write(JSON.stringify({ operation: 'exam', status: 'invalid_sample' }) + '\n');
      return 2;
    }
    const counts = {};
    const states = {};
    for (const item of exam.items) {
      const quiet = item.set === 'no-lesson';
      const row = counts[item.set] ||= { asked: 0, right: 0, right_automatic: 0 };
      const result = search(item.q, { project: item.project, limit: 100, minScore: 0, timeoutMs: 20_000, refreshAll: true });
      states[result.meaning || 'none'] = (states[result.meaning || 'none'] || 0) + 1;
      const top = result.hits.slice(0, 3);
      const shown = top.filter((hit) => hit.meaning === undefined || hit.meaning >= auto);
      const found = (hits) => (quiet ? hits.length === 0 : hits.some((hit) => hit.file === files.get(item.lesson)));
      row.asked += 1;
      if (result.meaning === 'ok' && found(quiet ? shown : top)) row.right += 1;
      if (result.meaning === 'ok' && found(shown)) row.right_automatic += 1;
    }
    // The automatic score simulates the threshold. Only a hook run measures delivery.
    const failed = Object.entries(exam.pass || {}).filter(([name, mark]) => {
      if (name === 'no-lesson-max') return counts['no-lesson'] && 1 - counts['no-lesson'].right / counts['no-lesson'].asked > mark;
      const set = name.replace(/-automatic$/, '');
      return counts[set] && counts[set][set === name ? 'right' : 'right_automatic'] / counts[set].asked < mark;
    }).map(([name]) => name);
    const enough = Object.values(counts).length > 0 && Object.values(counts).every((row) => row.asked >= 10);
    const byMeaning = (states.ok || 0) === Object.values(states).reduce((sum, n) => sum + n, 0);
    const status = !enough ? 'too_few_questions' : !byMeaning ? 'engine_not_answering' : failed.length ? 'failed' : 'passed';
    const measurement = { search_min_score: 0, automatic_simulation_min_score: auto,
      right: 'top 3 after scope and constraint filters; no-lesson uses the simulation',
      right_automatic: 'score simulation only', hook_stdout: 'not measured', host_receipt: 'not measured' };
    process.stdout.write(`${JSON.stringify({ operation: 'exam', status, failed, counts, answered_by: states, measurement })}\n`);
    return status === 'passed' ? 0 : status === 'failed' ? 1 : 2;
  } finally { if (scratch) fs.rmSync(scratch, { recursive: true, force: true }); }
}

module.exports = { main, demo };
