'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const terminal = require('../lib/terminal.cjs');
const lib = require('../lib/lessons.cjs');
const manage = require('../lib/manage.cjs');

function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-manage-'));
  const env = process.env;
  function home(name) {
    const dir = path.join(tmp, name);
    fs.mkdirSync(dir, { recursive: true });
    process.env = { ...env, HOME: dir, ZAKERA_HOME: dir, ZAKERA_LESSONS: path.join(dir, 'lessons') };
    fs.writeFileSync(path.join(dir, 'config.json'), '{"semantic":{"enabled":false}}');
  }
  home('first');
  t.after(() => { process.env = env; fs.rmSync(tmp, { recursive: true, force: true }); });
  t.mock.method(terminal, 'atTerminal', () => true);
  const confirm = t.mock.method(terminal, 'confirmed', () => true);
  const answer = t.mock.method(terminal, 'answer', () => 'yes');
  function run(...args) {
    const nested = args[0] === 'lesson';
    if (nested) args.shift();
    if (nested || !['restore','backup'].includes(args[0])) args.push('--project', 'shop');
    return manage.execute(args, nested);
  }
  return { tmp, home, confirm, answer, run };
}

test('CLI aliases agree and JSON never answers a confirmation', t => {
  fixture(t);
  function cli(code, ...args) {
    const result = spawnSync(process.execPath, [path.join(__dirname,'../bin/zakera.cjs'), ...args, '--global', '--json'], { encoding: 'utf8' });
    assert.equal(result.status, code, result.stderr + result.stdout);
    return JSON.parse(result.stdout);
  }
  const proposal = cli(0, 'remember', 'Store prices in cents', '--approve');
  assert.equal(proposal.status, 'pending');
  assert.deepEqual(cli(0,'show',proposal.id), cli(0,'lesson','show',proposal.id));
  assert.equal(cli(4,'show','L-missing').status, 'not_found');
  assert.equal(cli(2,'forget',proposal.id).status, 'refused');
});

test('review, reject edit, pin, archive, trash and purge stay scoped', t => {
  const { run, answer, confirm } = fixture(t);
  t.mock.method(lib, 'resolveProject', () => ({ project: 'shop', source: 'folder' }));
  const session = () => require('../lib/session.cjs').build(process.cwd()).text;
  const rule = 'خزّن الأسعار بالقروش';
  const other = manage.execute(['remember', rule, '--project', 'other', '--approve']);
  assert.equal(run('forget', other.id).status, 'not_found');
  const { id, status } = run('remember', rule, '--approve', '--json');
  assert.equal(status, 'pending');
  assert.equal(run('recall', 'الأسعار').lessons.length, 0);
  assert.equal(run('review').status, 'success');
  assert.equal(run('recall', 'الأسعار').lessons[0].id, id);
  assert.deepEqual(run('show', id), run('lesson','show', id));
  assert.equal(run('edit', id, 'خزّن الأسعار بالجنيه').previous_rule, rule);
  answer.mock.mockImplementationOnce(() => 'no');
  run('review');
  assert.equal(run('lesson','pin', id).pinned, true);
  assert.ok(session().includes(rule));
  assert.equal(run('lesson','unpin', id).pinned, false);
  assert.equal(run('lesson','archive', id).lesson_status, 'archived');
  assert.equal(run('lesson','restore', id).lesson_status, 'approved');
  confirm.mock.mockImplementationOnce(() => false);
  assert.equal(run('forget', id).status, 'cancelled');
  assert.equal(run('forget', id, '--json').status, 'refused');
  assert.equal(run('forget', id).lesson_status, 'deleted');
  assert.equal(run('show', id).status, 'not_found');
  assert.equal(run('lesson','restore', id).lesson_status, 'archived');
  assert.ok(!session().includes(rule));
  assert.equal(run('list').lessons.length, 0);
  run('forget', id);
  const index = require('../lib/semantic.cjs').indexFile();
  fs.mkdirSync(path.dirname(index), { recursive: true });
  fs.writeFileSync(index, 'stale');
  assert.equal(run('lesson','purge', id).status, 'success');
  assert.equal(fs.existsSync(index), false);
  assert.equal(run('list','--status','deleted').lessons.length, 0);
  assert.equal(manage.execute(['show', other.id, '--project', 'other']).lesson_status, 'approved');
});

test('revert proposes a new version, stale confirmation fails and purge never revives the old rule', t => {
  const { run, answer } = fixture(t);
  const first = run('remember','Store money in cents', '--approve');
  const second = run('lesson','edit', first.id, 'Store money in mills');
  run('review');
  const revert = run('lesson','revert', second.id, '--version','1');
  assert.equal(revert.version, 3);
  assert.equal(run('list').lessons[0].id, second.id);
  assert.deepEqual(run('history', second.id), run('lesson','history', second.id));
  answer.mock.mockImplementationOnce(() => {
    fs.appendFileSync(lib.readLessons().find(l => l.meta.id === second.id).file, '\n');
    return 'yes';
  });
  assert.equal(run('review').status, 'conflict');
  run('forget', second.id);
  run('lesson','purge', second.id);
  assert.equal(run('list').lessons.length, 0);
});

test('private recovery, cross-home import, hostile links and duplicate imports', t => {
  const { run, tmp, home } = fixture(t);
  const original = run('remember','Store prices in cents', '--approve');
  const dir = path.join(tmp, 'export');
  assert.equal(run('export', dir).count, 1);
  const { backup } = run('backup');
  run('forget', original.id);
  const restored = run('restore', backup);
  assert.ok(restored.recovery);
  assert.deepEqual(run('list').lessons.map(l => [l.scope, l.lesson_status, l.rule]), [['shop','approved',original.rule]]);
  assert.equal(run('show', original.id).rule, original.rule);
  assert.equal(run('restore', restored.recovery).status, 'success');
  assert.equal(run('list').lessons.length, 0);
  const saved = path.join(process.env.ZAKERA_HOME, 'backups', 'memory', backup + '.json');
  fs.writeFileSync(saved, fs.readFileSync(saved, 'utf8').replace('cents', 'dollars'));
  assert.equal(run('restore', backup).status, 'refused');
  home('second');
  assert.equal(run('restore', backup).status, 'not_found');
  const file = path.join(dir, '0.md');
  fs.writeFileSync(file, fs.readFileSync(file,'utf8').replace('proposed','approved'));
  fs.symlinkSync(file, path.join(dir,'unsafe.md'));
  assert.equal(run('import', dir).status, 'refused');
  fs.unlinkSync(path.join(dir,'unsafe.md'));
  assert.equal(run('import', dir).status, 'pending');
  assert.equal(run('import', dir).skipped, 1);
  assert.equal(run('list').lessons.length, 0);
  assert.equal(run('review','--json').lessons[0].rule, original.rule);
});
