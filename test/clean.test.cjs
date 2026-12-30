'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const lib = require('../lib/lessons.cjs');
const manage = require('../lib/manage.cjs');
const semantic = require('../lib/semantic.cjs');
const { fold } = require('../lib/words.cjs');

const TODAY = '2026-12-30';

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function setup(t, semanticEnabled = false) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-clean-test-'));
  const home = path.join(root, 'home');
  const lessonsRoot = path.join(home, 'lessons');
  const origEnv = process.env;
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ semantic: { enabled: semanticEnabled } }));
  process.env = {
    ...origEnv,
    HOME: home,
    ZAKERA_HOME: home,
    ZAKERA_LESSONS: lessonsRoot,
    ZAKERA_ENGINE_SOCKET: path.join(root, 'no-engine.sock'),
  };
  t.mock.method(lib, 'todayISO', () => TODAY);
  t.after(() => {
    process.env = origEnv;
    fs.rmSync(root, { recursive: true, force: true });
  });
  function write(project, name, meta, body) {
    const dir = path.join(lessonsRoot, project);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, name);
    fs.writeFileSync(file, lib.serializeLesson(meta, body), 'utf8');
    return file;
  }
  return { root, home, lessonsRoot, write };
}

function snapshotTree(root) {
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root, { recursive: true }).sort().map((rel) => {
    const full = path.join(root, rel);
    const st = fs.lstatSync(full);
    return [rel, st.isFile() ? sha256(fs.readFileSync(full)) : st.isDirectory() ? 'dir' : 'other'];
  });
}

function referenceFacts(lesson) {
  const rule = lib.redact(lesson.rule, Infinity);
  const text = fold(rule.toLowerCase());
  return {
    id: lesson.meta.id,
    version: Number(lesson.meta.version || 1),
    lesson_status: lib.effectiveStatus(lesson.meta),
    source: lib.redact(lesson.meta.source || ''),
    rule,
    expires: lesson.meta.expires,
    numbers: text.match(/\d+(?:\.\d+)?/g) || [],
    pinned: lesson.meta.pinned === 'true',
    negated: /\b(?:no|not|never|don't|cannot|mustn't)\b|(?:^|\s)(?:لا|مش|بلاش|لن|ممنوع|ما\s+\S+ش)(?=\s|$)/u.test(text),
  };
}

function referencePairs(known, scope, vectors = null) {
  const local = known.filter((l) => l.project === scope && l.meta.status !== 'deleted')
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const freqs = new Map();
  for (const l of known) freqs.set(l.meta.id, (freqs.get(l.meta.id) || 0) + 1);
  const active = [];
  for (const l of local) {
    const { meta, rule } = l;
    const status = lib.effectiveStatus(meta);
    const bad = meta.type !== 'lesson'
      || !meta.id || typeof meta.id !== 'string'
      || freqs.get(meta.id) !== 1
      || !rule || !/^#[ \t]+\S/m.test(l.body)
      || (meta.project && meta.project !== scope)
      || !['approved', 'proposed', 'rejected', 'archived', 'expired', 'superseded'].includes(status);
    if (!bad && status === 'approved') active.push(l);
  }
  const out = [];
  for (let i = 0; i < active.length; i += 1) {
    for (let j = i + 1; j < active.length; j += 1) {
      const a = active[i];
      const b = active[j];
      const topic = a.meta.topic_key && a.meta.topic_key === b.meta.topic_key;
      const overlap = lib.overlap(a.rule, b.rule);
      const left = referenceFacts(a);
      const right = referenceFacts(b);
      const different = left.negated !== right.negated || left.numbers.join() !== right.numbers.join();
      let kind = null;
      let reason = '';
      let extra = {};
      if (lib.isDuplicateRule(a.rule, b.rule)) {
        kind = 'duplicate';
        reason = 'Same rule after safe normalization.';
      } else if (topic || overlap >= 0.7) {
        if (different || topic) {
          kind = 'conflict';
          reason = different ? 'Numbers or negation differ.' : 'Different rules share a topic key.';
        } else {
          kind = 'similar';
          reason = 'Shared wording. Compare meaning before deciding.';
          extra = { overlap };
        }
      } else if (vectors) {
        const score = semantic.dot(vectors[i], vectors[j]);
        if (score >= 0.85) {
          kind = 'semantic';
          reason = 'Similar meaning only. Check the originals.';
          extra = { score };
        }
      }
      if (!kind) continue;
      const key = sha256(JSON.stringify([kind, [a, b].map((l) => [l.project, path.basename(l.file), l.meta.id, l.revision])]));
      const choices = ['defer', 'ignore'];
      if (kind !== 'semantic' && new Set([a, b].map((l) => l.meta.topic_key).filter(Boolean)).size <= 1) choices.push('merge');
      out.push({ key, kind, reason, choices, sources: [left, right], ...extra });
    }
  }
  return out;
}

