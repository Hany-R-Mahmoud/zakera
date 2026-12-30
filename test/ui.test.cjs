'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');

function setupEnv(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-ui-')));
  const zakeraHome = path.join(home, '.zakera');
  const prev = { HOME: process.env.HOME, ZAKERA_HOME: process.env.ZAKERA_HOME, ZAKERA_LESSONS: process.env.ZAKERA_LESSONS, ZAKERA_ENGINE_SOCKET: process.env.ZAKERA_ENGINE_SOCKET };
  process.env.HOME = home;
  process.env.ZAKERA_HOME = zakeraHome;
  delete process.env.ZAKERA_LESSONS;
  process.env.ZAKERA_ENGINE_SOCKET = path.join(home, 'missing.sock');
  fs.mkdirSync(zakeraHome, { recursive: true });
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    fs.rmSync(home, { recursive: true, force: true });
  });
  return { home, zakeraHome };
}

function req(port, reqPath, opts = {}) {
  return new Promise((resolve, reject) => {
    const body = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    const headers = { Host: opts.host ?? `127.0.0.1:${port}`, ...(opts.headers || {}) };
    if (body !== undefined) {
      headers['Content-Type'] = headers['Content-Type'] || 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const r = http.request({ host: '127.0.0.1', port, path: reqPath, method: opts.method || 'GET', headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    r.on('error', reject);
    if (body !== undefined) r.write(body);
    r.end();
  });
}

test('UI enforces host, origin, token and CSP, serves no free-form paths, and exposes no direct approve/purge endpoints', async (t) => {
  setupEnv(t);
  // Clear cached modules that read HOME at load time.
  for (const mod of ['../lib/config.cjs', '../lib/connect.cjs', '../lib/skills.cjs', '../lib/ui.cjs']) delete require.cache[require.resolve(mod)];
  const ui = require('../lib/ui.cjs');
  let closed = false;
  const app = ui.createServer({ lang: 'ar', project: 'shop', onShutdown: () => { closed = true; } });
  const info = await app.start(0);
  t.after(() => new Promise((resolve) => app.server.close(() => resolve())));

  const shell = await req(info.port, '/');
  assert.equal(shell.status, 200);
  assert.match(shell.headers['content-security-policy'], /default-src 'none'/);
  assert.equal(shell.headers['x-content-type-options'], 'nosniff');
  assert.equal(shell.headers['referrer-policy'], 'no-referrer');
  assert.doesNotMatch(shell.text, /https?:\/\//);

  // Host header mismatch (DNS rebinding guard)
  assert.equal((await req(info.port, '/', { host: 'evil.example' })).status, 403);
  // Missing or wrong token
  assert.equal((await req(info.port, '/api/bootstrap')).status, 403);
  assert.equal((await req(info.port, '/api/bootstrap', { headers: { 'X-Zakera-Token': 'wrong' } })).status, 403);
  // Cross-site fetch metadata rejected
  assert.equal((await req(info.port, '/api/bootstrap', { headers: { 'X-Zakera-Token': app.token, 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  // Missing Origin on POST rejected
  assert.equal((await req(info.port, '/api/preview-redaction', {
    method: 'POST', headers: { 'X-Zakera-Token': app.token }, body: { rule: 'test rule text' },
  })).status, 403);
  // Wrong Origin on POST rejected
  assert.equal((await req(info.port, '/api/preview-redaction', {
    method: 'POST', headers: { 'X-Zakera-Token': app.token, Origin: 'http://evil.example' }, body: { rule: 'test rule text' },
  })).status, 403);
  // Arbitrary path rejected
  assert.equal((await req(info.port, '/etc/passwd')).status, 404);
  assert.equal((await req(info.port, '/api/lessons/approve', {
    method: 'POST', headers: { 'X-Zakera-Token': app.token, Origin: info.origin }, body: {},
  })).status, 404);
  assert.equal((await req(info.port, '/api/lessons/purge', {
    method: 'POST', headers: { 'X-Zakera-Token': app.token, Origin: info.origin }, body: {},
  })).status, 404);

  const shut = await req(info.port, '/api/shutdown', {
    method: 'POST', headers: { 'X-Zakera-Token': app.token, Origin: info.origin }, body: {},
  });
  assert.equal(shut.status, 200);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(closed, true);
});

test('UI journey: empty state, Egyptian proposal, redaction, search with model stopped, scope isolation, edit conflict keeps draft, pending check detects cancellation', async (t) => {
  const { home, zakeraHome } = setupEnv(t);
  for (const mod of ['../lib/config.cjs', '../lib/connect.cjs', '../lib/skills.cjs', '../lib/ui.cjs']) delete require.cache[require.resolve(mod)];
  fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
  const ui = require('../lib/ui.cjs');
  const cli = require('../lib/lesson-cli.cjs');
  const app = ui.createServer({ lang: 'ar', project: 'shop' });
  const info = await app.start(0);
  t.after(() => new Promise((resolve) => app.server.close(() => resolve())));
  const auth = { 'X-Zakera-Token': app.token };
  const postAuth = { ...auth, Origin: info.origin };

  // Empty store + read-only health/tools/data never create index.sqlite or project registry files
  const empty = await req(info.port, '/api/lessons?scope=shop&includeGlobal=0', { headers: auth });
  assert.equal(empty.status, 200);
  assert.equal(empty.json.emptyStore, true);
  const health = await req(info.port, '/api/health?scope=shop', { headers: auth });
  assert.equal(health.status, 200);
  assert.equal(health.json.semantic.mode, 'model_missing');
  assert.equal(health.json.index.exists, false);
  const tools = await req(info.port, '/api/tools', { headers: auth });
  assert.equal(tools.status, 200);
  const codex = tools.json.agents.find((a) => a.name === 'codex');
  assert.equal(codex.state, 'not_connected');
  assert.equal(codex.skills.find(s => s.intent === 'memory-ui').state, 'not_installed');
  const data = await req(info.port, '/api/data?scope=shop', { headers: auth });
  assert.equal(data.status, 200);
  assert.equal(fs.existsSync(path.join(zakeraHome, 'state/index.sqlite')), false);
  assert.equal(fs.existsSync(path.join(zakeraHome, 'projects')), false);

  // Redaction preview detects secrets and strips emails
  const preview = await req(info.port, '/api/preview-redaction', {
    method: 'POST', headers: postAuth, body: { rule: 'Contact dev@example.com for timeout 30 seconds' },
  });
  assert.equal(preview.status, 200);
  assert.match(preview.json.preview.rule, /\[REDACTED\]/);
  const unsafe = await req(info.port, '/api/preview-redaction', {
    method: 'POST', headers: postAuth, body: { rule: 'api_key = "unterminated secret' },
  });
  assert.equal(unsafe.json.blocked, true);

  // Propose Egyptian lesson in shop + another lesson in other-project
  const proposed = await req(info.port, '/api/lessons/propose', {
    method: 'POST', headers: postAuth,
    body: { scope: 'shop', kind: 'decision', rule: 'خلي مهلة الدفع 30 ثانية في الإنتاج payment timeout', what_happened: 'Requests timed out during peak.' },
  });
  assert.equal(proposed.status, 200);
  assert.equal(proposed.json.status, 'pending');
  assert.equal(proposed.json.lesson.status, 'proposed');
  assert.match(proposed.json.terminalCommand, /^zakera lesson approve L-/);
  const idV1 = proposed.json.lesson.id;
  const revV1 = proposed.json.lesson.revision;

  // Pending check before approval reports still_pending (cancelled / not run)
  const stillPending = await req(info.port, `/api/pending-check?kind=approve&scope=shop&id=${idV1}&expectedRevision=${revV1}&expectedStatus=proposed`, { headers: auth });
  assert.equal(stillPending.json.outcome, 'still_pending');

  // Approve via CLI contract (simulating human Terminal step)
  assert.ok(cli.setStatus(idV1, 'approved'));
  const confirmed = await req(info.port, `/api/pending-check?kind=approve&scope=shop&id=${idV1}&expectedRevision=${revV1}&expectedStatus=proposed`, { headers: auth });
  assert.equal(confirmed.json.outcome, 'confirmed');
  const revV1Approved = confirmed.json.lesson.revision;

  // Another project lesson must not leak into shop
  const other = cli.proposeOne({ project: 'other', kind: 'fix', rule: 'Only for other project payment timeout secret rule' });
  assert.ok(cli.setStatus(other.proposed.id, 'approved'));
  const searchShop = await req(info.port, '/api/lessons?scope=shop&includeGlobal=0&q=payment+timeout', { headers: auth });
  assert.equal(searchShop.status, 200);
  assert.equal(searchShop.json.meaning, 'down');
  assert.equal(searchShop.json.lessons.length, 1);
  assert.equal(searchShop.json.lessons[0].id, idV1);
  assert.equal(searchShop.json.lessons[0].language, null);
  assert.equal(searchShop.json.lessons[0].match.method, 'words');

  // Edit lesson (30 -> 90), keeping v1 active; stale revision returns 409 conflict
  const editConflict = await req(info.port, '/api/lessons/edit', {
    method: 'POST', headers: postAuth,
    body: { scope: 'shop', id: idV1, expectedRevision: 'stale-revision', rule: 'خلي مهلة الدفع 90 ثانية في الإنتاج payment timeout' },
  });
  assert.equal(editConflict.status, 409);
  assert.equal(editConflict.json.status, 'conflict');

  const edited = await req(info.port, '/api/lessons/edit', {
    method: 'POST', headers: postAuth,
    body: { scope: 'shop', id: idV1, expectedRevision: revV1Approved, rule: 'خلي مهلة الدفع 90 ثانية في الإنتاج payment timeout' },
  });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.status, 'pending');
  const idV2 = edited.json.lesson.id;
  assert.ok(cli.setStatus(idV2, 'approved'));

  const detail = await req(info.port, `/api/lesson?scope=shop&id=${idV2}`, { headers: auth });
  assert.equal(detail.status, 200);
  assert.equal(detail.json.history.length, 2);
  assert.equal(detail.json.history[0].id, idV1);
  assert.equal(detail.json.history[1].id, idV2);

  // Cross-scope detail request fails closed
  const cross = await req(info.port, `/api/lesson?scope=other&id=${idV2}`, { headers: auth });
  assert.equal(cross.status, 404);

  // Review inbox is read-only and reports unavailable semantic scan when model is missing
  const review = await req(info.port, '/api/review?scope=shop&semantic=1', { headers: auth });
  assert.equal(review.status, 200);
  assert.equal(review.json.semantic, 'unavailable');

  const dir = path.join(zakeraHome, 'lessons', 'shop');
  const lock = path.join(dir, '..', '.zakera-write.lock');
  fs.writeFileSync(lock, 'other writer');
  const busy = await req(info.port, '/api/lessons/propose', {
    method: 'POST', headers: postAuth, body: { scope: 'shop', rule: 'Keep the invoice total in piastres.' },
  });
  assert.equal(busy.status, 409);
  assert.equal(busy.json.failure, 'STORE_BUSY');
  assert.equal(fs.readFileSync(lock, 'utf8'), 'other writer');
  fs.unlinkSync(lock);

  for (const id of ['legacy-1', 'legacy name', '--flag']) {
    const file = path.join(dir, 'legacy.md');
    fs.writeFileSync(file, `---\ntype: lesson\nid: ${id}\nproject: shop\nstatus: proposed\nexpires: 2020-01-01\n---\n# Keep the invoice total in piastres.\n`);
    const detail = await req(info.port, `/api/lesson?scope=shop&id=${encodeURIComponent(id)}`, { headers: auth });
    const inbox = await req(info.port, '/api/review?scope=shop', { headers: auth });
    const candidate = inbox.json.candidates.find(c => c.sources[0].id === id);
    assert.equal(candidate.sources[0].lesson_status, 'expired');
    for (const view of [detail.json, candidate]) {
      if (id === 'legacy-1') assert.equal(view.terminalCommands.reject, `zakera review --candidate ${candidate.key} --project shop`);
      else assert.deepEqual(view.terminalCommands, {});
    }
    fs.unlinkSync(file);
  }

  // Backup creation works and appears in /api/data
  const bk = await req(info.port, '/api/data/backup', { method: 'POST', headers: postAuth, body: {} });
  assert.equal(bk.status, 200);
  assert.ok(bk.json.backup);
  const dataAfter = await req(info.port, '/api/data?scope=shop', { headers: auth });
  assert.equal(dataAfter.json.backups.backups.length, 1);

  // CLI help lists ui command and --help works cleanly
  const help = spawnSync(process.execPath, [path.join(__dirname, '../bin/zakera.cjs'), 'ui', '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /loopback/);

  // Packaging includes ui/ in install.sh and release archive
  assert.match(fs.readFileSync(path.join(__dirname, '../install.sh'), 'utf8'), /"\$here\/ui"/);
  assert.match(fs.readFileSync(path.join(__dirname, '../.github/workflows/checks.yml'), 'utf8'), /\bui\b/);
});
