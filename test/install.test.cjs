const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-install-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const bin = path.join(home, '.local/bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  const data = path.join(home, "Zakera's files");
  const env = { HOME: home, ZAKERA_HOME: data, PATH: bin + ':/usr/bin:/bin' };
  const run = (script, ...args) => spawnSync('/bin/sh', [path.join(__dirname, '..', script), ...args],
    { env, encoding: 'utf8', input: '', timeout: 15000 });
  return { home, bin, data, env, run, install: () => run('install.sh', '--yes', '--no-connect', '--no-engine') };
}

test('shared or linked installation folders stay untouched', { skip: process.platform !== 'darwin' }, (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.data, 'app'), { recursive: true });
  const keep = path.join(f.data, 'app/keep');
  fs.writeFileSync(keep, 'untouched');
  assert.match(f.install().stderr, /empty folder/);
  assert.match(f.run('uninstall.sh').stderr, /marker/);
  f.env.ZAKERA_HOME = path.join(f.home, 'link');
  fs.symlinkSync(f.data, f.env.ZAKERA_HOME);
  assert.notEqual(f.install().status, 0);
  assert.notEqual(f.run('uninstall.sh').status, 0);
  assert.equal(fs.readFileSync(keep, 'utf8'), 'untouched');
});

test('install, upgrade and uninstall preserve lessons, backups and unrelated files', { skip: process.platform !== 'darwin' }, (t) => {
  const f = fixture(t);
  const ok = (result) => assert.equal(result.status, 0, result.stderr || result.error?.message);
  ok(f.install());
  const { ZAKERA_HOME, ...launcherEnv } = f.env;
  const doctor = spawnSync(path.join(f.bin, 'zakera'), ['doctor'], { env: launcherEnv, encoding: 'utf8' });
  ok(doctor);
  assert.match(doctor.stdout, /Zakera's files\/config\.json/);
  const appMarker = path.join(f.data, 'app/.zakera-app');
  fs.unlinkSync(appMarker);
  assert.match(f.install().stderr, /unmarked app/);
  assert.match(f.run('uninstall.sh').stderr, /unmarked app/);
  fs.writeFileSync(appMarker, '');
  const files = ['lessons/global/keep.md', 'bin/other', 'state/other', 'engine/other', 'app.new/keep'];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(f.data, file)), { recursive: true });
    fs.writeFileSync(path.join(f.data, file), 'keep');
  }
  ok(f.install());
  fs.unlinkSync(path.join(f.data, '.zakera-install'));
  fs.writeFileSync(path.join(f.data, 'bin/zakera'), '#!/bin/sh\nexec "$node" "' + f.data + '/app/bin/zakera.cjs" "$@"\n');
  ok(f.install());
  assert.equal(fs.readdirSync(path.join(f.data, 'backups')).length, 1);
  ok(f.run('uninstall.sh'));
  assert.equal(fs.existsSync(path.join(f.data, 'app')), false);
  for (const file of files) assert.equal(fs.readFileSync(path.join(f.data, file), 'utf8'), 'keep');
});

test('manual engine respects its socket override and never removes regular files', (t) => {
  const f = fixture(t);
  const engine = path.join(f.home, 'engine');
  fs.mkdirSync(path.join(engine, 'models'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../engine/start.sh'), path.join(engine, 'start.sh'));
  fs.writeFileSync(path.join(engine, 'models/fake.gguf'), '');
  const socket = path.join(f.home, 'custom.sock');
  Object.assign(f.env, { ZAKERA_ENGINE_BIN: '/bin/echo', ZAKERA_MODEL: 'fake', ZAKERA_ENGINE_SOCKET: socket });
  const start = () => spawnSync('/bin/sh', [path.join(engine, 'start.sh')], { env: f.env, encoding: 'utf8' });
  assert.ok(start().stdout.includes('--host ' + socket + ' '));
  fs.writeFileSync(socket, 'keep');
  assert.notEqual(start().status, 0);
  assert.equal(fs.readFileSync(socket, 'utf8'), 'keep');
});
