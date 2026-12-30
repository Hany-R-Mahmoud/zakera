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

test('clean is read-only, scoped, and respects deferrals and source changes', t => {
  const {run} = fixture(t);
  const root = process.env.ZAKERA_LESSONS;
  function add(id, rule, fields = {}, project = 'shop') {
    const dir = path.join(root,project);
    fs.mkdirSync(dir,{recursive:true});
    const file = path.join(dir,id+'.md');
    fs.writeFileSync(file,lib.serializeLesson({type:'lesson',project,id,status:'approved',kind:'decision',...fields},'# '+rule));
    return file;
  }
  add('one','Keep audit logs for 30 days.',{source:'manual'});
  add('two','Keep audit logs for 90 days.');
  add('three','Do not keep audit logs for 30 days.');
  add('pinned','Pin the compiler version.',{created:'2000-01-01',pinned:true});
  add('copy','Keep audit logs for 30 days.');
  add('local','Check inventory before checkout.',{review_after:'2000-01-01'});
  add('foreign','Keep audit logs for 30 days.',{},'other');
  add('shared','Keep audit logs for 30 days.',{},'global');
  add('bad','Missing my identifier',{id:''});
  const proposal = add('pending','Ask before issuing refunds.',{status:'proposed'});
  const snapshot = () => fs.readdirSync(process.env.ZAKERA_HOME,{recursive:true}).sort().map(name => {
    const file = path.join(process.env.ZAKERA_HOME,name);
    return [name,fs.statSync(file).isFile() && fs.readFileSync(file,'utf8')];
  });
  const before = snapshot();
  const preview = run('clean','--json');
  assert.deepEqual(run('clean','--dry-run','--json'),preview);
  assert.deepEqual(snapshot(),before);
  assert.equal(preview.semantic,'disabled');
  assert.equal(preview.counts.approved,6);
  const find = kind => preview.candidates.find(c=>c.kind===kind);
  assert.ok(find('incomplete').reason);
  assert.equal(find('duplicate').active_affected,2);
  assert.ok(preview.candidates.every(c=>c.sources.every(s=>!['pinned','foreign','shared'].includes(s.id))));
  assert.ok(preview.candidates.some(c=>c.kind==='conflict' && c.sources.some(s=>s.negated)));
  assert.ok(preview.candidates.some(c=>c.kind==='conflict' && c.sources.some(s=>s.numbers.includes('90'))));
  const defer = (...args)=>run('review','--candidate',find('proposal').key,'--defer',...args);
  assert.equal(defer('2099-02-31').status,'refused');
  assert.equal(defer('2099-01-01').status,'success');
  assert.deepEqual(run('review','--json').lessons,[]);
  assert.equal(run('review','--candidate',find('due').key,'--ignore').status,'success');
  assert.ok(run('review','--due').candidates.every(c=>!['due','proposal'].includes(c.kind)));
  fs.appendFileSync(proposal,'\nChanged by owner.');
  assert.equal(run('review','--json').lessons.length,1);
});

test('a stale merge cannot replace either source and a reviewed merge publishes both edges together', t => {
  const {run,answer} = fixture(t);
  const a = run('remember','Keep audit logs for 30 days.', '--approve');
  const b = run('remember','Keep audit logs for 90 days.', '--approve');
  const pair = () => run('clean').candidates.find(c=>c.kind==='conflict');
  const merge = (key,rule) => run('review','--candidate',key,'--merge',rule);
  const original = pair().key;
  const pending = merge(original,'Keep audit logs for 60 days.');
  assert.equal(pending.status,'pending');
  assert.equal(merge(original,'Keep audit logs for 60 days.').status,'conflict');
  assert.equal(run('list').lessons.length,2);
  assert.equal(pair(),undefined);
  answer.mock.mockImplementationOnce(question => {
    assert.match(question,/Active rules affected: 2/);
    fs.appendFileSync(lib.readLessons().find(l=>l.meta.id===b.id).file,'\nOwner note');
    return 'yes';
  });
  assert.equal(run('review').status,'conflict');
  assert.equal(run('list').lessons.length,2);
  answer.mock.mockImplementationOnce(()=>'no');
  run('review');
  const merged = merge(pair().key,'Keep audit logs for 45 days.');
  const inbox = run('review','--due','--json');
  const candidate = inbox.candidates.find(c=>c.kind==='merge');
  assert.equal(candidate.originals.length,2);
  assert.equal(candidate.disk_bytes_freed,0);
  assert.equal(run('review','--candidate',candidate.key).lesson_status,'approved');
  assert.deepEqual(run('recall','audit logs').lessons.map(l=>l.id),[merged.id]);
  assert.equal(run('clean').counts.superseded,2);
  assert.equal(run('clean').candidates.length,0);
  assert.deepEqual(new Set(run('history',merged.id).lessons.map(l=>l.id)),new Set([a.id,b.id,pending.id,merged.id]));
  assert.equal(run('lesson','revert',merged.id,'--version','1').status,'conflict');
  assert.equal(run('lesson','revert',merged.id,'--version','1','--from',b.id).status,'pending');
  assert.equal(run('list').lessons[0].id,merged.id);
});