test('clean matches reference pairwise oracle across normalization, negation, topic keys, redaction and lifecycle', (t) => {
  const { home, write } = setup(t);
  const base = { type: 'lesson', project: 'shop', kind: 'decision', status: 'approved', version: 1, source: 'manual' };

  // Incomplete + cross-scope ambiguity including deleted global lesson
  write('shop', '01-no-id.md', { ...base, id: '' }, '# Missing identifier');
  write('shop', '02-ambig-del.md', { ...base, id: 'dup-del' }, '# Shop rule sharing deleted id');
  write('global', '02-ambig-del.md', { ...base, project: 'global', id: 'dup-del', status: 'deleted' }, '# Deleted global rule');
  write('shop', '03-wrong-proj.md', { ...base, id: 'wrong-proj', project: 'other' }, '# Folder mismatch');

  // Proposal, expired proposal, complete/incomplete merge, due, pinned, non-active
  const propFile = write('shop', '10-prop.md', { ...base, id: 'p-open', status: 'proposed' }, '# Ask owner before bulk refunds');
  write('shop', '11-prop-exp.md', { ...base, id: 'p-exp', status: 'proposed', expires: '2026-01-01' }, '# Expired proposal stays reviewable');
  write('shop', '12-m-a.md', { ...base, id: 'm-a' }, '# Validate invoice checksum before saving.');
  write('shop', '13-m-b.md', { ...base, id: 'm-b' }, '# Validate invoice signature before saving.');
  write('shop', '14-m-ok.md', { ...base, id: 'm-ok', status: 'proposed', supersedes: ['m-a', 'm-b'] }, '# Validate invoice checksum and signature.');
  write('shop', '15-m-bad.md', { ...base, id: 'm-bad', status: 'proposed', supersedes: ['m-a', 'missing-id'] }, '# Incomplete merge proposal.');
  write('shop', '20-due.md', { ...base, id: 'due-1', review_after: TODAY }, '# Revisit shipping retries quarterly.');
  write('shop', '21-pin.md', { ...base, id: 'pin-1', created: '2000-01-01', pinned: true }, '# Always pin compiler versions.');
  write('shop', '22-arc.md', { ...base, id: 'arc-1', status: 'archived' }, '# Keep receipts for 30 days.');
  write('shop', '23-rej.md', { ...base, id: 'rej-1', status: 'rejected' }, '# Keep receipts for 30 days.');
  write('shop', '24-exp.md', { ...base, id: 'exp-1', expires: '2026-12-29' }, '# Keep receipts for 30 days.');
  write('shop', '25-del.md', { ...base, id: 'del-1', status: 'deleted' }, '# Keep receipts for 30 days.');

  // Duplicates: Arabic-Indic & Persian digits, punctuation, short (<3 char tokens => overlap 0), different topic_keys
  write('shop', '30-dup-a.md', { ...base, id: 'dup-a' }, '# Keep receipts for 30 days.');
  write('shop', '31-dup-b.md', { ...base, id: 'dup-b' }, '# Keep receipts for ٣٠ days!');
  write('shop', '32-dup-c.md', { ...base, id: 'dup-c' }, '# Keep receipts for ۳۰ days');
  write('shop', '33-short-a.md', { ...base, id: 'sh-a' }, '# ok');
  write('shop', '34-short-b.md', { ...base, id: 'sh-b' }, '# ok!');
  write('shop', '35-duptk-a.md', { ...base, id: 'dt-a', topic_key: 't1' }, '# Verify webhook signature before processing.');
  write('shop', '36-duptk-b.md', { ...base, id: 'dt-b', topic_key: 't2' }, '# Verify webhook signature before processing.');

  // Conflicts: shared topic_key with 0 overlap, EN/AR negation, decimals, distinct topic_keys with negation
  write('shop', '40-tk-a.md', { ...base, id: 'tk-a', topic_key: 'pricing' }, '# Store prices in whole piastres.');
  write('shop', '41-tk-b.md', { ...base, id: 'tk-b', topic_key: 'pricing' }, '# Round totals upward after taxes.');
  write('shop', '42-neg-en.md', { ...base, id: 'neg-en' }, '# Do not keep receipts for 30 days.');
  write('shop', '43-num-dec.md', { ...base, id: 'num-dec' }, '# Keep receipts for 30.5 days.');
  write('shop', '44-ar-a.md', { ...base, id: 'ar-a' }, '# احفظ سجل الطلبات بعد الدفع');
  write('shop', '45-ar-b.md', { ...base, id: 'ar-b' }, '# مش احفظ سجل الطلبات بعد الدفع');
  write('shop', '46-dtk-a.md', { ...base, id: 'dtk-a', topic_key: 'cache-a' }, '# Cache catalog payloads carefully before release.');
  write('shop', '47-dtk-b.md', { ...base, id: 'dtk-b', topic_key: 'cache-b' }, '# Never cache catalog payloads carefully before release.');

  // Exact 0.7 overlap (7/10) vs below 0.7 (6/10)
  write('shop', '50-sim-a.md', { ...base, id: 'sim-a' }, '# alpha bravo charlie delta echo foxtrot golf hotel india juliet');
  write('shop', '51-sim-b.md', { ...base, id: 'sim-b' }, '# alpha bravo charlie delta echo foxtrot golf kilo lima mike');
  write('shop', '52-bl-a.md', { ...base, id: 'bl-a' }, '# one two three four five six seven eight nine ten');
  write('shop', '53-bl-b.md', { ...base, id: 'bl-b' }, '# one two three four five six eleven twelve thirteen fourteen');

  // Raw overlap/comparable vs redacted facts()
  write('shop', '60-sec-a.md', { ...base, id: 'sec-a', source: 'api_key=sk-abcdefghijklmnop123456' }, '# Rotate token=1234567890 before shipping release.');
  write('shop', '61-sec-b.md', { ...base, id: 'sec-b' }, '# Rotate token=9876543210 before shipping release.');

  // Foreign & global matching rules must never leak into candidates
  write('other', '70-other.md', { ...base, project: 'other', id: 'for-1' }, '# Keep receipts for 30 days.');
  write('global', '71-global.md', { ...base, project: 'global', id: 'glb-1' }, '# Keep receipts for 30 days.');

  const before = snapshotTree(home);
  const report = manage.execute(['clean', '--dry-run', '--project', 'shop', '--json']);
  assert.deepEqual(snapshotTree(home), before);
  assert.equal(report.semantic, 'disabled');

  const pairCandidates = report.candidates.filter((c) => ['duplicate', 'conflict', 'similar'].includes(c.kind));
  const expectedPairs = referencePairs(lib.readLessons({ includeIncomplete: true }), 'shop');
  assert.equal(pairCandidates.length, expectedPairs.length);
  for (let i = 0; i < expectedPairs.length; i += 1) {
    const got = pairCandidates[i];
    const exp = expectedPairs[i];
    assert.equal(got.key, exp.key);
    assert.equal(got.kind, exp.kind);
    assert.equal(got.reason, exp.reason);
    assert.deepEqual(got.choices, exp.choices);
    assert.deepEqual(got.sources, exp.sources);
    if ('overlap' in exp) assert.ok(Object.is(got.overlap, exp.overlap));
  }

  assert.ok(pairCandidates.some((c) => c.kind === 'duplicate' && c.sources.some((s) => s.id === 'sh-a')));
  assert.deepEqual(pairCandidates.find((c) => c.kind === 'duplicate' && c.sources.some((s) => s.id === 'dt-a')).choices, ['defer', 'ignore']);
  assert.deepEqual(pairCandidates.find((c) => c.kind === 'conflict' && c.sources.some((s) => s.id === 'dtk-a')).choices, ['defer', 'ignore']);
  assert.equal(pairCandidates.find((c) => c.kind === 'similar' && c.sources.some((s) => s.id === 'sim-a')).overlap, 0.7);
  assert.equal(pairCandidates.some((c) => c.sources.some((s) => s.id === 'bl-a')), false);
  const secPair = pairCandidates.find((c) => c.sources.some((s) => s.id === 'sec-a'));
  assert.equal(secPair.kind, 'similar');
  assert.deepEqual(secPair.sources.map((s) => s.rule), [
    'Rotate [REDACTED]',
    'Rotate [REDACTED]',
  ]);
  assert.equal(report.candidates.every((c) => c.sources.every((s) => !['for-1', 'glb-1', 'pin-1', 'arc-1', 'rej-1', 'exp-1', 'del-1'].includes(s.id))), true);

  // Lifecycle decision controls: defer future, defer today, ignore, source edit, non-file decision, merge_key
  const propCand = report.candidates.find((c) => c.kind === 'proposal' && c.sources[0].id === 'p-open');
  const dueCand = report.candidates.find((c) => c.kind === 'due' && c.sources[0].id === 'due-1');
  const expPropCand = report.candidates.find((c) => c.kind === 'proposal' && c.sources[0].id === 'p-exp');
  const reviewDir = path.join(home, 'state', 'review');
  fs.mkdirSync(reviewDir, { recursive: true });
  fs.writeFileSync(path.join(reviewDir, propCand.key + '.json'), JSON.stringify({ until: '2026-12-31' }));
  fs.writeFileSync(path.join(reviewDir, dueCand.key + '.json'), JSON.stringify({ until: 'ignore' }));
  fs.writeFileSync(path.join(reviewDir, expPropCand.key + '.json'), JSON.stringify({ until: TODAY }));
  const afterReview = manage.execute(['clean', '--dry-run', '--project', 'shop', '--json']);
  assert.equal(afterReview.candidates.some((c) => c.key === propCand.key), false);
  assert.equal(afterReview.candidates.some((c) => c.key === dueCand.key), false);
  assert.equal(afterReview.candidates.some((c) => c.key === expPropCand.key), true);

  fs.appendFileSync(propFile, '\nEdited.\n');
  const afterEdit = manage.execute(['clean', '--dry-run', '--project', 'shop', '--json']);
  assert.ok(afterEdit.candidates.some((c) => c.kind === 'proposal' && c.sources[0].id === 'p-open' && c.key !== propCand.key));

  const dupShort = report.candidates.find((c) => c.kind === 'duplicate' && c.sources.some((s) => s.id === 'sh-a'));
  write('shop', '90-merged-marker.md', { ...base, id: 'marker-1', status: 'archived', merge_key: dupShort.key }, '# Merged.');
  assert.equal(manage.execute(['clean', '--dry-run', '--project', 'shop', '--json']).candidates.some((c) => c.key === dupShort.key), false);

  fs.rmSync(path.join(reviewDir, dueCand.key + '.json'));
  fs.mkdirSync(path.join(reviewDir, dueCand.key + '.json'));
  assert.equal(manage.execute(['clean', '--dry-run', '--project', 'shop', '--json']).status, 'refused');
});

