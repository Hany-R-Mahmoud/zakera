// Search lessons by meaning. The Markdown lessons stay the source of truth; this file keeps a small SQLite
// index of their vectors (state/index.sqlite) that looks after itself: every lookup compares a hash of each
// lesson with the index and embeds only what changed. Vectors come from a local model behind a private Unix
// socket (engine/run/engine.sock). Nothing leaves this machine.
//
// Any problem (switched off, engine down, too slow, no SQLite) returns no scores, and search.cjs then uses
// its word search. A lookup never fails because of this file.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const config = require('./config.cjs');
const lessonsLib = require('./lessons.cjs');

const LIMITS = { min_score_auto: [0, 1], min_score_search: [0, 1], timeout_ms: [50, 5000], query_max_chars: [50, 4000], refresh_max_lessons: [1, 100] };

// "semantic" in config.json. Switched off by the user and a broken value both mean word search, but only the
// second is a fault, so the reason is kept apart.
function semanticSettings() {
  let s = null;
  try { s = config.settings().semantic; } catch { return { s: null, reason: 'invalid_config' }; }
  if (s && s.enabled === false) return { s: null, reason: 'switched_off' };
  const valid = Boolean(s) && s.enabled === true
    && ['timeout_ms', 'query_max_chars', 'refresh_max_lessons'].every((key) => Number.isInteger(s[key]))
    && typeof s.model === 'string' && Boolean(s.model.trim()) && !/[\\/\0]/.test(s.model)
    && Object.entries(LIMITS).every(([key, [low, high]]) => typeof s[key] === 'number' && s[key] >= low && s[key] <= high)
    && ['model', 'query_prefix', 'document_prefix'].every((key) => typeof s[key] === 'string');
  return valid ? { s, reason: '' } : { s: null, reason: 'invalid_config' };
}

// The settings, or null when meaning search is off or invalid.
function settings() { return semanticSettings().s; }

function indexFile() { return path.join(config.stateDir(), 'index.sqlite'); }

// -q and --noproxy keep the user's curl settings and proxy variables out of a local call.
function curlArgs(socket, timeoutMs) {
  return ['-q', '-s', '--fail', '--noproxy', '*', '--max-time', String(timeoutMs / 1000),
    '--unix-socket', socket, '-H', 'content-type: application/json', '--data-binary', '@-', 'http://zakera-engine/v1/embeddings'];
}