test('a duplicate merge can retain the wording and cannot cross scopes', t => {
  const {run} = fixture(t);
  const rule = 'Keep a receipt for each refund.';
  const original = run('remember',rule,'--approve');
  const file = lib.readLessons()[0].file;
  fs.writeFileSync(path.join(path.dirname(file),'second.md'),fs.readFileSync(file,'utf8').replace(original.id,'second'));
  const {key} = run('clean').candidates.find(c=>c.kind==='duplicate');
  assert.equal(manage.execute(['review','--global','--candidate',key,'--merge',rule]).status,'conflict');
  assert.equal(run('review','--candidate',key,'--merge',rule).status,'pending');
  run('review');
  assert.equal(run('list').lessons.length,1);
  assert.equal(run('clean').counts.superseded,2);
});

test('skills pass Arabic rules as data, recall in English and keep forgetting human-only', t => {
  const { confirm } = fixture(t);
  function skill(intent,input,code=0) {
    const result = spawnSync(process.execPath,[path.join(__dirname,'../bin/zakera.cjs'),'skill',intent],{
      input:JSON.stringify(input), encoding:'utf8',
    });
    assert.equal(result.status,code,result.stderr + result.stdout);
    return JSON.parse(result.stdout);
  }
  const scope = 'global';
  const rule = 'استخدم pnpm بدل npm في كل مشاريعي';
  const proposal = skill('remember',{scope,text:rule});
  assert.equal(proposal.lesson_status,'proposed');
  assert.equal(skill('recall',{scope,text:'Which pnpm package manager?'}).lessons.length,0);
  assert.equal(skill('memory-review',{scope}).candidates[0].sources[0].id,proposal.id);
  assert.equal(manage.execute(['review','--global']).status,'success');
  assert.equal(skill('recall',{scope,text:'Which pnpm package manager?'}).lessons[0].rule,rule);
  assert.equal(skill('forget',{scope,id:proposal.id}).lesson_status,'approved');
  assert.equal(skill('forget',{scope,id:proposal.id,confirm:true},2).status,'refused');
  confirm.mock.mockImplementationOnce(() => false);
  assert.equal(manage.execute(['forget',proposal.id,'--global']).status,'cancelled');
  assert.equal(skill('remember',{scope,text:'--approve'},2).status,'refused');
  assert.equal(skill('memory-clean',{scope}).status,'success');
  assert.equal(skill('memory',{scope,id:proposal.id}).lesson_status,'approved');
});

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

test('restore refuses a stale preview without offering recovery or touching the index', t => {
  const { run, confirm } = fixture(t);
  run('remember', 'Store prices in cents', '--approve');
  const { backup } = run('backup');
  const dir = path.join(process.env.ZAKERA_HOME, 'backups', 'memory');
  const index = path.join(process.env.ZAKERA_HOME, 'state', 'index.sqlite');
  fs.mkdirSync(path.dirname(index), { recursive: true });
  fs.writeFileSync(index, 'unchanged');
  const files = fs.readdirSync(dir);
  const revisions = () => lib.readLessons().map(l => [l.file, l.revision]);
  const lock = path.join(process.env.ZAKERA_LESSONS, '.zakera-write.lock');
  for (const change of [
    () => run('remember', 'Do not share private receipts'),
    () => fs.appendFileSync(lib.readLessons()[0].file, '\n'),
    () => fs.unlinkSync(lib.readLessons()[0].file),
    () => fs.writeFileSync(lock, 'other writer'),
    () => false,
  ]) {
    let expected, cancelled;
    confirm.mock.mockImplementationOnce(() => {
      cancelled = change() === false;
      expected = revisions();
      return !cancelled;
    });
    const result = run('restore', backup);
    assert.equal(result.status, cancelled ? 'cancelled' : 'conflict');
    assert.equal(result.recovery, undefined);
    assert.deepEqual(revisions(), expected);
    assert.deepEqual(fs.readdirSync(dir), files);
    assert.equal(fs.readFileSync(index, 'utf8'), 'unchanged');
    if (fs.existsSync(lock)) fs.unlinkSync(lock);
  }
});

test('restore compensates every changed file even if one rollback fails', t => {
  const { run } = fixture(t);
  for (const rule of ['Store prices in cents', 'Keep receipts private', 'Archive old invoices']) run('remember', rule);
  const { backup } = run('backup');
  const files = lib.readLessons().map(l => l.file);
  const original = files.map(file => fs.readFileSync(file, 'utf8'));
  const current = original.map(text => text + '\nUpdated\n');
  const rename = fs.renameSync;
  for (const partial of [false, true]) {
    files.forEach((file, i) => fs.writeFileSync(file, current[i]));
    let writes = 0;
    const fault = t.mock.method(fs, 'renameSync', (from, to) => {
      if (++writes === 3 || (partial && writes === 4)) throw Object.assign(Error('private path'), { code: 'ENOSPC' });
      rename(from, to);
    });
    const result = run('restore', backup);
    fault.mock.restore();
    assert.equal(result.status, 'refused');
    assert.equal(result.rollback, partial ? 'incomplete' : 'complete');
    assert.equal(result.failure, 'ENOSPC');
    assert.deepEqual(result.rollback_errors, partial ? ['ENOSPC'] : []);
    assert.doesNotMatch(JSON.stringify(result), /private path/);
    assert.deepEqual(files.map(file => fs.readFileSync(file, 'utf8')), [current[0], partial ? original[1] : current[1], current[2]]);
    assert.equal(run('restore', result.recovery).status, 'success');
    assert.deepEqual(files.map(file => fs.readFileSync(file, 'utf8')), current);
    assert.deepEqual(fs.readdirSync(path.dirname(files[0])).sort(), files.map(f => path.basename(f)).sort());
  }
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
  assert.equal(fs.existsSync(path.join(process.env.ZAKERA_HOME, 'backups')), false);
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
