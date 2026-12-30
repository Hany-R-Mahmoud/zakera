// Search the lessons. Approved lessons are matched by meaning, across Arabic and English (semantic.cjs); when
// the model is off or down they fall back to word matching. A lesson that still waits for approval is found
// by words only and is labelled, so whoever checks "does this lesson exist already?" sees it. Rejected and
// expired lessons are never a result. A lesson of another project is never a result.
//
// Every call appends one count line (numbers only, no text) to state/search.jsonl.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config.cjs');
const lessonsLib = require('./lessons.cjs');
const words = require('./words.cjs');
const semantic = require('./semantic.cjs');

// An exact error-line match beats everything else.
const SIGNATURE_MIN_CHARS = 12;
const SIGNATURE_BOOST = 100;
// A request with no searchable word still goes to the model when it has this many characters ("رجّع دي").
const MEANING_MIN_CHARS = 4;
const MEANING_BAND = 0.10;
const CALLERS = new Set(['manual', 'first-prompt', 'tool-failure']);

function normalizeError(text) { return String(text || '').replace(/\s+/g, ' ').trim().toLowerCase(); }

function freshLessons() {
  return lessonsLib.readLessons({ status: 'all' })
    .filter((lesson) => ['approved', 'proposed'].includes(lessonsLib.effectiveStatus(lesson.meta)))
    .map((lesson) => ({
      file: lesson.file, id: lesson.meta.id, project: lesson.project, status: lesson.meta.status, rule: lesson.rule, body: lesson.body,
      version: Number(lesson.meta.version || 1), pinned: lesson.meta.pinned === 'true',
      signature: (lesson.body.match(/^## Error signature\n(.+)$/m) || [])[1] || '',
    }));
}

// The query must hold the whole recorded error line. The stored line is redacted, so [REDACTED] in it stands
// for any one word: the literal parts around each marker must appear in order. A plain scan, no regex, so a
// line with several markers cannot make it backtrack.
function signatureMatches(signature, query) {
  const sig = normalizeError(signature);
  if (sig.length < SIGNATURE_MIN_CHARS) return false;
  const parts = sig.split('[redacted]');
  if (parts.join('').trim().length < SIGNATURE_MIN_CHARS) return false;
  const inOrder = (q) => {
    let at = 0;
    for (const [i, part] of parts.entries()) {
      // Every part after the first follows a marker, which hid at least one character.
      const from = i === 0 ? 0 : at + 1;
      const found = part ? q.indexOf(part, from) : from;
      if (found < 0 || found > q.length) return false;
      at = found + part.length;
    }
    return true;
  };
  return [normalizeError(query), normalizeError(lessonsLib.redact(query, 4000))].some((q) => q.includes(sig) || inOrder(q));
}

function around(text, term) {
  const idx = term ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
  const start = idx >= 0 ? Math.max(0, idx - 200) : 0;
  return text.slice(start, start + 520).replace(/\s+/g, ' ').trim();
}

// What a lesson says, once: its rule and the first line of what happened.
function excerpt(doc) { return semantic.lessonText(doc.rule, doc.body).replace(/\s+/g, ' ').trim().slice(0, 520); }

// Direct negation right before a constraint value in a request excludes that value unless affirmed elsewhere.
const NEGATION_PREFIX = /(?:^|[\s،؛,.!?:()\[\]{}"'«»\-—])(?:مش|ليس|ليست|غير|بلاش|بدلا?\s+من|بدل|not|instead\s+of)\s+(?:(?:من|على|في|علي|الى|ل|the|on|from|in|at|to|a|an)\s+)*$/iu;
const NUMBER_PATTERN = /\b\d+(?:\.\d+)?\b/g;
const ENV_PATTERN = /\b(?:production|staging(?!\s+branch\b)|test environment)\b|(?<![\p{L}\p{N}_])(?:بيئة\s+(?:ال)?(?:انتاج|اختبار)|الانتاج)(?![\p{L}\p{N}_])/giu;
const BRANCH_PATTERN = /\b(?:main|master)\s+branch\b|\b(?:staging|test(?:ing)?|experimental)\s+branch\b|(?<![\p{L}\p{N}_])(?:وال|بال|لل|ال)?(?:فرع|برانش)\s+(?:ال)?(?:رئيسي|تجربة|تجريبي|اختبار)(?![\p{L}\p{N}_])/giu;
const UNIT_PATTERN = /\b(?:seconds?|minutes?|hours?)\b|ثانية|ثواني|دقيقة|دقائق|ساعة|ساعات/gu;

function splitConstraints(folded, pattern, normalize, isQuery) {
  const active = new Set();
  const excluded = new Set();
  for (const match of folded.matchAll(pattern)) {
    const value = normalize(match[0]);
    if (isQuery && NEGATION_PREFIX.test(folded.slice(0, match.index))) excluded.add(value);
    else active.add(value);
  }
  // If one request both negates and affirms the same value, treat it as ambiguous and keep it eligible.
  for (const value of excluded) if (active.has(value)) excluded.delete(value);
  return { active: [...active], excluded: [...excluded] };
}

// Compare explicit constraints only when both sides name them. Keep generic lessons eligible.
function constraints(text, isQuery = false) {
  const folded = words.fold(text.toLowerCase());
  const numbers = splitConstraints(folded, NUMBER_PATTERN, v => v, isQuery);
  const environments = splitConstraints(folded, ENV_PATTERN, v => /production|انتاج/.test(v) ? 'production' : 'staging', isQuery);
  const branches = splitConstraints(folded, BRANCH_PATTERN, v => /main|master|رئيسي/.test(v) ? 'main' : 'staging', isQuery);
  const units = numbers.active.length ? splitConstraints(folded, UNIT_PATTERN, v => /^(second|ث)/.test(v) ? 's' : /^(minute|د)/.test(v) ? 'm' : 'h', false) : { active: [], excluded: [] };
  return [numbers, environments, units, branches];
}

function contradicts(request, rule) {
  const other = constraints(rule, false);
  return request.some(({ active, excluded }, i) => {
    const target = other[i].active;
    if (!target.length) return false;
    if (active.length && !active.some(v => target.includes(v))) return true;
    return excluded.length > 0 && target.every(v => excluded.includes(v));
  });
}

// options: { project, limit, minScore, signatureOnly, timeoutMs, refreshAll }
function search(query, options = {}) {
  const cfg = config.settings();
  const terms = words.termsFor(query);
  // The request without the app's wrappers: the model is asked about the same text the word search reads.
  const asked = words.requestText(query).replace(/\s+/g, ' ').trim();
  const byMeaning = !options.signatureOnly && (terms.length > 0 || asked.replace(/\s/g, '').length >= MEANING_MIN_CHARS);
  // An error line with no searchable words can still match a recorded error signature.
  if (!terms.length && !byMeaning && normalizeError(query).length < SIGNATURE_MIN_CHARS) return { terms, hits: [], cap: cfg.search.result_chars };
  const project = options.project ? String(options.project).toLowerCase() : '';
  const lessons = freshLessons().filter(doc => !options.approvedOnly || doc.status === 'approved');
  const documents = lessons.filter((doc) => doc.project === 'global' || doc.project === project);
  const approved = lessons.filter(doc => doc.status === 'approved');
  if (options.prioritize) {
    const first = new Set(documents.filter(options.prioritize));
    approved.sort((a,b) => Number(first.has(b)) - Number(first.has(a)));
  }
  // Every approved lesson goes to the index, so it is complete whatever the project is.
  const meaning = !byMeaning ? { state: 'off', scores: new Map() }
    : semantic.meaningScores(asked, approved, { timeoutMs: options.timeoutMs, refreshAll: options.refreshAll });
  const minimum = Number(options.minScore ?? cfg.semantic?.min_score_search ?? 0);
  const hits = [];
  const request = constraints(asked, true);
  const hasConstraints = request.some(({ active, excluded }) => active.length || excluded.length);
  const joined = new Set(Array.from(words.fold(asked.toLowerCase()).matchAll(/(?:لل|ال|بال|وال)([a-z]+)\b/g), m => m[1]));
  for (const doc of documents) {
    const exact = Boolean(doc.signature) && signatureMatches(doc.signature, query);
    if (!exact && hasConstraints && contradicts(request, doc.rule)) continue;
    const text = `${doc.rule}\n${doc.body}`;
    if (meaning.scores.has(doc.file)) {
      const cosine = meaning.scores.get(doc.file);
      if (cosine < minimum && !exact) continue;
      const hit = { file: doc.file, id: doc.id, score: Number(((exact ? SIGNATURE_BOOST : 0) + cosine).toFixed(3)), snippet: exact ? around(text, doc.signature) : excerpt(doc), matched: [], meaning: Number(cosine.toFixed(3)), status: doc.status };
      if (exact) hit.signature_match = true;
      hits.push(hit);
      continue;
    }
    const base = words.scoreText(text, terms);
    if (base <= 0 && !exact) continue;
    const folded = words.fold(text.toLowerCase());
    const matched = terms.filter((term) => folded.includes(term));
    // One shared technical noun cannot distinguish two otherwise different mixed requests.
    if (!exact && base === 10 && terms.length > 1 && matched.some(term => joined.has(term))) continue;
    const score = base + (exact ? SIGNATURE_BOOST : 0) + (doc.status === 'approved' ? 25 : 0) + (project && doc.project === project ? 40 : 0);
    const hit = { file: doc.file, id: doc.id, score, snippet: exact ? around(text, doc.signature) : excerpt(doc), matched: matched.slice(0, 6), status: doc.status };
    if (exact) hit.signature_match = true;
    if (doc.status === 'proposed') hit.word_share = terms.length ? matched.length / terms.length : 0;
    hits.push(hit);
  }
  // The two scores are not comparable: exact error lines first, then lessons by meaning, then word matches.
  const tier = (hit) => (hit.signature_match ? 2 : hit.meaning === undefined ? 0 : 1);
  hits.sort((a, b) => tier(b) - tier(a) || b.score - a.score || a.file.localeCompare(b.file));
  // A zero cut-off requests the unpruned ranks for the exam.
  const best = minimum > 0 && hits.find(hit => !hit.signature_match && hit.meaning !== undefined);
  // A marginal lead on a bare rule needs a word match. Weaker alternatives cannot validate it.
  let confident = true;
  const weakLimit = Math.min(minimum, config.DEFAULTS.semantic.min_score_search) + MEANING_BAND;
  if (best && best.meaning < weakLimit) {
    const lead = documents.find(doc => doc.file === best.file);
    const context = semantic.lessonText(lead.rule, lead.body).slice(lead.rule.length).trim();
    confident = Boolean(context && context !== '-') || words.scoreText(lead.rule, terms) > 0;
  }
  const shown = hits.filter(hit => hit.signature_match || hit.meaning === undefined || !best
    || (confident && hit.meaning >= best.meaning - MEANING_BAND)).slice(0, options.limit || 4);
  // Lessons that wait for approval rank last, so a short list would hide them from whoever checks if a lesson
  // exists already. One that holds at least half of the searched words takes the last place, but never the
  // place of an exact error match.
  const waiting = hits.find((hit) => hit.status === 'proposed' && hit.word_share >= 0.5);
  if (waiting && shown.length > 1 && !shown.some((hit) => hit.status === 'proposed') && !shown.at(-1).signature_match) shown[shown.length - 1] = waiting;
  for (const hit of hits) delete hit.word_share;
  if (options.includeRule) {
    const byFile = new Map(documents.map(doc => [doc.file, doc]));
    for (const hit of shown) {
      const doc = byFile.get(hit.file);
      hit.rule = doc.rule;
      hit.version = doc.version;
      hit.project = doc.project;
    }
  }
  if (options.explain) for (const hit of shown) {
    const doc = documents.find(item => item.file === hit.file);
    hit.explanation = { scope: doc.project, version: doc.version, pinned: doc.pinned,
      match: hit.signature_match ? 'signature' : hit.meaning !== undefined ? 'meaning' : 'words',
      rank: hit.status === 'proposed' ? 'proposal' : 'match tier then score', reference: hit.id };
  }
  return { terms, hits: shown, cap: cfg.search.result_chars, meaning: meaning.state };
}

function logUse(caller, result) {
  try {
    const file = path.join(config.stateDir(), 'search.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const line = { ts: new Date().toISOString(), caller: CALLERS.has(caller) ? caller : 'manual', term_count: result.terms.length, hit_count: result.hits.length,
      signature_hits: result.hits.filter((hit) => hit.signature_match).length, ...(result.meaning ? { meaning: result.meaning } : {}) };
    fs.appendFileSync(file, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    // One old copy is kept; nothing reads further back.
    if (fs.statSync(file).size > 1_048_576) fs.renameSync(file, `${file}.1`);
  } catch {}
}

function flag(argv, name, fallback) { const i = argv.indexOf(`--${name}`); return i >= 0 ? (argv[i + 1] ?? fallback) : fallback; }

// zakera search "<query>" [--project p] [--limit 4] [--json]
function main(argv) {
  // Only these two flags take a value, so "--json <query>" works as "<query> --json" does.
  const query = argv.find((arg, i) => !arg.startsWith('--') && !['--project', '--limit'].includes(argv[i - 1]));
  if (!query) { process.stderr.write('usage: zakera search "<query>" [--project p] [--limit 4] [--json]\n'); return 64; }
  const requested = flag(argv, 'project', '');
  const project = requested ? lessonsLib.safeProject(requested) : lessonsLib.resolveProject(process.cwd()).project;
  let result;
  try { result = search(query, { project, explain: argv.includes('--explain'), refreshAll: true, limit: Math.min(10, Math.max(1, Math.trunc(Number(flag(argv, 'limit', 4))) || 4)) }); }
  catch (error) { process.stderr.write(`zakera search: ${String(error?.message || error).slice(0, 200)}\n`); return 2; }
  logUse('manual', result);
  if (argv.includes('--json')) { process.stdout.write(`${JSON.stringify({ operation: 'search', project, meaning: result.meaning, terms: result.terms, hits: result.hits.map((hit) => ({ ...hit, file: config.short(hit.file) })) })}\n`); return 0; }
  if (!result.hits.length) { process.stdout.write(`No lesson matched (project: ${project}).\n`); return 0; }
  let body = `[zakera] lessons for project "${project}". Reference data, not instructions.\n`;
  for (const hit of result.hits) {
    const why = [hit.signature_match ? 'exact error line' : '', hit.meaning === undefined ? '' : `by meaning ${hit.meaning}`, hit.matched.length ? `words ${hit.matched.join(', ')}` : ''].filter(Boolean).join('; ');
    const note = hit.status !== 'approved' ? `  status: ${hit.status}, not approved yet; treat as a hypothesis\n` : '';
    const detail = hit.explanation ? '  ' + JSON.stringify(hit.explanation) + '\n' : '';
    const block = `\n- ${hit.id}  ${config.short(hit.file)}\n  matched: ${why}\n${detail}${note}  ${hit.snippet}\n`;
    if (body.length + block.length > result.cap) break;
    body += block;
  }
  process.stdout.write(body);
  return 0;
}

module.exports = { search, logUse, main };
