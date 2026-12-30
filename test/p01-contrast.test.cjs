'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const dev = require('../exam/p01-contrast-dev.json');
const lib = require('../lib/lessons.cjs');
const semantic = require('../lib/semantic.cjs');
const { search } = require('../lib/search.cjs');
const { lookup } = require('../lib/lookup.cjs');

function makeFixture(config = { semantic: { enabled: false } }) {
  const realTmp = fs.realpathSync(os.tmpdir());
  const base = /^\/(?:private\/)?tmp(?:\/|$)/.test(realTmp) ? os.homedir() : realTmp;
  const home = fs.mkdtempSync(path.join(base, '.zk-p01-'));
  const lessonsDir = path.join(home, 'lessons');
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify(config));
  for (const l of dev.lessons) {
    fs.mkdirSync(path.join(lessonsDir, l.project), { recursive: true });
    const meta = { type: 'lesson', id: l.id, project: l.project, kind: 'decision', status: 'approved', confidence: 0.8, created: '2026-01-01' };
    fs.writeFileSync(path.join(lessonsDir, l.project, `${l.id}.md`), lib.serializeLesson(meta, `# ${l.rule}`));
  }
  const projectDir = (name) => {
    const dir = path.join(home, name);
    fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
    return dir;
  };
  const withEnv = (fn) => {
    const prev = { home: process.env.ZAKERA_HOME, lessons: process.env.ZAKERA_LESSONS, sock: process.env.ZAKERA_ENGINE_SOCKET };
    process.env.ZAKERA_HOME = home;
    process.env.ZAKERA_LESSONS = lessonsDir;
    process.env.ZAKERA_ENGINE_SOCKET = path.join(home, 'offline.sock');
    try { return fn(); } finally {
      for (const [k, v] of [['ZAKERA_HOME', prev.home], ['ZAKERA_LESSONS', prev.lessons], ['ZAKERA_ENGINE_SOCKET', prev.sock]]) {
        if (v === undefined) delete process.env[k]; else process.env[k] = v;
      }
    }
  };
  return { home, lessonsDir, projectDir, withEnv, cleanup: () => fs.rmSync(home, { recursive: true, force: true }) };
}

test('P01 dev cases enforce negated/branch constraints and preserve ambiguous, compatible, generic and scoped results under semantic near-ties', () => {
  const f = makeFixture({ semantic: { enabled: true } });
  const origMeaning = semantic.meaningScores;
  try {
    f.withEnv(() => {
      for (const item of dev.items) {
        // Assign close cosine scores so only constraint filtering (not score gap) can separate alternatives.
        const scores = new Map();
        const ruleMap = new Map(lib.readLessons({ status: 'approved' }).map(l => [l.meta.id, l]));
        for (const [id, doc] of ruleMap) {
          if (doc.project !== 'global' && doc.project !== item.project) continue;
          const isExpected = item.expected.includes(id);
          const isForbidden = item.forbidden.includes(id);
          scores.set(doc.file, isExpected ? 0.759 : isForbidden ? 0.737 : 0.70);
        }
        semantic.meaningScores = () => ({ state: 'ok', scores });

        const res = search(item.q, { project: item.project, limit: 3, minScore: 0.43 });
        const ids = res.hits.map(h => h.id);
        for (const bad of item.forbidden) {
          assert.equal(ids.includes(bad), false, `${item.id} (${item.kind}) leaked forbidden ${bad} in search: ${JSON.stringify(ids)}`);
        }
        for (const need of item.expectedAllEligible || []) {
          assert.ok(ids.includes(need), `${item.id} (${item.kind}) dropped compatible/expected ${need} in search: ${JSON.stringify(ids)}`);
        }
        if (item.expected.length && !item.expectedAllEligible) {
          assert.ok(item.expected.some(e => ids.includes(e)), `${item.id} (${item.kind}) missed expected ${JSON.stringify(item.expected)} in search: ${JSON.stringify(ids)}`);
        }

        const cwd = f.projectDir(item.project);
        const text = lookup('first-prompt', { cwd, prompt: item.q });
        for (const bad of item.forbidden) {
          const rule = ruleMap.get(bad).rule;
          assert.equal(text.includes(rule), false, `${item.id} (${item.kind}) leaked forbidden ${bad} in lookup output`);
        }
        if (item.expected.length) {
          assert.ok(item.expected.some(e => text.includes(ruleMap.get(e).rule)), `${item.id} (${item.kind}) missed expected rule in lookup output`);
        }
      }
    });
  } finally {
    semantic.meaningScores = origMeaning;
    f.cleanup();
  }
});

