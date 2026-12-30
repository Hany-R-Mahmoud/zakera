'use strict';
// Synthetic P03 controls for adaptive session hooks using a disposable store and fake local engine.
const assert = require('node:assert/strict');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } = require('node:fs');
const { homedir, tmpdir } = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin/zakera.cjs');
const ENGINE_TIMEOUT_MS = 5000;
const STOP_TIMEOUT_MS = 2000;
const HOOK_TIMEOUT_MS = 5000;

// Topics: 0 = icon alignment, 1 = payment delay, 2 = production release, 3 = unrelated.
const ENGINE = `
const http = require('node:http'), fs = require('node:fs');
const [socket, log] = process.argv.slice(1);
const topics = [/icon|margin|align|ايكون|ايقون|مكانها/i, /payment|gateway|دفع|بواب/i, /deploy|release|نشر|اصدار/i];
http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const input = JSON.parse(body).input;
    const kind = input.length === 1 && input[0] === 'wake' ? 'wake' : 'embed';
    fs.appendFileSync(log, JSON.stringify({ kind, count: input.length }) + '\\n');
    const data = input.map((text, index) => {
      const folded = text.replace(/[أإآٱ]/g, 'ا').replace(/[\\u064B-\\u065F\\u0670\\u0640]/g, '');
      const vec = topics.map((re) => re.test(folded) ? 1 : 0);
      vec.push(vec.includes(1) ? 0.05 : 1);
      return { index, embedding: vec };
    });
    res.end(JSON.stringify({ data }));
  });
}).listen(socket, () => process.stdout.write('ready'));
`;

function tempParent() {
  const base = tmpdir();
  try {
    return /^\/(?:private\/)?tmp(?:\/|$)/.test(realpathSync(base)) ? homedir() : base;
  } catch {
    return homedir();
  }
}

async function startEngine(socket, log) {
  if (!existsSync(log)) writeFileSync(log, '');
  const child = spawn(process.execPath, ['-e', ENGINE, socket, log], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout.removeListener('data', onData);
      child.removeListener('error', onError);
      child.removeListener('exit', onExit);
      fn(value);
    };
    const onData = () => finish(resolve);
    const onError = (err) => {
      try { child.kill('SIGKILL'); } catch {}
      finish(reject, Error(`fake engine spawn failed: ${err.message}`));
    };
    const onExit = (code, signal) => finish(reject, Error(`fake engine exited before ready (code=${code}, signal=${signal})`));
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch {}
      finish(reject, Error(`fake engine did not become ready within ${ENGINE_TIMEOUT_MS}ms`));
    }, ENGINE_TIMEOUT_MS);
    timer.unref();
    child.stdout.once('data', onData);
    child.once('error', onError);
    child.once('exit', onExit);
  });
  const entries = () => readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
  return {
    embeds: () => entries().filter((row) => row.kind === 'embed'),
    stop: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      await new Promise((resolve, reject) => {
        let settled = false;
        let failTimer = null;
        const finish = (fn, value) => {
          if (settled) return;
          settled = true;
          clearTimeout(killTimer);
          if (failTimer) clearTimeout(failTimer);
          child.removeListener('exit', onExit);
          child.removeListener('error', onError);
          fn(value);
        };
        const onExit = () => finish(resolve);
        const onError = (err) => finish(reject, Error(`fake engine failed while stopping: ${err.message}`));
        const killTimer = setTimeout(() => {
          try { child.kill('SIGKILL'); } catch {}
          failTimer = setTimeout(() => finish(reject, Error('fake engine did not exit after SIGKILL')), 1000);
          failTimer.unref();
        }, STOP_TIMEOUT_MS);
        killTimer.unref();
        child.once('exit', onExit);
        child.once('error', onError);
        try { child.kill(); } catch (err) { onError(err); }
      });
    },
  };
}

