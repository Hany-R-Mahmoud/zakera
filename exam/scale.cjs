// Run the real exam with a larger synthetic index. Never reads the user's lesson folders.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Opt-in R07: a cold build, an untimed warmup, then the identical steady request sequence.
if (process.argv[2] === '--r07') {
  if (process.argv.length !== 3) throw Error('Use: node exam/scale.cjs --r07');
  runR07();
} else {
const count = Number(process.argv[2] || 1024);
if (!Number.isInteger(count) || count < 1 || count > 5000) throw Error('Choose 1 to 5000 extra lessons');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-scale-'));
try {
  fs.cpSync(path.join(__dirname, 'lessons'), path.join(root, 'lessons'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'exam.json'), path.join(root, 'exam.json'));
  const topics = ['accessibility', 'inventory', 'logging', 'backups', 'delivery', 'accounts', 'taxes', 'returns'];
  for (let i = 0; i < count; i += 1) {
    const project = 'fixture-' + (i % 16);
    const folder = path.join(root, 'lessons', project);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, i + '.md'), `---\ntype: lesson\nid: L-scale-${i}\nproject: ${project}\nstatus: approved\n---\n# Check ${topics[i % topics.length]} before releasing component ${i}.\n`);
  }
  const start = performance.now();
  const result = spawnSync(process.execPath, [path.join(__dirname, '../bin/zakera.cjs'), 'exam', path.join(root, 'exam.json')], {
    timeout: 180_000, encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.stderr) process.stderr.write(result.stderr);
  console.log(JSON.stringify({ extra_lessons: count, elapsed_ms: Math.round(performance.now() - start), ...JSON.parse(result.stdout) }));
  process.exitCode = result.status;
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
}

function runR07() {
  const socket = process.env.ZAKERA_ENGINE_SOCKET;
  if (!socket || !fs.statSync(socket).isSocket()) throw Error('Set ZAKERA_ENGINE_SOCKET to an isolated measurement engine');
  const report = { version: 2, protocol: 'R07-scale', node: process.version,
    platform: [os.platform(), os.release(), os.arch()], hardware: os.cpus()[0].model,
    timing: 'milliseconds; index includes rebuild and its query; search excludes build/warmup/cleanup', runs: [] };
  for (const scenario of ['control', 'same-scope', 'outside-scope']) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-scale-'));
    let run;
    try {
      fs.cpSync(path.join(__dirname, 'lessons'), path.join(root, 'lessons'), { recursive: true });
      for (let i = 0; i < (scenario === 'control' ? 0 : 1024); i++) {
        const project = scenario === 'same-scope' ? 'shop' : 'fixture-' + (i % 16);
        const folder = path.join(root, 'lessons', project);
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, i + '.md'), `---\ntype: lesson\nid: L-scale-${i}\nproject: ${project}\nstatus: approved\n---\n# Check accessibility before releasing component${i} in module${i} using scenario${i} and fixture${i} for client${i}.\n`);
      }
      process.env.ZAKERA_HOME = root;
      process.env.ZAKERA_LESSONS = path.join(root, 'lessons');
      run = measureR07(scenario);
      report.runs.push(run);
    } finally {
      const start = performance.now();
      fs.rmSync(root, { recursive: true, force: true });
      if (run) run.cleanup_ms = +(performance.now() - start).toFixed(3);
    }
  }
  const control = report.runs[0];
  for (const run of report.runs) {
    run.changed_cases = run.rows.filter((row, i) => JSON.stringify(row.ids) !== JSON.stringify(control.rows[i]?.ids)).map(row => row.case);
    run.lost_cases = run.rows.filter((row, i) => control.rows[i]?.hit && !row.hit).map(row => row.case);
  }
  console.log(JSON.stringify(report, null, 2));
  if (report.runs.some(run => run.failures.length || run.lost_cases.length)) process.exitCode = 1;
}