test('P01 real CLI hook in word mode blocks negated/branch alternatives and preserves generic and scoped rules', () => {
  const f = makeFixture({ semantic: { enabled: false } });
  const ruleById = new Map(dev.lessons.map(l => [l.id, l.rule]));
  try {
    for (const item of dev.items) {
      const cwd = f.projectDir(item.project);
      const proc = spawnSync(process.execPath, [path.join(ROOT, 'bin/zakera.cjs'), 'hook', 'user-prompt-submit', '--runtime=claude'], {
        cwd,
        input: JSON.stringify({ cwd, prompt: item.q, session_id: `p01-${item.id}` }),
        encoding: 'utf8',
        timeout: 15000,
        env: { PATH: process.env.PATH, HOME: f.home, ZAKERA_HOME: f.home, ZAKERA_LESSONS: f.lessonsDir, ZAKERA_ENGINE_SOCKET: path.join(f.home, 'offline.sock') },
      });
      assert.equal(proc.status, 0, `${item.id}: ${proc.stderr}`);
      const text = proc.stdout ? JSON.parse(proc.stdout).hookSpecificOutput.additionalContext : '';
      for (const bad of item.forbidden) {
        assert.equal(text.includes(ruleById.get(bad)), false, `${item.id} (${item.kind}) leaked forbidden ${bad} in CLI hook stdout`);
      }
    }
  } finally {
    f.cleanup();
  }
});

test('non-branch Arabic phrases and multi-branch rules do not trigger false constraint exclusions', () => {
  const f = makeFixture({ semantic: { enabled: true } });
  const origMeaning = semantic.meaningScores;
  try {
    const extraDir = path.join(f.lessonsDir, 'shop');
    const add = (id, rule) => {
      const meta = { type: 'lesson', id, project: 'shop', kind: 'decision', status: 'approved', confidence: 0.8, created: '2026-01-01' };
      fs.writeFileSync(path.join(extraDir, `${id}.md`), lib.serializeLesson(meta, `# ${rule}`));
    };
    add('M1', 'عند الدمج من فرع التجربة إلى الفرع الرئيسي شغّل اختبارات التكامل.');
    add('HOME', 'صور الصفحة الرئيسية تُضغط قبل الرفع.');
    add('TEST', 'اكتب اختبارًا قبل أي إصلاح.');

    f.withEnv(() => {
      const docs = lib.readLessons({ status: 'approved' });
      semantic.meaningScores = () => ({ state: 'ok', scores: new Map(docs.map(d => [d.file, 0.72])) });

      // Multi-branch rule stays eligible when only staging is negated because it also covers main.
      const m = search('مش فرع التجربة، إحنا بنراجع الفرع الرئيسي', { project: 'shop', limit: 10, minScore: 0.43 }).hits.map(h => h.id);
      assert.ok(m.includes('M1'), `multi-branch rule M1 should stay eligible: ${JSON.stringify(m)}`);
      assert.equal(m.includes('P10'), false, 'staging-only rule P10 must be excluded');
      assert.ok(m.includes('P10b'), 'main-only rule P10b must stay eligible');

      // "الصفحة الرئيسية" must not activate branch=main and exclude staging rule P10.
      const h = search('صور الصفحة الرئيسية من فرع التجربة تقيلة', { project: 'shop', limit: 10, minScore: 0.43 }).hits.map(h => h.id);
      assert.ok(h.includes('HOME'));
      assert.ok(h.includes('P10'));
      assert.equal(h.includes('P10b'), false);

      // Generic "اختبار" without "بيئة" must not activate env=staging and exclude production rule E1.
      const t = search('عايزين نعمل التعديل في بيئة الإنتاج قبل الاختبار', { project: 'shop', limit: 10, minScore: 0.43 }).hits.map(h => h.id);
      assert.ok(t.includes('E1'), `production rule E1 should stay eligible: ${JSON.stringify(t)}`);
      assert.equal(t.includes('E2'), false, 'test-environment rule E2 must be excluded');
    });
  } finally {
    semantic.meaningScores = origMeaning;
    f.cleanup();
  }
});