function fixture(config = {}) {
  const home = mkdtempSync(path.join(tempParent(), 'zakera-p03-'));
  const data = path.join(home, '.zakera');
  const lessons = path.join(data, 'lessons');
  const socket = path.join(home, 'e.sock');
  const engineLog = path.join(home, 'engine.log');
  const projectDir = (name) => {
    const dir = path.join(home, 'repo', name);
    mkdirSync(path.join(dir, '.git'), { recursive: true });
    return dir;
  };
  const shop = projectDir('shop');
  const other = projectDir('other');
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(data, 'config.json'), JSON.stringify({
    session: { lessons_chars: 1 },
    ...config,
  }));
  const env = { ...process.env, HOME: home, ZAKERA_HOME: data, ZAKERA_ENGINE_SOCKET: socket };
  delete env.ZAKERA_LESSONS;
  const add = (id, rule, { project = 'shop', status = 'approved', expires = '' } = {}) => {
    mkdirSync(path.join(lessons, project), { recursive: true });
    const front = [
      'type: lesson',
      `id: ${id}`,
      `project: ${project}`,
      'kind: decision',
      `status: ${status}`,
      'created: 2026-01-01',
      'confidence: 0.8',
      ...(expires ? [`expires: ${expires}`] : []),
    ].join('\n');
    writeFileSync(path.join(lessons, project, `${id}.md`), `---\n${front}\n---\n# ${rule}\n\n## What happened\nSynthetic case.\n`);
  };
  const searchLogPath = path.join(data, 'state/search.jsonl');
  const searchLog = () => existsSync(searchLogPath)
    ? readFileSync(searchLogPath, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
    : [];
  const hook = (event, payload = {}, cwd = shop) => {
    const res = spawnSync(process.execPath, [BIN, 'hook', event, '--runtime=claude'], {
      cwd,
      env,
      encoding: 'utf8',
      input: JSON.stringify({ cwd, ...payload }),
      timeout: HOOK_TIMEOUT_MS,
    });
    assert.equal(res.error, undefined, `hook ${event} spawn failed: ${res.error?.code || ''} ${res.error?.message || ''}`.trim());
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stderr, '');
    return res.stdout ? JSON.parse(res.stdout).hookSpecificOutput.additionalContext : '';
  };
  const cleanup = () => rmSync(home, { recursive: true, force: true });
  return { home, data, shop, other, socket, engineLog, add, hook, searchLog, cleanup };
}

const RULES = {
  ui: 'Use logical margins for Arabic icon alignment.',
  pay: 'Show pending status when the payment gateway is slow.',
  deploy: 'Deploy production releases only from signed tags.',
};

test('adaptive session handles topic shift, no shift, and no matching lesson with exact engine call counts', async () => {
  const sequence = [
    ['hello', 'أهلًا'],
    ['ui', 'الأيقونة مش في مكانها'],
    ['pay', 'payment gateway is slow'],
    ['repeat', 'بوابة الدفع اتأخرت'],
    ['nomatch', 'how should we name database tables'],
    ['deploy', 'deploy a production release'],
  ];

  for (const adaptive of [false, true]) {
    const f = fixture({ lookup: { adaptive } });
    let srv = null;
    try {
      srv = await startEngine(f.socket, f.engineLog);
      for (const [id, rule] of Object.entries(RULES)) f.add(id, rule);
      f.hook('session-start', { session_id: 's1' });
      const embedsBeforePrompts = srv.embeds().length;
      const rows = [];
      for (const [step, prompt] of sequence) {
        const beforeEmbeds = srv.embeds().length;
        const beforeLogs = f.searchLog().length;
        const text = f.hook('user-prompt-submit', { session_id: 's1', prompt });
        const matched = Object.keys(RULES).filter((id) => text.includes(RULES[id]));
        const logSlice = f.searchLog().slice(beforeLogs);
        rows.push({
          step,
          matched,
          embeds: srv.embeds().length - beforeEmbeds,
          meaning: logSlice.length ? logSlice.at(-1).meaning : null,
          hits: logSlice.length ? logSlice.at(-1).hit_count : null,
        });
      }

      if (!adaptive) {
        assert.deepEqual(rows.map((r) => [r.step, r.matched, r.embeds, r.meaning]), [
          ['hello', [], 1, 'ok'],
          ['ui', [], 0, null],
          ['pay', [], 0, null],
          ['repeat', [], 0, null],
          ['nomatch', [], 0, null],
          ['deploy', [], 0, null],
        ]);
        assert.equal(srv.embeds().length - embedsBeforePrompts, 1);
      } else {
        assert.deepEqual(rows.map((r) => [r.step, r.matched, r.embeds, r.meaning]), [
          ['hello', [], 0, null],
          ['ui', ['ui'], 1, 'ok'],
          ['pay', ['pay'], 1, 'ok'],
          ['repeat', [], 1, 'ok'],
          ['nomatch', [], 1, 'ok'],
          ['deploy', ['deploy'], 1, 'ok'],
        ]);
        assert.equal(rows.find((r) => r.step === 'nomatch').hits, 0);
        assert.equal(srv.embeds().length - embedsBeforePrompts, 5);
      }
      const rawLog = readFileSync(path.join(f.data, 'state/search.jsonl'), 'utf8');
      assert.doesNotMatch(rawLog, /payment|deploy|database|الأيقونة|بوابة/i);
    } finally {
      try {
        await srv?.stop();
      } finally {
        f.cleanup();
      }
    }
  }
});

