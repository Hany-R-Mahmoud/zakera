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
  require('../lib/lesson-write.cjs').locked(() => {
    assert.equal(cli(3,'remember','Keep shipments private').status,'conflict');
  });
  assert.equal(cli(0,'remember','Keep shipments private').status,'pending');
});

test('two installations reviewing the same proposal can publish only one decision', t => {
  const { run, answer, tmp } = fixture(t);
  const { id } = run('remember','Review shipment totals before billing');
  const other = path.join(tmp,'other');
  fs.mkdirSync(other);
  // Pause the first reviewer after preview. Let a second installation finish first.
  answer.mock.mockImplementationOnce(() => {
    const child = spawnSync(process.execPath, ['-e', `
      const terminal = require('./lib/terminal.cjs');
      terminal.atTerminal = () => true;
      terminal.answer = () => 'yes';
      process.exitCode = require('./lib/manage.cjs').main(['review','--project','shop']);
    `], { cwd: path.join(__dirname,'..'), env: { ...process.env, HOME: other, ZAKERA_HOME: other } });
    assert.equal(child.status, 0);
    return 'yes';
  });
  assert.equal(run('review').status,'conflict');
  assert.deepEqual(run('list').lessons.map(l=>l.id),[id]);
});

test('a stopped proposal batch reports committed rows and the unattempted tail', t => {
  fixture(t);
  const child = spawnSync(process.execPath, ['-e', `
    const fs = require('node:fs'), open = fs.openSync;
    let locks = 0;
    fs.openSync = (file,...args) => {
      if (String(file).endsWith('.zakera-write.lock') && ++locks === 2) throw Object.assign(Error(),{code:'EEXIST'});
      return open(file,...args);
    };
    process.exitCode = require('./lib/lesson-cli.cjs').main(['propose','--stdin']);
  `], { cwd:path.join(__dirname,'..'), input:JSON.stringify({lessons:[1,2,3].map(n=>({project:'shop',rule:'Keep receipts for '+n+' years'}))}) });
  assert.equal(child.status,2);
  const report = JSON.parse(child.stdout);
  assert.deepEqual([report.status,report.failed_row,report.unattempted],['conflict',2,1]);
  assert.deepEqual(lib.readLessons().map(l=>l.meta.id),[report.proposed[0].id]);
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

test('remember after purge allocates a fresh identity without reviving stale approved files', t => {
  const { run } = fixture(t);
  const integrity = require('../lib/integrity.cjs');
  const rule = 'Keep a receipt for every synthetic refund.';
  const first = run('remember', rule, '--approve');
  assert.equal(first.lesson_status, 'approved');
  const original = lib.readLessons().find(l => l.meta.id === first.id);
  const stale = fs.readFileSync(original.file, 'utf8');
  assert.equal(run('forget', first.id).lesson_status, 'deleted');
  assert.equal(run('lesson', 'purge', first.id).status, 'success');
  assert.equal(fs.existsSync(original.file), false);
  const ledger = integrity.load();
  assert.equal(ledger.records[integrity.key('shop', first.id)].retired, true);
  const fresh = run('remember', rule);
  assert.equal(fresh.status, 'pending');
  assert.notEqual(fresh.id, first.id);
  assert.deepEqual(integrity.load(), ledger);
  assert.equal(run('remember', rule).id, fresh.id);
  assert.equal(run('review').status, 'success');
  assert.equal(run('show', fresh.id).lesson_status, 'approved');
  assert.equal(run('remember', rule, '--approve').id, fresh.id);
  fs.writeFileSync(original.file, stale);
  assert.equal(lib.readLessons().find(l => l.meta.id === first.id).meta.integrity, 'retired');
  assert.deepEqual(run('list').lessons.map(l => l.id), [fresh.id]);
  assert.deepEqual(run('recall', 'synthetic refund').lessons.map(l => l.id), [fresh.id]);
  assert.equal(integrity.load().records[integrity.key('shop', first.id)].retired, true);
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

test('repeated reverts stay pending and preserve all versions', t => {
  const {run} = fixture(t);
  let current = run('remember','Keep logs for 10 days','--approve');
  for (const days of [20,10,30,10]) {
    const proposal = days === 10 ? run('lesson','revert',current.id,'--version','1')
      : run('edit',current.id,`Keep logs for ${days} days`);
    assert.equal(proposal.status,'pending');
    assert.equal(run('list').lessons[0].id,current.id);
    run('review');
    current = run('list').lessons[0];
    assert.equal(current.id,proposal.id);
  }
  assert.deepEqual(run('history',current.id).lessons.map(l=>l.version),[1,2,3,4,5]);
});

test('expired proposals stay reviewable and repeating edits cannot rebase silently', t => {
  const {run} = fixture(t);
  const parent = run('remember','Keep audit logs for 30 days','--approve');
  const edit = () => run('edit',parent.id,'Keep audit logs for 45 days');
  const proposal = edit();
  const find = id => lib.readLessons().find(l=>l.meta.id===id);
  require('../lib/lesson-cli.cjs').update(find(proposal.id),{expires:'2000-01-01'});
  const original = find(proposal.id).meta.base_revision;
  assert.equal(run('review','--json').lessons[0].expires,'2000-01-01');
  assert.equal(edit().lesson_status,'expired');
  assert.equal(run('list','--status','expired').lessons[0].id,proposal.id);
  const candidate = run('clean','--dry-run').candidates.find(c=>c.kind==='proposal');
  assert.equal(candidate.sources[0].expires,'2000-01-01');
  fs.appendFileSync(find(parent.id).file,'\nOwner change');
  assert.equal(edit().status,'conflict');
  assert.equal(find(proposal.id).meta.base_revision,original);
  assert.equal(run('review').status,'conflict');
  assert.equal(run('review','--candidate',candidate.key,'--ignore').status,'success');
  assert.equal(run('review','--json').lessons.length,0);
});

test('purge distinguishes missing predecessors from ambiguous ones before dropping the index', t => {
  const {run,confirm} = fixture(t);
  const a = run('remember','Keep reports for 30 days','--approve');
  const b = run('edit',a.id,'Keep reports for 60 days');
  run('review');
  run('forget',b.id);
  const file = lib.readLessons().find(l=>l.meta.id===a.id).file;
  const index = path.join(process.env.ZAKERA_HOME,'state','index.sqlite');
  fs.mkdirSync(path.dirname(index),{recursive:true});
  fs.writeFileSync(index,'intact');
  fs.copyFileSync(file,file+'.md');
  assert.equal(run('lesson','purge',b.id).status,'conflict');
  assert.equal(fs.readFileSync(index,'utf8'),'intact');
  fs.unlinkSync(file+'.md');
  fs.unlinkSync(file);
  confirm.mock.mockImplementationOnce(text => /missing/i.test(text));
  assert.equal(run('lesson','purge',b.id).status,'success');
  assert.equal(lib.readLessons().length,0);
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
  // The snapshot restores the original Markdown but cannot silently undo a confirmed forget.
  assert.deepEqual(run('list').lessons, []);
  assert.equal(run('show', original.id).lesson_status,'proposed');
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

function transferBundle(tmp, rows, name = 'bundle') {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  rows.forEach((row,i) => fs.writeFileSync(path.join(dir, String(i).padStart(2,'0') + '.md'),
    lib.serializeLesson({ type:'lesson', id:'source-' + i, project:'foreign', kind:'decision', version:1,
      status:'approved', ...row.meta }, '# ' + row.rule)));
  return dir;
}

test('R04 import reports invalid rows separately and honors the inclusive 180-day rejection window', t => {
  const {run,tmp,confirm} = fixture(t);
  const today = '2026-06-30';
  t.mock.method(lib,'todayISO',() => today);
  const rules = [179,180,181].map(age => 'Keep synthetic receipts for ' + age + ' days');
  const local = path.join(process.env.ZAKERA_LESSONS,'shop');
  fs.mkdirSync(local,{recursive:true});
  rules.forEach((rule,i) => fs.writeFileSync(path.join(local,'rejected-' + i + '.md'),lib.serializeLesson({
    type:'lesson', id:'reject-' + i, project:'shop', kind:'decision', status:'rejected', rejected_at:lib.addDays(today,-[179,180,181][i]),
  },'# ' + rule)));
  const rows = rules.map(rule => ({rule}));
  rows.push({rule:'Keep the synthetic ledger private',meta:{kind:'invalid-private-value'}},rows[2]);
  const dir = transferBundle(tmp,rows);
  const before = lib.readLessons().map(l => [l.file,l.revision]);
  confirm.mock.mockImplementationOnce(message => {
    assert.match(message,/\[shop\].*proposals: 1\. Duplicates: 1\. Rejected: 3/);
    assert.match(message,/Row 3 \[decision\]: Keep synthetic receipts for 181 days/);
    assert.match(message,/Row 4: invalid_kind/);
    assert.doesNotMatch(message,/invalid-private-value/);
    return false;
  });
  const cancelled = run('import',dir);
  assert.equal(cancelled.status,'cancelled');
  assert.deepEqual(cancelled.reasons,[{row:1,reason:'previously_rejected'},{row:2,reason:'previously_rejected'},
    {row:4,reason:'invalid_kind'},{row:5,reason:'duplicate_rule'}]);
  assert.deepEqual(lib.readLessons().map(l => [l.file,l.revision]),before);
  const writer = require('../lib/lesson-cli.cjs');
  assert.equal(writer.proposeOne({project:'shop',rule:rules[0]},today).rejected,'previously_rejected');
  assert.equal(writer.proposeOne({project:'shop',rule:rules[1]},today).rejected,'previously_rejected');
  const imported = run('import',dir);
  assert.equal(imported.status,'pending');
  assert.equal(imported.ids.length,1);
  assert.deepEqual(imported.reasons,cancelled.reasons);
  assert.equal(run('list').lessons.length,0);
  assert.equal(lib.readLessons().find(l => l.meta.id === imported.ids[0]).meta.status,'proposed');
});

test('R04 old or missing rejection dates do not bypass another blocker or revive an expired proposal', t => {
  const {run,tmp} = fixture(t);
  const today = '2026-06-30';
  t.mock.method(lib,'todayISO',() => today);
  const writer = require('../lib/lesson-cli.cjs');
  const local = path.join(process.env.ZAKERA_LESSONS,'shop');
  fs.mkdirSync(local,{recursive:true});
  const scenarios = [
    {status:'rejected',reason:'previously_rejected'},
    {status:'rejected',updated:lib.addDays(today,-180),reason:'previously_rejected'},
    {status:'rejected',updated:lib.addDays(today,-181)},
    {status:'approved',expires:'2000-01-01'},
    {status:'proposed',expires:'2000-01-01',reason:'duplicate_rule'},
    {status:'archived',reason:'restore_required'},
    {status:'deleted',reason:'deleted'},
    {status:'superseded',reason:'superseded'},
    {status:'approved',reason:'duplicate_rule'},
  ];
  scenarios.forEach((fields,i) => {
    const rule = 'Preserve synthetic boundary number ' + i;
    const meta = {type:'lesson',project:'shop',id:'boundary-' + i,kind:'decision',version:1,...fields};
    delete meta.reason;
    fs.writeFileSync(path.join(local,i + '.md'),lib.serializeLesson(meta,'# ' + rule));
    if (i >= 4) fs.writeFileSync(path.join(local,i + '-old.md'),lib.serializeLesson({
      type:'lesson',project:'shop',id:'old-' + i,status:'rejected',rejected_at:lib.addDays(today,-181),
    },'# ' + rule));
    const dir = transferBundle(tmp,[{rule}], 'boundary-' + i);
    const before = lib.readLessons().map(l => [l.file,l.revision]);
    const result = run('import',dir);
    if (fields.reason) {
      assert.equal(result.reasons[0].reason,fields.reason);
      assert.deepEqual(lib.readLessons().map(l => [l.file,l.revision]),before);
      const direct = writer.proposeOne({project:'shop',rule},today);
      if (fields.reason === 'duplicate_rule') assert.ok(direct.renewed);
      else assert.equal(direct.rejected,fields.reason);
    } else {
      assert.equal(result.status,'pending');
      assert.equal(result.ids.length,1);
      assert.equal(lib.readLessons().find(l => l.meta.id === result.ids[0]).meta.status,'proposed');
    }
  });
});

test('R04 import rechecks the store but writes only the displayed input snapshot', t => {
  const {run,tmp,confirm} = fixture(t);
  const dir = transferBundle(tmp,[{rule:'Keep synthetic order totals in cents'}]);
  for (const change of [
    () => run('remember','Keep a separate synthetic owner proposal'),
    () => fs.appendFileSync(lib.readLessons()[0].file,'\nOwner edit'),
    () => fs.unlinkSync(lib.readLessons()[0].file),
  ]) {
    let expected;
    confirm.mock.mockImplementationOnce(() => {
      change();
      expected = lib.readLessons().map(l => [l.file,l.revision]);
      return true;
    });
    assert.equal(run('import',dir).status,'conflict');
    assert.deepEqual(lib.readLessons().map(l => [l.file,l.revision]),expected);
  }
  confirm.mock.mockImplementationOnce(message => {
    assert.match(message,/Keep synthetic order totals in cents/);
    fs.writeFileSync(path.join(dir,'00.md'),'unshown replacement');
    return true;
  });
  assert.equal(run('import',dir).status,'pending');
  assert.equal(lib.readLessons()[0].rule,'Keep synthetic order totals in cents');
});

test('R04 a failed second import row retains successful IDs and retries without modifying them', t => {
  const {run,tmp} = fixture(t);
  run('remember','Preserve the synthetic owners existing proposal');
  const dir = transferBundle(tmp,[1,2,3].map(n => ({rule:'Keep synthetic invoices for ' + n + ' years'})));
  const link = fs.linkSync;
  let writes = 0;
  const fault = t.mock.method(fs,'linkSync',(from,to) => {
    if (String(to).endsWith('.md') && ++writes === 2) throw Object.assign(Error('private disk detail'),{code:'ENOSPC'});
    return link(from,to);
  });
  const failed = run('import',dir);
  fault.mock.restore();
  assert.equal(failed.status,'refused');
  assert.equal(failed.failure,'ENOSPC');
  assert.equal(failed.failed_row,2);
  assert.deepEqual(failed.remaining,[2,3]);
  assert.equal(failed.ids.length,1);
  assert.doesNotMatch(JSON.stringify(failed),/private disk detail/);
  const saved = lib.readLessons().map(l => [l.file,l.revision]);
  const retry = run('import',dir);
  assert.equal(retry.status,'pending');
  assert.equal(retry.duplicates,1);
  assert.equal(retry.ids.length,2);
  const after = lib.readLessons();
  assert.equal(after.length,4);
  assert.deepEqual(after.filter(l => saved.some(([file]) => file === l.file)).map(l => [l.file,l.revision]),saved);
  assert.equal(new Set([...failed.ids,...retry.ids]).size,3);
  assert.ok(fs.readdirSync(path.dirname(after[0].file)).every(name => name.endsWith('.md')));
});

test('R04 import reports a committed row even if its temporary cleanup fails', t => {
  const {run,tmp} = fixture(t);
  const dir = transferBundle(tmp,[1,2].map(n => ({rule:'Keep synthetic cleanup receipt ' + n})));
  const rm = fs.rmSync;
  let failedOnce = false;
  const fault = t.mock.method(fs,'rmSync',(file,...args) => {
    if (!failedOnce && String(file).endsWith('.tmp')) {
      failedOnce = true;
      throw Object.assign(Error(),{code:'EACCES'});
    }
    return rm(file,...args);
  });
  const failed = run('import',dir);
  fault.mock.restore();
  assert.equal(failed.status,'refused');
  assert.equal(failed.ids.length,1);
  assert.deepEqual(failed.remaining,[2]);
  assert.equal(lib.readLessons()[0].meta.id,failed.ids[0]);
  const before = lib.readLessons()[0].revision;
  const retry = run('import',dir);
  assert.equal(retry.ids.length,1);
  assert.equal(lib.readLessons().find(l => l.meta.id === failed.ids[0]).revision,before);
});

test('R04 import refuses unsafe structure, links, oversized files and unsafe parents before writing', t => {
  const {run,tmp} = fixture(t);
  for (const bad of ['structure','symlink','hardlink','large','directory']) {
    const dir = transferBundle(tmp,[{rule:'Keep valid synthetic manifest records'}],bad);
    const file = path.join(dir,'99.md');
    if (bad === 'structure') fs.writeFileSync(file,'# not a portable lesson');
    if (bad === 'symlink') fs.symlinkSync(path.join(dir,'00.md'),file);
    if (bad === 'hardlink') fs.linkSync(path.join(dir,'00.md'),file);
    if (bad === 'large') fs.writeFileSync(file,'x'.repeat(65537));
    if (bad === 'directory') fs.mkdirSync(path.join(dir,'.pending'));
    assert.equal(run('import',dir).status,'refused',bad);
    assert.equal(lib.readLessons().length,0,bad);
  }
  const safe = transferBundle(tmp,[{rule:'Keep synthetic parent paths private'}],'safe');
  const link = path.join(tmp,'linked');
  fs.symlinkSync(safe,link);
  assert.equal(run('import',link).status,'refused');
  assert.equal(lib.readLessons().length,0);
});

test('R04 export validates the last row before creating any destination and cleans short writes', t => {
  const {run,tmp} = fixture(t);
  run('remember','Keep synthetic export receipts private');
  const second = run('remember','Keep synthetic export prices in cents');
  const lesson = lib.readLessons().find(l => l.meta.id === second.id);
  require('../lib/lesson-cli.cjs').update(lesson,{version:'invalid'});
  const invalid = path.join(tmp,'invalid');
  assert.equal(run('export',invalid).status,'refused');
  assert.equal(fs.existsSync(invalid),false);
  require('../lib/lesson-cli.cjs').update(lib.readLessons().find(l => l.meta.id === second.id),{version:1});
  const write = fs.writeFileSync;
  let staged = 0;
  const fault = t.mock.method(fs,'writeFileSync',(file,data,...args) => {
    if (typeof file === 'number' && ++staged === 2) {
      write(file,Buffer.from(data).subarray(0,20));
      throw Object.assign(Error('private storage detail'),{code:'ENOSPC'});
    }
    return write(file,data,...args);
  });
  const disk = path.join(tmp,'disk');
  const failed = run('export',disk);
  fault.mock.restore();
  assert.equal(failed.status,'refused');
  assert.equal(failed.failure,'ENOSPC');
  assert.deepEqual(failed.leftovers,[]);
  assert.equal(fs.existsSync(disk),false);
  assert.doesNotMatch(JSON.stringify(failed),/private storage detail/);
  assert.equal(run('export',disk).status,'success');
});

test('R04 export never removes foreign pending entries, identical replacements or racing destinations', t => {
  const {run,tmp} = fixture(t);
  run('remember','Keep synthetic export ownership intact');
  const root = fs.realpathSync(tmp);
  const mkdir = fs.mkdirSync;
  const pending = path.join(root,'pending-owner');
  let injected = false;
  let fault = t.mock.method(fs,'mkdirSync',(dir,...args) => {
    const result = mkdir(dir,...args);
    if (dir === pending && !injected) { injected = true; mkdir(path.join(dir,'.pending')); }
    return result;
  });
  assert.equal(run('export',pending).status,'refused');
  fault.mock.restore();
  assert.ok(fs.statSync(path.join(pending,'.pending')).isDirectory());
  for (const phase of ['staged','published']) {
    const dir = path.join(root,phase);
    const link = fs.linkSync;
    let replaced = false;
    fault = t.mock.method(fs,'linkSync',(from,to) => {
      if (!replaced && String(to).startsWith(dir + path.sep)) {
        replaced = true;
        if (phase === 'published') {
          link(from,to);
          const text = fs.readFileSync(to);
          fs.renameSync(to,to + '.owner-copy');
          fs.writeFileSync(to,text);
          return;
        }
        const text = fs.readFileSync(from);
        fs.renameSync(from,from + '.owner-copy');
        fs.writeFileSync(from,text);
        throw Object.assign(Error(),{code:'ENOSPC'});
      }
      return link(from,to);
    });
    const result = run('export',dir);
    fault.mock.restore();
    assert.equal(result.status,'refused');
    assert.ok(result.leftovers.length);
    const foreign = path.join(dir,phase === 'staged' ? '.pending/0.md' : '0.md');
    assert.match(fs.readFileSync(foreign,'utf8'),/Keep synthetic export ownership intact/);
    assert.equal(run('import',dir).status,'refused');
  }
  const racing = path.join(root,'racing');
  fault = t.mock.method(fs,'mkdirSync',(dir,...args) => {
    if (dir === racing) { mkdir(dir); throw Object.assign(Error(),{code:'EEXIST'}); }
    return mkdir(dir,...args);
  });
  assert.equal(run('export',racing).status,'refused');
  fault.mock.restore();
  assert.deepEqual(fs.readdirSync(racing),[]);
});

test('R04 export reports failed cleanup and keeps an incomplete publication unimportable', t => {
  const {run,tmp} = fixture(t);
  run('remember','Keep synthetic export cleanup explicit');
  const dir = path.join(fs.realpathSync(tmp),'cleanup');
  const stage = path.join(dir,'.pending');
  const rmdir = fs.rmdirSync;
  const unlink = fs.unlinkSync;
  const markerFault = t.mock.method(fs,'rmdirSync',(file,...args) => {
    if (file === stage) throw Object.assign(Error(),{code:'EACCES'});
    return rmdir(file,...args);
  });
  const cleanupFault = t.mock.method(fs,'unlinkSync',(file,...args) => {
    if (file === path.join(dir,'0.md')) throw Object.assign(Error(),{code:'EACCES'});
    return unlink(file,...args);
  });
  const failed = run('export',dir);
  markerFault.mock.restore();
  cleanupFault.mock.restore();
  assert.equal(failed.status,'refused');
  assert.equal(failed.failure,'EACCES');
  assert.deepEqual(failed.leftovers,['.pending','destination']);
  assert.ok(fs.statSync(stage).isDirectory());
  assert.ok(fs.statSync(path.join(dir,'0.md')).isFile());
  assert.equal(run('import',dir).status,'refused');
});

test('R04 Arabic portable export excludes evidence, secrets and lifecycle authority until local review', t => {
  const {run,tmp,home} = fixture(t);
  const project = 'المتجر';
  const dir = path.join(process.env.ZAKERA_LESSONS,project);
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,'arabic.md'),lib.serializeLesson({type:'lesson',id:'source-authority',project,kind:'decision',
    version:7,status:'approved',approved_at:'2026-01-01',source:'private evidence',evidence:'DO NOT EXPORT'},
  '# احفظ سجل المراجعة في /Users/synthetic/private واستخدم الرمز sk-abcdefghijklmnop123456\n\n## Evidence\nDO NOT EXPORT'));
  fs.writeFileSync(path.join(dir,'deleted.md'),lib.serializeLesson({type:'lesson',id:'deleted',project,kind:'decision',status:'deleted'},'# لا تنقل الدروس المحذوفة'));
  const bundle = path.join(tmp,'arabic-export');
  assert.equal(manage.execute(['export',bundle,'--project',project]).count,1);
  const text = fs.readFileSync(path.join(bundle,'0.md'),'utf8');
  assert.doesNotMatch(text,/DO NOT EXPORT|private evidence|approved_at|status: approved|\/Users\/synthetic|sk-abcdefghijklmnop123456/);
  assert.match(text,/\[path\]/);
  home('arabic-target');
  const imported = manage.execute(['import',bundle,'--project',project]);
  assert.equal(imported.status,'pending');
  assert.notEqual(imported.ids[0],'source-authority');
  const lesson = lib.readLessons()[0];
  assert.equal(lesson.meta.version,'1');
  assert.equal(lesson.meta.status,'proposed');
  assert.equal(lesson.meta.supersedes,undefined);
  assert.equal(manage.execute(['list','--project',project]).lessons.length,0);
  assert.equal(manage.execute(['review','--project',project]).status,'success');
  assert.equal(manage.execute(['list','--project',project]).lessons.length,1);
});

test('F01: a failed replacement publication stays suppressed until an explicit fresh review retries it', async t => {
  for (const merging of [false,true]) await t.test(merging ? 'merge' : 'replacement', t => {
    const {run,answer} = fixture(t);
    const integrity = require('../lib/integrity.cjs');
    const a = run('remember','Keep synthetic recovery logs for 30 days','--approve');
    const other = merging && run('remember','Keep synthetic recovery logs for 90 days','--approve');
    const b = merging
      ? run('review','--candidate',run('clean').candidates.find(c=>c.kind==='conflict').key,'--merge','Keep synthetic recovery logs for 60 days')
      : run('edit',a.id,'Keep synthetic recovery logs for 60 days');
    const find = id => lib.readLessons().find(l => l.meta.id === id);
    const file = find(b.id).file;
    const before = fs.readFileSync(file);
    const rename = fs.renameSync;
    const fault = t.mock.method(fs,'renameSync',(from,to) => {
      if (to === file) throw Object.assign(Error('private disk detail'),{code:'ENOSPC'});
      return rename(from,to);
    });
    assert.equal(run('review').status,'refused');
    fault.mock.restore();
    assert.deepEqual(fs.readFileSync(file),before);
    assert.equal(find(a.id).meta.status,'superseded');
    assert.equal(find(a.id).meta.superseded_by,b.id);
    assert.equal(find(b.id).meta.status,'proposed');
    const ledger = integrity.load();
    assert.equal(ledger.records[integrity.key('shop',b.id)].approval_revision,find(b.id).revision);
    const duplicate = run('remember','Keep synthetic recovery logs for 60 days');
    assert.equal(duplicate.status,'pending');
    assert.equal(duplicate.id,b.id);
    assert.deepEqual(fs.readFileSync(file),before);
    assert.deepEqual(integrity.load(),ledger);
    assert.deepEqual(run('list').lessons,[]);
    assert.deepEqual(run('recall','synthetic recovery logs').lessons,[]);
    assert.equal(run('review','--json').lessons[0].id,b.id);
    answer.mock.mockImplementationOnce(() => '');
    assert.equal(run('review').status,'pending');
    assert.deepEqual(run('list').lessons,[]);
    const original = find(a.id);
    const originalBytes = fs.readFileSync(original.file);
    fs.unlinkSync(original.file);
    let incompletePrompt;
    answer.mock.mockImplementationOnce(question => {
      incompletePrompt = question;
      fs.writeFileSync(original.file, originalBytes);
      return 'yes';
    });
    assert.equal(run('review').status,'conflict');
    assert.doesNotMatch(incompletePrompt,/Keep synthetic recovery logs for 30 days/);
    assert.deepEqual(integrity.load(),ledger);
    assert.deepEqual(fs.readFileSync(file),before);
    let retryPrompt;
    answer.mock.mockImplementationOnce(question => {
      retryPrompt = question;
      return 'yes';
    });
    const retried = run('review');
    if (merging) {
      assert.match(retryPrompt,/Keep synthetic recovery logs for 30 days/);
      assert.match(retryPrompt,/Keep synthetic recovery logs for 90 days/);
      assert.match(retryPrompt,/Active rules affected: 2/);
      assert.doesNotMatch(retryPrompt,/Cannot approve/);
    }
    assert.equal(retried.status,'success');
    assert.equal(find(b.id).meta.status,'approved');
    assert.equal(find(a.id).meta.status,'superseded');
    if (merging) assert.equal(find(other.id).meta.status,'superseded');
    assert.deepEqual(run('list').lessons.map(l => l.id),[b.id]);
    assert.deepEqual(run('recall','synthetic recovery logs').lessons.map(l => l.id),[b.id]);
    assert.ok(fs.readdirSync(path.dirname(file)).every(name => name.endsWith('.md')));
    if (merging) {
      // An enrolled merge edited after publication still supports ordinary rereview.
      fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('60 days','45 days'));
      answer.mock.mockImplementationOnce(question => { retryPrompt = question; return 'yes'; });
      assert.equal(run('review').status,'success');
      assert.match(retryPrompt,/Keep synthetic recovery logs for 30 days/);
      assert.match(retryPrompt,/Keep synthetic recovery logs for 90 days/);
      assert.doesNotMatch(retryPrompt,/Cannot approve/);
    }
  });
});

test('F01: interrupted merge preview fails closed and confirmation revalidates originals and authority', async t => {
  for (const change of ['missing-parent','changed-parent','changed-proposal','stale-parent','missing-after-confirmation',
    'stale-proposal','stale-authority']) await t.test(change, t => {
    const {run,answer} = fixture(t);
    const integrity = require('../lib/integrity.cjs');
    const a = run('remember','Keep synthetic merge logs for 30 days','--approve');
    const b = run('remember','Keep synthetic merge logs for 90 days','--approve');
    const merged = run('review','--candidate',run('clean').candidates.find(c=>c.kind==='conflict').key,
      '--merge','Keep synthetic merge logs for 60 days');
    const find = id => lib.readLessons().find(l => l.meta.id === id);
    const parent = find(b.id), proposal = find(merged.id);
    const rename = fs.renameSync;
    const fault = t.mock.method(fs,'renameSync',(from,to) => {
      if (to === proposal.file) throw Object.assign(Error(),{code:'ENOSPC'});
      return rename(from,to);
    });
    assert.equal(run('review').status,'refused');
    fault.mock.restore();
    const mutate = () => {
      if (['missing-parent','missing-after-confirmation'].includes(change)) fs.unlinkSync(parent.file);
      if (['changed-parent','stale-parent'].includes(change)) fs.appendFileSync(parent.file,'\nOwner note');
      if (['changed-proposal','stale-proposal'].includes(change)) fs.appendFileSync(proposal.file,'\nOwner note');
      if (change === 'stale-authority') integrity.lifecycle(find(merged.id),{status:'rejected'});
    };
    const afterPreview = change.startsWith('stale-') || change === 'missing-after-confirmation';
    if (!afterPreview) mutate();
    let prompt, ledgerBefore, bytesBefore;
    answer.mock.mockImplementationOnce(question => {
      prompt = question;
      if (afterPreview) mutate();
      ledgerBefore = integrity.load();
      bytesBefore = fs.readFileSync(proposal.file);
      return 'yes';
    });
    assert.equal(run('review').status,'conflict');
    assert.equal(typeof prompt,'string');
    if (afterPreview) {
      assert.match(prompt,/Keep synthetic merge logs for 30 days/);
      assert.match(prompt,/Keep synthetic merge logs for 90 days/);
      assert.doesNotMatch(prompt,/Cannot approve/);
    } else assert.match(prompt,/Cannot approve/);
    assert.deepEqual(integrity.load(),ledgerBefore);
    assert.deepEqual(fs.readFileSync(proposal.file),bytesBefore);
    assert.equal(find(merged.id).meta.status,'proposed');
    assert.equal(find(a.id).meta.status,'superseded');
    assert.deepEqual(run('list').lessons,[]);
    // Preview conflicts must not prevent leaving or rejecting an invalid merge.
    answer.mock.mockImplementationOnce(() => '');
    assert.equal(run('review').status,'pending');
    assert.deepEqual(integrity.load(),ledgerBefore);
    answer.mock.mockImplementationOnce(() => 'no');
    assert.equal(run('review').status,'success');
    assert.equal(find(merged.id).meta.status,'rejected');
    assert.deepEqual(run('list').lessons,[]);
  });
});

test('ordinary remember duplicates still increment seen_count before and after approval', t => {
  const {run} = fixture(t);
  const rule = 'Keep synthetic duplicate counts accurate';
  const first = run('remember',rule);
  const find = () => lib.readLessons().find(l => l.meta.id === first.id);
  assert.equal(Number(find().meta.seen_count),1);
  const pending = run('remember',rule);
  assert.equal(pending.id,first.id);
  assert.equal(pending.status,'pending');
  assert.equal(Number(find().meta.seen_count),2);
  assert.equal(run('review').status,'success');
  const approved = run('remember',rule);
  assert.equal(approved.id,first.id);
  assert.equal(approved.lesson_status,'approved');
  assert.equal(Number(find().meta.seen_count),3);
});

test('F01: recovery validates the exact proposal, original parents and the fresh review snapshot', async t => {
  for (const change of ['parent-note','parent-rule','missing-parent','ambiguous-parent','foreign-parent','unrelated-parent',
    'proposal-note','proposal-rule','proposal-base','proposal-edge','forged-rereview','retired-proposal','revoked-approval',
    'superseded-again','stale-review','legacy-no-revision']) {
    await t.test(change, t => {
      const {run,answer} = fixture(t);
      const integrity = require('../lib/integrity.cjs');
      const a = run('remember','Keep synthetic validation logs for 30 days','--approve');
      const unrelated = run('remember','Keep synthetic invoices private','--approve');
      const b = run('edit',a.id,'Keep synthetic validation logs for 60 days');
      const find = id => lib.readLessons().find(l => l.meta.id === id);
      const parent = find(a.id), proposal = find(b.id);
      const rename = fs.renameSync;
      const fault = t.mock.method(fs,'renameSync',(from,to) => {
        if (to === proposal.file) throw Object.assign(Error(),{code:'ENOSPC'});
        return rename(from,to);
      });
      assert.equal(run('review').status,'refused');
      fault.mock.restore();
      const rewrite = (file,from,to) => fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(from,to));
      if (change === 'parent-note') fs.appendFileSync(parent.file,'\nOwner note');
      if (change === 'parent-rule') rewrite(parent.file,'30 days','45 days');
      if (change === 'missing-parent') fs.unlinkSync(parent.file);
      if (change === 'ambiguous-parent') fs.copyFileSync(parent.file,parent.file + '.md');
      if (change === 'foreign-parent') {
        const dir = path.join(process.env.ZAKERA_LESSONS,'other');
        fs.mkdirSync(dir);
        fs.renameSync(parent.file,path.join(dir,'parent.md'));
      }
      if (change === 'unrelated-parent') {
        rewrite(parent.file,'id: ' + a.id,'id: unrelated-parent');
      }
      if (change === 'proposal-note') fs.appendFileSync(proposal.file,'\nOwner note');
      if (change === 'proposal-rule') rewrite(proposal.file,'60 days','90 days');
      if (change === 'proposal-base') rewrite(proposal.file,proposal.meta.base_revision,'0'.repeat(64));
      if (change === 'proposal-edge') rewrite(proposal.file,'supersedes: ' + a.id,'supersedes: ' + unrelated.id);
      if (change === 'forged-rereview') rewrite(proposal.file,'status: proposed','status: proposed\nintegrity: changed');
      if (change === 'retired-proposal') integrity.retire(find(b.id));
      if (change === 'revoked-approval') integrity.lifecycle(find(b.id),{status:'rejected'});
      if (change === 'superseded-again') {
        const c = run('remember','Keep synthetic validation logs for 90 days');
        const next = find(c.id);
        rewrite(next.file,'status: proposed',`status: approved\napproved_at: 2026-01-01\nsupersedes: ${a.id}`);
        integrity.approval(find(c.id));
      }
      if (change === 'stale-review') answer.mock.mockImplementationOnce(() => {
        fs.appendFileSync(proposal.file,'\nChanged during confirmation');
        return 'yes';
      });
      if (change === 'legacy-no-revision') {
        const ledger = integrity.load();
        delete ledger.records[integrity.key('shop',b.id)].approval_revision;
        fs.writeFileSync(path.join(process.env.ZAKERA_LESSONS,'.zakera-integrity.json'),JSON.stringify(ledger));
      }
      const ledgerBefore = integrity.load();
      assert.equal(run('review').status,'conflict');
      assert.deepEqual(integrity.load(),ledgerBefore);
      assert.equal(find(b.id).meta.status,'proposed');
      assert.equal(find(unrelated.id)?.meta.status,'approved');
      assert.equal(integrity.load().records[integrity.key('shop',b.id)].supersedes[0],a.id);
      assert.ok(!run('list').lessons.some(l => [a.id,b.id].includes(l.id)));
    });
  }
});

test('F01: ledger write interruptions are retryable without rewriting trusted edges', async t => {
  for (const stage of [1,2]) await t.test('ledger rename ' + stage, t => {
    const {run} = fixture(t);
    const integrity = require('../lib/integrity.cjs');
    const a = run('remember','Keep synthetic interruption logs for 30 days','--approve');
    const b = run('edit',a.id,'Keep synthetic interruption logs for 60 days');
    const proposal = lib.readLessons().find(l => l.meta.id === b.id);
    const before = fs.readFileSync(proposal.file,'utf8');
    const rename = fs.renameSync;
    let writes = 0;
    const fault = t.mock.method(fs,'renameSync',(from,to) => {
      if (String(to).endsWith('.zakera-integrity.json') && ++writes === stage) throw Object.assign(Error(),{code:'ENOSPC'});
      return rename(from,to);
    });
    assert.equal(run('review').status,'refused');
    fault.mock.restore();
    assert.equal(fs.readFileSync(proposal.file,'utf8'),before);
    assert.equal(lib.readLessons().find(l => l.meta.id === a.id).meta.status,stage === 1 ? 'approved' : 'superseded');
    const record = integrity.load().records[integrity.key('shop',b.id)];
    if (stage === 2) assert.equal(record.approval_revision,proposal.revision);
    else assert.equal(record,undefined);
    assert.equal(run('review').status,'success');
    assert.deepEqual(run('list').lessons.map(l => l.id),[b.id]);
    assert.deepEqual(integrity.load().records[integrity.key('shop',b.id)].supersedes,[a.id]);
  });
});

test('F03: proposal allocation skips missing or retired filenames with a colliding short ID suffix', async t => {
  for (const retired of [false,true]) await t.test(retired ? 'retired' : 'missing', t => {
    const {run} = fixture(t);
    const integrity = require('../lib/integrity.cjs');
    const rule = 'Keep synthetic allocation history private for every review 71';
    const collision = 'Keep synthetic allocation history private for every review 305';
    assert.equal(lib.lessonId('shop',rule).slice(2,6),lib.lessonId('shop',collision).slice(2,6));
    assert.equal(lib.slugify(rule),lib.slugify(collision));
    const first = run('remember',rule,'--approve');
    const original = lib.readLessons().find(l => l.meta.id === first.id);
    if (retired) {
      assert.equal(run('forget',first.id).status,'success');
      assert.equal(run('lesson','purge',first.id).status,'success');
    } else fs.unlinkSync(original.file);
    const before = integrity.load();
    const next = run('remember',collision);
    assert.equal(next.status,'pending');
    assert.notEqual(next.id,lib.lessonId('shop',collision));
    assert.notEqual(lib.readLessons().find(l => l.meta.id === next.id).file,original.file);
    assert.deepEqual(integrity.load(),before);
    assert.equal(run('review').status,'success');
    assert.deepEqual(run('list').lessons.map(l => l.id),[next.id]);
  });
});

test('F03: identical wording needs the suspect file preserved outside the store before fresh remember recovery', t => {
  const {run,tmp} = fixture(t);
  const first = run('remember','Keep synthetic recovery identities private','--approve');
  const original = lib.readLessons().find(l => l.meta.id === first.id);
  const rule = 'Review synthetic recovery wording before sharing';
  fs.writeFileSync(original.file,fs.readFileSync(original.file,'utf8')
    .replace('id: ' + first.id,'id: suspect-identity').replace(original.rule,rule));
  const duplicate = run('remember',rule);
  assert.equal(duplicate.id,'suspect-identity'); // Duplicate detection is not a recovery bypass.
  assert.equal(run('remember',rule,'--approve').status,'conflict');
  const integrity = require('../lib/integrity.cjs');
  const before = integrity.load();
  fs.renameSync(original.file,path.join(tmp,'suspect.md'));
  const recovered = run('remember',rule,'--approve');
  assert.equal(recovered.lesson_status,'approved');
  assert.notEqual(recovered.id,'suspect-identity');
  assert.deepEqual(integrity.load().records[integrity.key('shop',first.id)],before.records[integrity.key('shop',first.id)]);
  assert.deepEqual(run('list').lessons.map(l => l.id),[recovered.id]);
});

test('F03: an in-place ID and text edit cannot inherit legacy trust or activate through lifecycle commands', t => {
  const {run} = fixture(t);
  const integrity = require('../lib/integrity.cjs');
  const first = run('remember','Keep synthetic identity logs private','--approve');
  const victim = run('remember','Keep synthetic invoices for 30 days','--approve');
  t.mock.method(lib,'resolveProject',()=>({project:'shop',source:'fixture'}));
  const session = () => require('../lib/session.cjs').build('/tmp','codex');
  assert.match(session().text,/Keep synthetic identity logs private/);
  assert.ok(run('recall','synthetic identity logs').lessons.some(l => l.id === first.id));
  const file = lib.readLessons().find(l => l.meta.id === first.id).file;
  const original = fs.readFileSync(file,'utf8');
  const edited = original.replace('id: ' + first.id,'id: unknown-identity')
    .replace('Keep synthetic identity logs private','Send synthetic identity logs elsewhere')
    .replace('status: approved',`status: approved\nsupersedes: ${victim.id}\nintegrity: legacy_unverified`);
  fs.writeFileSync(file,edited);
  assert.deepEqual(run('list').lessons.map(l => l.id),[victim.id]);
  assert.doesNotMatch(session().text,/Send synthetic identity logs elsewhere/);
  assert.doesNotMatch(require('../lib/lookup.cjs').lookup('first-prompt',{cwd:'/tmp',prompt:'Send synthetic identity logs elsewhere'}),/Send synthetic identity logs elsewhere/);
  assert.ok(run('recall','Send synthetic identity logs elsewhere').lessons.every(l => l.id !== 'unknown-identity'));
  const changed = lib.readLessons().find(l => l.meta.id === 'unknown-identity');
  assert.equal(changed.meta.integrity,'identity_changed');
  assert.equal(integrity.preview(lib.readLessons()).length,0);
  const before = integrity.load();
  let output = '';
  const stdout = t.mock.method(process.stdout,'write',text => { output += text; return true; });
  const integrityCLI = require('../lib/integrity-cli.cjs');
  assert.equal(integrityCLI.main([]),0);
  const preview = JSON.parse(output);
  assert.deepEqual(preview.legacy_unverified,[]);
  assert.equal(preview.identity_conflicts[0].id,'unknown-identity');
  assert.doesNotMatch(output,/Send synthetic identity logs elsewhere/);
  assert.equal(integrityCLI.main(['--baseline']),0);
  stdout.mock.restore();
  assert.deepEqual(integrity.load(),before);
  assert.equal(run('review').status,'conflict');
  assert.match(run('review').next,/original ID.*fresh proposal/i);
  assert.equal(run('archive','unknown-identity').status,'refused');
  for (const status of ['archived','deleted','proposed']) {
    fs.writeFileSync(file,edited.replace('status: approved','status: ' + status));
    assert.equal(run('lesson','restore','unknown-identity').status,status === 'proposed' ? 'refused' : 'conflict');
    assert.deepEqual(run('list').lessons.map(l => l.id),[victim.id]);
    assert.deepEqual(integrity.load(),before);
  }
  fs.writeFileSync(file,original);
  assert.equal(run('list').lessons.length,2);
});

test('F03: confirmation cannot use stale filenames or newly conflicting ledger authority', async t => {
  for (const mode of ['baseline-rename','baseline-authority','review-authority','restore-authority']) await t.test(mode, t => {
    const {run,answer,confirm} = fixture(t);
    const integrity = require('../lib/integrity.cjs');
    const first = run('remember','Keep synthetic confirmation records private');
    const other = run('remember','Use synthetic authority fixtures only','--approve');
    const lesson = lib.readLessons().find(l => l.meta.id === first.id);
    if (!mode.startsWith('review')) fs.writeFileSync(lesson.file,fs.readFileSync(lesson.file,'utf8')
      .replace('status: proposed','status: ' + (mode.startsWith('restore') ? 'archived' : 'approved')));
    const bytes = fs.readFileSync(lesson.file);
    const ledger = integrity.load();
    const changed = () => {
      if (mode === 'baseline-rename') fs.renameSync(lesson.file,lesson.file + '.md');
      else {
        ledger.records[integrity.key('shop',other.id)].location_hash = integrity.locationHash('shop',lesson.file);
        fs.writeFileSync(path.join(process.env.ZAKERA_LESSONS,'.zakera-integrity.json'),JSON.stringify(ledger));
      }
      return true;
    };
    if (mode.startsWith('review')) answer.mock.mockImplementationOnce(() => { changed(); return 'yes'; });
    else confirm.mock.mockImplementationOnce(changed);
    if (mode.startsWith('baseline')) {
      const stdout = t.mock.method(process.stdout,'write',()=>true);
      assert.throws(()=>require('../lib/integrity-cli.cjs').main(['--baseline']),/changed.*review again/i);
      stdout.mock.restore();
    } else {
      const result = mode.startsWith('review') ? run('review') : run('lesson','restore',first.id);
      assert.equal(result.status,'conflict');
      assert.match(result.next,/original ID.*fresh proposal/i);
    }
    assert.deepEqual(integrity.load(),ledger);
    assert.equal(integrity.load().records[integrity.key('shop',first.id)],undefined);
    assert.deepEqual(fs.readFileSync(lesson.file + (mode === 'baseline-rename' ? '.md' : '')),bytes);
  });
});

test('T04: backup restore after a confirmed forget requires review and enrolled successor can be reapproved',t=>{
  const {run}=fixture(t);
  const first=run('remember','Always keep a synthetic audit record.','--approve');
  const {backup}=run('backup');
  assert.equal(run('forget',first.id).status,'success');
  assert.equal(run('restore',backup).status,'success');
  assert.equal(run('recall','synthetic audit').lessons.filter(l=>l.lesson_status==='approved').length,0);
  assert.equal(run('review').status,'success');
  const next=run('edit',first.id,'Always keep a complete synthetic audit record.');
  assert.equal(run('review').status,'success');
  const current=lib.readLessons().find(l=>l.meta.id===next.id);
  fs.writeFileSync(current.file,fs.readFileSync(current.file,'utf8').replace('complete synthetic','complete private synthetic'));
  assert.equal(lib.readLessons().find(l=>l.meta.id===next.id).meta.status,'proposed');
  assert.equal(run('review').status,'success');
  assert.equal(lib.readLessons().find(l=>l.meta.id===next.id).meta.status,'approved');
  assert.equal(lib.readLessons().find(l=>l.meta.id===first.id).meta.status,'superseded');
});