// The model sleeps after 15 idle minutes. A session start wakes it in the background, so the first message,
// seconds later, does not wait for it.
function wake() {
  if (process.platform === 'win32') return;
  const socket = config.socketFile();
  if (!settings() || !fs.existsSync(socket)) return;
  try {
    const child = spawn('/usr/bin/curl', curlArgs(socket, 20_000), { detached: true, stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', () => {});
    child.stdin.on('error', () => {});
    child.stdin.end('{"input":["wake"]}');
    child.unref();
  } catch {}
}

// Synchronous, because hooks are: one curl call over the socket, about 10 ms of overhead.
function embed(texts, s, timeoutMs = s.timeout_ms) {
  if (process.platform === 'win32') return null;
  const socket = config.socketFile();
  if (!texts.length || !fs.existsSync(socket)) return null;
  const result = spawnSync('/usr/bin/curl', curlArgs(socket, timeoutMs), { input: JSON.stringify({ input: texts }), encoding: 'utf8', timeout: timeoutMs + 200, maxBuffer: 64 * 1024 * 1024 });
  if (result.error || result.status !== 0) return null;
  let rows;
  try { rows = JSON.parse(result.stdout).data; } catch { return null; }
  if (!Array.isArray(rows) || rows.length !== texts.length) return null;
  const out = new Array(texts.length);
  for (const row of rows) {
    const vector = normalize(row?.embedding);
    if (!vector || !Number.isInteger(row.index) || row.index < 0 || row.index >= texts.length) return null;
    out[row.index] = vector;
  }
  return out.every((vector) => vector && vector.length === out[0].length) ? out : null;
}

function normalize(values) {
  if (!Array.isArray(values) || !values.length) return null;
  const vector = Float32Array.from(values);
  let sum = 0;
  for (const value of vector) sum += value * value;
  const length = Math.sqrt(sum);
  if (!Number.isFinite(length) || length === 0) return null;
  for (let i = 0; i < vector.length; i += 1) vector[i] /= length;
  return vector;
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[i];
  return sum;
}

// What a lesson is about: its rule and the first line of what happened. Evidence and root cause add words
// from other topics and make the match worse.
function lessonText(rule, body) {
  const what = (String(body || '').match(/^## What happened\n(.+)$/m) || [])[1] || '';
  // A cut through an emoji leaves half a character, and the engine refuses the whole request for it.
  return `${rule}\n${what}`.slice(0, 1200).toWellFormed();
}

function hashOf(text, s) {
  return crypto.createHash('sha256').update(JSON.stringify([s.model, s.document_prefix, text])).digest('hex');
}

// node:sqlite prints an "experimental" line on first use; hooks forward stderr, so keep that one line out.
function sqlite() {
  const emit = process.emitWarning;
  process.emitWarning = (warning, ...rest) => { if (!/SQLite/i.test(String(warning))) emit.call(process, warning, ...rest); };
  try { return require('node:sqlite').DatabaseSync; } finally { process.emitWarning = emit; }
}

const SCHEMA = 'create table if not exists lessons (file text primary key, id text, project text, status text, hash text not null, vector blob not null)';
const DAMAGED = /not a database|malformed/i;

// The index is only a cache: a damaged file goes, with SQLite's side files, and the next lookups fill it again.
function dropIndex() {
  for (const suffix of ['', '-journal', '-wal', '-shm']) fs.rmSync(indexFile() + suffix, { force: true });
}

function openIndex() {
  const file = indexFile();
  const Database = sqlite();
  const create = () => {
    const db = new Database(file);
    try { db.exec(`pragma busy_timeout = 250; ${SCHEMA}`); fs.chmodSync(file, 0o600); } catch (error) { db.close(); throw error; }
    return { db, writable: true };
  };
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    return create();
  } catch (error) {
    // Damage seen when the file is opened: drop it once and start again. A read-only sandbox reads what is there.
    if (DAMAGED.test(String(error?.message))) { dropIndex(); return create(); }
    return { db: new Database(file, { readOnly: true }), writable: false };
  }
}

// Rows whose vector is not a list of real numbers are left out, so their lessons are embedded again.
function readIndex(db) {
  const rows = new Map();
  for (const row of db.prepare('select file, hash, vector from lessons').all()) {
    const bytes = Uint8Array.from(row.vector);
    if (!bytes.byteLength || bytes.byteLength % 4 !== 0) continue;
    const vector = new Float32Array(bytes.buffer);
    if (vector.every(Number.isFinite)) rows.set(row.file, { hash: row.hash, vector });
  }
  return rows;
}

// Embedding happens before this call, so the write lock is held only for the few inserts.
function writeIndex(db, fresh, gone) {
  db.exec('begin immediate');
  try {
    const put = db.prepare('insert or replace into lessons (file, id, project, status, hash, vector) values (?, ?, ?, ?, ?, ?)');
    for (const { lesson, hash, vector } of fresh) {
      put.run(lesson.file, String(lesson.id || ''), String(lesson.project || ''), String(lesson.status || ''), hash, new Uint8Array(vector.buffer));
    }
    const drop = db.prepare('delete from lessons where file = ?');
    for (const file of gone) drop.run(file);
    db.exec('commit');
  } catch (error) { try { db.exec('rollback'); } catch {} throw error; }
}

// lessons: [{ file, id, project, status, rule, body }], every approved lesson.
// Returns { state: 'ok'|'off'|'down', scores: Map(file -> cosine) }; scores is empty unless state is 'ok'.
// A lesson without a score was not embedded in this call (more changed than refresh_max_lessons).
function meaningScores(query, lessons, options = {}) {
  const none = (state) => ({ state, scores: new Map() });
  const s = settings();
  if (!s) return none('off');
  const asked = String(query || '').replace(/\s+/g, ' ').trim().slice(0, s.query_max_chars).toWellFormed();
  if (!asked || !lessons.length) return none('off');
  let index = null;
  // Damage that shows only when rows are read or written: the cache is dropped here too.
  const discard = (error) => {
    if (!DAMAGED.test(String(error?.message))) return false;
    try { index?.db.close(); } catch {}
    index = null;
    try { dropIndex(); } catch {}
    return true;
  };
  try {
    try { index = openIndex(); } catch { index = null; }
    let known = new Map();
    try { if (index) known = readIndex(index.db); } catch (error) {
      if (discard(error)) { try { index = openIndex(); } catch { index = null; } }
    }
    const wanted = lessons.map((lesson) => {
      const text = lessonText(lesson.rule, lesson.body);
      return { lesson, text, hash: hashOf(text, s) };
    });
    const stale = wanted.filter((item) => known.get(item.lesson.file)?.hash !== item.hash).slice(0, options.refreshAll ? undefined : s.refresh_max_lessons);
    const deadline = performance.now() + (options.timeoutMs ?? (stale.length > s.refresh_max_lessons ? 20_000 : s.timeout_ms));
    const inputs = [...stale.map((item) => s.document_prefix + item.text), s.query_prefix + asked];
    const vectors = [];
    // Bound the request size on a cold manual search without extending the hook's time budget.
    const batchSize = options.refreshAll ? 32 : inputs.length;
    for (let at = 0; at < inputs.length; at += batchSize) {
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) return none('down');
      const batch = embed(inputs.slice(at, at + batchSize), s, remaining);
      if (!batch || (vectors.length && batch[0].length !== vectors[0].length)) return none('down');
      vectors.push(...batch);
    }
    const question = vectors.pop();
    stale.forEach((item, i) => { item.vector = vectors[i]; known.set(item.lesson.file, { hash: item.hash, vector: vectors[i] }); });
    const files = new Set(lessons.map((lesson) => lesson.file));
    // A stored vector of another size came from another model and cannot be compared: it leaves the index, its
    // lesson uses the word search in this call and is embedded again in a later one.
    const gone = [...known.keys()].filter((file) => !files.has(file) || known.get(file).vector.length !== question.length);
    for (const file of gone) known.delete(file);
    if (index?.writable && (stale.length || gone.length)) { try { writeIndex(index.db, stale, gone); } catch (error) { discard(error); } }
    const scores = new Map();
    for (const { lesson, hash } of wanted) {
      const entry = known.get(lesson.file);
      if (entry?.hash === hash) scores.set(lesson.file, dot(question, entry.vector));
    }
    return { state: 'ok', scores };
  } catch { return none('down'); } finally { try { index?.db.close(); } catch {} }
}

// Only approved lessons are indexed.
function indexableLessons() {
  return lessonsLib.readLessons({ status: 'approved' }).filter((lesson) => !lessonsLib.expired(lesson.meta))
    .map((lesson) => ({ file: lesson.file, id: lesson.meta.id, project: lesson.project, status: lesson.meta.status, rule: lesson.rule, body: lesson.body }));
}

function rebuild() {
  const s = settings();
  if (!s) return { operation: 'rebuild', status: 'off' };
  const lessons = indexableLessons();
  // The old index goes only when the model answers: without it nothing could fill the new one.
  if (!embed([`${s.query_prefix}index rebuild`], s, 20_000)) return { operation: 'rebuild', status: 'degraded', reason_codes: ['engine_down'], lessons: lessons.length, indexed: 0 };
  dropIndex();
  const result = meaningScores('index rebuild', lessons, { refreshAll: true, timeoutMs: 60_000 });
  return { operation: 'rebuild', status: result.state === 'ok' || !lessons.length ? 'healthy' : 'degraded', lessons: lessons.length, indexed: result.scores.size };
}

function status() {
  const { s, reason } = semanticSettings();
  const reasons = [];
  const counts = { lessons: 0, indexed: 0, engine_ms: 0 };
  // Off is the user's switch back to word search, not a fault; a broken setting is one.
  if (!s) return { operation: 'status', status: reason === 'switched_off' ? 'off' : 'degraded', reason_codes: reason === 'switched_off' ? [] : [reason], counts };
  const lessons = indexableLessons();
  counts.lessons = lessons.length;
  const started = Date.now();
  // With no lesson there is nothing to score, so the model is asked directly.
  const result = lessons.length ? meaningScores('health check', lessons, { timeoutMs: 5000 })
    : { state: embed([`${s.query_prefix}health check`], s, 5000) ? 'ok' : 'down', scores: new Map() };
  counts.engine_ms = Date.now() - started;
  counts.indexed = result.scores.size;
  if (result.state !== 'ok') reasons.push('engine_down');
  else if (counts.indexed !== counts.lessons) reasons.push('index_incomplete');
  return { operation: 'status', status: reasons.length ? 'degraded' : 'healthy', reason_codes: reasons, counts, model: s.model };
}

module.exports = { settings, wake, meaningScores, lessonText, indexFile, status, rebuild };