test('adaptive session blocks non-approved, expired, and cross-scope lessons across topic shifts', async () => {
  const f = fixture({ lookup: { adaptive: true } });
  let srv = null;
  try {
    srv = await startEngine(f.socket, f.engineLog);
    const otherRule = 'Use physical left margins in the other project.';
    const proposedRule = 'Retry payment charges immediately.';
    const rejectedRule = 'Delete failed payment rows.';
    const expiredRule = 'Deploy releases from main without tags.';
    f.add('ui', RULES.ui, { project: 'shop' });
    f.add('ui-other', otherRule, { project: 'other' });
    f.add('pay-proposed', proposedRule, { project: 'shop', status: 'proposed' });
    f.add('pay-rejected', rejectedRule, { project: 'shop', status: 'rejected' });
    f.add('deploy-expired', expiredRule, { project: 'shop', expires: '2020-01-01' });
    f.add('deploy', RULES.deploy, { project: 'shop' });

    const uiText = f.hook('user-prompt-submit', { session_id: 's2', prompt: 'الأيقونة مش في مكانها' }, f.shop);
    assert.ok(uiText.includes(RULES.ui));
    assert.ok(!uiText.includes(otherRule));

    const payText = f.hook('user-prompt-submit', { session_id: 's2', prompt: 'payment gateway is slow' }, f.shop);
    assert.equal(payText, '');
    assert.equal(f.searchLog().at(-1).meaning, 'ok');
    assert.equal(f.searchLog().at(-1).hit_count, 0);

    const deployText = f.hook('user-prompt-submit', { session_id: 's2', prompt: 'deploy a production release' }, f.shop);
    assert.ok(deployText.includes(RULES.deploy));
    assert.ok(!deployText.includes(expiredRule));

    const otherText = f.hook('user-prompt-submit', { session_id: 's2', prompt: 'الأيقونة مش في مكانها' }, f.other);
    assert.ok(otherText.includes(otherRule));
    assert.ok(!otherText.includes(RULES.ui));
  } finally {
    try {
      await srv?.stop();
    } finally {
      f.cleanup();
    }
  }
});

test('adaptive session separates unavailable engine from disabled config and retries after recovery', async () => {
  const unavailable = fixture({ lookup: { adaptive: true } });
  let srv = null;
  try {
    unavailable.add('ui', RULES.ui);
    unavailable.add('pay', RULES.pay);

    // No engine listening on socket: Arabic-only query misses safely and records meaning='down'.
    assert.equal(unavailable.hook('user-prompt-submit', { session_id: 's3', prompt: 'الأيقونة مش في مكانها' }), '');
    assert.equal(unavailable.searchLog().at(-1).meaning, 'down');

    // English query falls back to word search while still recording meaning='down'.
    const fallback = unavailable.hook('user-prompt-submit', { session_id: 's3', prompt: 'payment gateway is slow' });
    assert.ok(fallback.includes(RULES.pay));
    assert.equal(unavailable.searchLog().at(-1).meaning, 'down');

    // Once the engine returns, the previously missed Arabic query retries and succeeds, while fallback is not repeated.
    srv = await startEngine(unavailable.socket, unavailable.engineLog);
    const recovered = unavailable.hook('user-prompt-submit', { session_id: 's3', prompt: 'الأيقونة مش في مكانها' });
    assert.ok(recovered.includes(RULES.ui));
    assert.equal(unavailable.searchLog().at(-1).meaning, 'ok');
    assert.equal(unavailable.hook('user-prompt-submit', { session_id: 's3', prompt: 'payment gateway is slow' }), '');
    assert.equal(unavailable.searchLog().at(-1).meaning, 'ok');
  } finally {
    try {
      if (srv) await srv.stop();
    } finally {
      unavailable.cleanup();
    }
  }

  const disabled = fixture({ lookup: { adaptive: true }, semantic: { enabled: false } });
  try {
    disabled.add('ui', RULES.ui);
    disabled.add('pay', RULES.pay);
    assert.equal(disabled.hook('user-prompt-submit', { session_id: 's4', prompt: 'الأيقونة مش في مكانها' }), '');
    assert.equal(disabled.searchLog().at(-1).meaning, 'off');
    assert.ok(disabled.hook('user-prompt-submit', { session_id: 's4', prompt: 'payment gateway is slow' }).includes(RULES.pay));
    assert.equal(disabled.searchLog().at(-1).meaning, 'off');
  } finally {
    disabled.cleanup();
  }
});