test('clean semantic mode preserves exact dot scores and choices without engine calls when unrequested', (t) => {
  const { write } = setup(t, true);
  const base = { type: 'lesson', project: 'shop', kind: 'decision', status: 'approved', version: 1, source: 'manual' };
  const vectors = [
    Float32Array.from([1, 0, 0]),
    Float32Array.from([0.85, Math.sqrt(1 - 0.85 * 0.85), 0]),
    Float32Array.from([0.84, Math.sqrt(1 - 0.84 * 0.84), 0]),
    Float32Array.from([0, 1, 0]),
  ];
  write('shop', 's0.md', { ...base, id: 'S-0' }, '# Alpha distinct vocabulary one.');
  write('shop', 's1.md', { ...base, id: 'S-1' }, '# Beta unrelated wording two.');
  write('shop', 's2.md', { ...base, id: 'S-2' }, '# Gamma separate phrasing three.');
  write('shop', 's3.md', { ...base, id: 'S-3' }, '# Delta orthogonal sentence four.');

  assert.equal(manage.execute(['clean', '--dry-run', '--project', 'shop', '--json']).semantic, 'not_requested');
  t.mock.method(semantic, 'embed', (texts) => texts.map((_, i) => vectors[i]));
  const report = manage.execute(['clean', '--dry-run', '--semantic', '--project', 'shop', '--json']);
  assert.equal(report.semantic, 'available');
  const expected = referencePairs(lib.readLessons({ includeIncomplete: true }), 'shop', vectors);
  assert.equal(report.candidates.length, expected.length);
  for (let i = 0; i < expected.length; i += 1) {
    assert.equal(report.candidates[i].key, expected[i].key);
    assert.equal(report.candidates[i].kind, 'semantic');
    assert.deepEqual(report.candidates[i].choices, ['defer', 'ignore']);
    assert.ok(Object.is(report.candidates[i].score, expected[i].score));
  }
});