function measureR07(scenario) {
  const assert = require('node:assert/strict');
  const { DatabaseSync } = require('node:sqlite');
  const semantic = require('../lib/semantic.cjs');
  const { search } = require('../lib/search.cjs');
  const lessons = require('../lib/lessons.cjs').readLessons({ status: 'approved' });
  const extra = scenario === 'control' ? 0 : 1024;
  const scopes = {};
  for (const lesson of lessons) scopes[lesson.project] = (scopes[lesson.project] || 0) + 1;
  assert.equal(lessons.length, 24 + extra);
  assert.equal(lessons.filter(lesson => ['global', 'shop'].includes(lesson.project)).length,
    24 + (scenario === 'same-scope' ? 1024 : 0));
  if (scenario === 'outside-scope') for (let i = 0; i < 16; i++) assert.equal(scopes['fixture-' + i], 64);
  const run = { scenario, extra_lessons: extra, scopes, effective_scope: ['global', 'shop'],
    eligible_lessons: 24 + (scenario === 'same-scope' ? 1024 : 0),
    settings: require('../lib/config.cjs').settings(), failures: [], rows: [] };
  let start = performance.now();
  const index = semantic.rebuild();
  run.index_ms = +(performance.now() - start).toFixed(3);
  run.index = index;
  if (index.status !== 'healthy' || index.indexed !== lessons.length) run.failures.push('index_incomplete');
  // Check the persisted cache, not just a successful in-memory embedding response.
  if (!run.failures.length) {
    const db = new DatabaseSync(semantic.indexFile(), { readOnly: true });
    try {
      const indexed = db.prepare('select id, project from lessons').all();
      assert.deepEqual(indexed.map(row => [row.id, row.project]).sort(), lessons.map(lesson => [lesson.meta.id, lesson.project]).sort());
    } finally { db.close(); }
  }
  const items = require('./exam.json').items;
  const checkScope = result => {
    for (const hit of result.hits) assert(['global', 'shop'].includes(hit.project), 'Cross-project leakage');
  };
  if (!run.failures.length) {
    start = performance.now();
    const warmup = search(items[0].q, { project: 'shop', includeRule: true, refreshAll: true, timeoutMs: 20_000 });
    run.warmup_ms = +(performance.now() - start).toFixed(3);
    checkScope(warmup);
    if (warmup.meaning !== 'ok') run.failures.push('warmup_engine_failure');
    // Identical text exists in both extra arms; an outside project must never be returned.
    const probe = search('Check accessibility before releasing component', {
      project: 'shop', includeRule: true, minScore: 0, limit: 5000, refreshAll: true, timeoutMs: 20_000,
    });
    checkScope(probe);
    run.scope_probe = { meaning: probe.meaning, extra_hits: probe.hits.filter(hit => hit.id.startsWith('L-scale-')).length };
    if (probe.meaning !== 'ok') run.failures.push('scope_probe_engine_failure');
    if (scenario === 'same-scope' && !run.scope_probe.extra_hits) run.failures.push('same_scope_extras_not_searchable');
    for (const [i, item] of items.entries()) {
      assert.equal(item.project, 'shop');
      start = performance.now();
      const result = search(item.q, { project: 'shop', includeRule: true, limit: 3, refreshAll: true, timeoutMs: 20_000 });
      const elapsed = +(performance.now() - start).toFixed(3);
      checkScope(result);
      const ids = result.hits.map(hit => hit.id);
      run.rows.push({ case: i + 1, set: item.set, ids, meaning: result.meaning, ms: elapsed,
        hit: item.set === 'no-lesson' ? !ids.length : ids.includes(item.lesson) });
      if (result.meaning !== 'ok') run.failures.push('engine_failure:' + (i + 1));
    }
    const values = run.rows.map(row => row.ms).sort((a, b) => a - b);
    run.search = { requests: values.length, p50_ms: values[Math.ceil(values.length * 0.5) - 1],
      p95_ms: values[Math.ceil(values.length * 0.95) - 1] };
    start = performance.now();
    const clean = require('../lib/manage.cjs').execute(['clean','--dry-run','--project','shop']);
    run.clean_ms = +(performance.now() - start).toFixed(3);
    if (!['pending','success'].includes(clean.status)) run.failures.push('clean_failed');
    run.clean_candidates = clean.candidates?.length;
  }
  return run;
}
