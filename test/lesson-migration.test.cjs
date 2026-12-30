'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const terminal = require('../lib/terminal.cjs');
const { main } = require('../lib/lesson-migration.cjs');

const expiry = 'expires: "2999-01-01"  \r\n';
const original = '\uFEFF---\r\ntype: lesson\nid: L-old\r\nstatus: approved\r\ncustom: [a, b]\n' + expiry +
  '---\r\n\r\n# تذكّر  \nexpires: example\r\n';

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-migrate-'));
  const home = path.join(tmp, 'home');
  const root = path.join(tmp, 'external');
  const project = path.join(root, 'shop');
  const file = path.join(project, 'old.md');
  const backups = path.join(home, 'backups', 'lesson-migration');
  const env = process.env;
  process.env = { ...env, HOME: tmp, ZAKERA_HOME: home, ZAKERA_LESSONS: root };
  t.after(() => {
    process.env = env;
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  fs.mkdirSync(project, { recursive: true });
  fs.writeFileSync(file, original);
  t.mock.method(terminal, 'atTerminal', () => true);
  t.mock.method(terminal, 'confirmed', () => true);
  let output, error;
  t.mock.method(console, 'log', (line) => { output = JSON.parse(line); });
  t.mock.method(console, 'error', (line) => { error = line; });
  function run(code, ...args) {
    output = error = undefined;
    const status = main(['migrate', ...args]);
    assert.equal(status, code, error);
    return code ? error : output;
  }
  return { tmp, home, root, project, file, backups, run };
}

test('preview separates expired lessons, omits inactive and permanent ones, and writes nothing', (t) => {
  const { home, project, file, run } = fixture(t);
  for (const status of ['proposed', 'rejected', 'archived', 'superseded', 'deleted', 'expired']) {
    fs.writeFileSync(path.join(project, status + '.md'), original.replace('L-old', status).replace('approved', status));
    run(1, '--apply', status);
  }
  fs.writeFileSync(path.join(project, 'past.md'), original.replace('L-old', 'past').replace('2999', '2000'));
  fs.writeFileSync(path.join(project, 'permanent.md'), original.replace('L-old', 'permanent').replace(expiry, ''));
  const result = run(0);
  assert.deepEqual(result.eligible.map((item) => item.id), ['L-old']);
  assert.deepEqual(result.expired.map((item) => item.id).sort(), ['expired', 'past']);
  run(1, '--apply', 'past');
  run(64, '--apply', 'L-old', 'past');
  run(64, '--apply');
  assert.equal(terminal.confirmed.mock.callCount(), 0);
  assert.equal(fs.existsSync(home), false);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
});

test('apply and undo are idempotent, backed up privately and byte preserving in an external store', (t) => {
  const { root, file, backups, run } = fixture(t);
  terminal.confirmed.mock.mockImplementation((question) => {
    assert.match(question, /external.*old\.md/);
    assert.match(question, /2999-01-01/);
    assert.equal(fs.existsSync(path.join(root, '.zakera-write.lock')), false);
    return true;
  });
  const { backup_id } = run(0, '--apply', 'L-old');
  assert.equal(fs.readFileSync(file, 'utf8'), original.replace(expiry, ''));
  assert.equal(run(0, '--apply', 'L-old').action, 'unchanged');
  assert.deepEqual(fs.readdirSync(backups), [backup_id + '.json']);
  const copy = path.join(backups, backup_id + '.json');
  assert.equal(fs.statSync(backups).mode & 0o777, 0o700);
  assert.equal(fs.statSync(copy).mode & 0o777, 0o600);
  const record = JSON.parse(fs.readFileSync(copy));
  assert.equal(record.file, fs.realpathSync(file));
  assert.equal(record.before, original);
  run(0, '--undo', backup_id);
  assert.equal(run(0, '--undo', backup_id).action, 'unchanged');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  assert.equal(terminal.confirmed.mock.callCount(), 2);
});

test('requires a terminal and consent, and catches edits made during confirmation', (t) => {
  const { file, backups, run } = fixture(t);
  terminal.atTerminal.mock.mockImplementationOnce(() => false);
  run(77, '--apply', 'L-old');
  terminal.confirmed.mock.mockImplementationOnce(() => false);
  run(1, '--apply', 'L-old');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
  terminal.confirmed.mock.mockImplementationOnce(() => { fs.appendFileSync(file, 'edit'); return true; });
  run(1, '--apply', 'L-old');
  assert.equal(fs.existsSync(backups), false);
  assert.equal(fs.readFileSync(file, 'utf8'), original + 'edit');
});

test('a new approval superseding the selected lesson during confirmation blocks migration', (t) => {
  const { project, file, run } = fixture(t);
  terminal.confirmed.mock.mockImplementationOnce(() => {
    fs.writeFileSync(path.join(project, 'new.md'), original.replace('L-old', 'L-new')
      .replace(expiry, 'supersedes: L-old\napproved_at: 2026-01-01\n'));
    return true;
  });
  run(1, '--apply', 'L-old');
  assert.equal(fs.readFileSync(file, 'utf8'), original);
});

test('undo refuses a moved target, changed revision, invalid key or tampered backup', (t) => {
  const { file, backups, run } = fixture(t);
  const { backup_id } = run(0, '--apply', 'L-old');
  const copy = path.join(backups, backup_id + '.json');
  const moved = file + '.other.md';
  fs.renameSync(file, moved);
  run(1, '--undo', backup_id);
  fs.renameSync(moved, file);
  run(1, '--undo', '../' + backup_id);
  terminal.confirmed.mock.mockImplementationOnce(() => { fs.appendFileSync(file, 'edit'); return true; });
  run(1, '--undo', backup_id);
  run(1, '--undo', backup_id);
  assert.equal(fs.readFileSync(file, 'utf8'), original.replace(expiry, '') + 'edit');
  fs.writeFileSync(file, original.replace(expiry, ''));
  terminal.confirmed.mock.mockImplementationOnce(() => { fs.appendFileSync(copy, ' '); return true; });
  run(1, '--undo', backup_id);
  run(1, '--undo', backup_id);
  assert.equal(fs.readFileSync(file, 'utf8'), original.replace(expiry, ''));
});

test('links, duplicate ids and ambiguous front matter cannot redirect or corrupt migration', (t) => {
  const { tmp, home, root, file, run } = fixture(t);
  const other = path.join(tmp, 'other');
  fs.linkSync(file, other);
  run(1, '--apply', 'L-old');
  fs.unlinkSync(file);
  fs.symlinkSync(other, file);
  run(1, '--apply', 'L-old');
  assert.equal(fs.readFileSync(other, 'utf8'), original);
  fs.unlinkSync(file);
  fs.writeFileSync(file, original.replace(expiry, expiry + expiry));
  run(1, '--apply', 'L-old');
  fs.writeFileSync(file, original);
  fs.copyFileSync(file, file + '.md');
  run(1, '--apply', 'L-old');
  fs.unlinkSync(file + '.md');
  fs.mkdirSync(home);
  fs.symlinkSync(root, path.join(home, 'backups'));
  run(1, '--apply', 'L-old');
  assert.equal(fs.existsSync(path.join(root, 'lesson-migration')), false);
  assert.equal(fs.readFileSync(file, 'utf8'), original);
});