test('staging branch does not double-count as the staging environment in word-only search', () => {
  const f = makeFixture({ semantic: { enabled: false } });
  try {
    const shopDir = path.join(f.lessonsDir, 'shop');
    const add = (id, rule) => {
      const meta = { type: 'lesson', id, project: 'shop', kind: 'decision', status: 'approved', confidence: 0.8, created: '2026-01-01' };
      fs.writeFileSync(path.join(shopDir, `${id}.md`), lib.serializeLesson(meta, `# ${rule}`));
    };
    add('ENV_STAGE', 'Always keep debug logs enabled in staging.');
    add('ENV_PROD', 'Always require backup checks in production.');
    add('BR_STAGE', 'Do not deploy directly from the staging branch.');
    add('BR_MAIN', 'Allow deploy from the main branch with approval.');

    f.withEnv(() => {
      // Pure negated staging branch must not exclude rules about the staging environment.
      const negBranchOnly = search('Keep debug logs enabled, not staging branch', { project: 'shop', limit: 10 }).hits.map(h => h.id);
      assert.ok(negBranchOnly.includes('ENV_STAGE'), `negating staging branch must keep staging-env rule ENV_STAGE: ${JSON.stringify(negBranchOnly)}`);
      assert.equal(negBranchOnly.includes('BR_STAGE'), false, `negating staging branch must exclude staging-branch rule BR_STAGE: ${JSON.stringify(negBranchOnly)}`);

      // Independent branch negation and environment affirmation stay separate.
      const negBranchPosEnv = search('Not staging branch; check deploy rules and debug logs in staging environment', { project: 'shop', limit: 10 }).hits.map(h => h.id);
      assert.ok(negBranchPosEnv.includes('ENV_STAGE'), `expected ENV_STAGE: ${JSON.stringify(negBranchPosEnv)}`);
      assert.equal(negBranchPosEnv.includes('BR_STAGE'), false, `expected BR_STAGE excluded: ${JSON.stringify(negBranchPosEnv)}`);

      // Affirming staging branch alone must not create env=staging and exclude production-env rules.
      const branchOnly = search('Deploy from staging branch, verify backup checks', { project: 'shop', limit: 10 }).hits.map(h => h.id);
      assert.ok(branchOnly.includes('BR_STAGE'), `expected BR_STAGE: ${JSON.stringify(branchOnly)}`);
      assert.ok(branchOnly.includes('ENV_PROD'), `staging branch must not exclude ENV_PROD: ${JSON.stringify(branchOnly)}`);
      assert.equal(branchOnly.includes('BR_MAIN'), false, `expected BR_MAIN excluded: ${JSON.stringify(branchOnly)}`);

      // Affirming staging branch + production environment keeps ENV_PROD and BR_STAGE, excludes ENV_STAGE and BR_MAIN.
      const cross = search('Deploy from the staging branch to production with backup checks and debug logs', { project: 'shop', limit: 10 }).hits.map(h => h.id);
      assert.ok(cross.includes('ENV_PROD'), `expected ENV_PROD: ${JSON.stringify(cross)}`);
      assert.ok(cross.includes('BR_STAGE'), `expected BR_STAGE: ${JSON.stringify(cross)}`);
      assert.equal(cross.includes('ENV_STAGE'), false, `expected ENV_STAGE excluded: ${JSON.stringify(cross)}`);
      assert.equal(cross.includes('BR_MAIN'), false, `expected BR_MAIN excluded: ${JSON.stringify(cross)}`);

      // Genuine bare staging environment constraint still excludes production-only rules.
      const bareEnv = search('Check backup checks and debug logs in staging', { project: 'shop', limit: 10 }).hits.map(h => h.id);
      assert.ok(bareEnv.includes('ENV_STAGE'), `bare staging env query should match ENV_STAGE: ${JSON.stringify(bareEnv)}`);
      assert.equal(bareEnv.includes('ENV_PROD'), false, `bare staging env query should exclude ENV_PROD: ${JSON.stringify(bareEnv)}`);

      // Negating bare staging environment still excludes staging-env rules while keeping staging-branch rules.
      const negBareEnv = search('Check deploy debug logs, not staging', { project: 'shop', limit: 10 }).hits.map(h => h.id);
      assert.equal(negBareEnv.includes('ENV_STAGE'), false, `negating bare staging env must exclude ENV_STAGE: ${JSON.stringify(negBareEnv)}`);
      assert.ok(negBareEnv.includes('BR_STAGE'), `negating bare staging env must keep BR_STAGE: ${JSON.stringify(negBareEnv)}`);
    });
  } finally {
    f.cleanup();
  }
});
