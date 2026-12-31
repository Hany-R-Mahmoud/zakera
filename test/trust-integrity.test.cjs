'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const lib=require('../lib/lessons.cjs');
const integrity=require('../lib/integrity.cjs');
const cfg=require('../lib/config.cjs');
function fixture(t){
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'zakera-integrity-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const scope='example',dir=path.join(home,scope);
  fs.mkdirSync(dir);
  t.mock.method(cfg,'lessonsRoot',()=>home);
  const make=(id,rule,extra={})=>{
    const file=path.join(dir,id+'.md');
    const meta={type:'lesson',project:scope,id,kind:'decision',status:'approved',approved_at:'2026-01-01',...extra};
    fs.writeFileSync(file,lib.serializeLesson(meta,'# '+rule));
    return file;
  };
  const read=id=>lib.readLessons().find(l=>l.meta.id===id);
  return {home,dir,make,read};
}
test('T04: approved rule edit suppresses and marks proposed; harmless newline/metadata edit retains approval',t=>{
  const {make,read}=fixture(t);
  const file=make('one','Use synthetic records only.');
  assert.equal(read('one').meta.integrity,'legacy_unverified');
  assert.equal(integrity.preview(lib.readLessons()).length,1);
  integrity.approval(read('one'));
  const raw=fs.readFileSync(file,'utf8');
  fs.writeFileSync(file,raw.replace('kind: decision','kind: decision\nseen_count: 9').replace(/\n/g,'\r\n'));
  assert.equal(read('one').meta.status,'approved');
  fs.writeFileSync(file,raw+'\nOwner note\n');
  assert.equal(read('one').meta.status,'approved');
  fs.writeFileSync(file,raw+'\n## Error signature\nNew routing trigger\n');
  assert.equal(read('one').meta.status,'proposed');
  fs.writeFileSync(file,raw.replace('synthetic','real'));
  assert.equal(read('one').meta.integrity,'changed');
  assert.equal(read('one').meta.status,'proposed');
  assert.equal(lib.readLessons({status:'approved'}).length,0);
  integrity.approval(read('one')); // only called after explicit terminal approval in production
  assert.equal(read('one').meta.status,'approved');
});
test('T04: missing successor and purged lesson restored from old snapshot do not silently resurrect',t=>{
  const {make,read}=fixture(t);
  const prior=make('one','Old audited rule.');
  integrity.approval(read('one'));
  const next=make('two','New audited rule.',{supersedes:'one',version:2});
  integrity.approval(read('two'));
  assert.equal(read('one').meta.status,'superseded');
  const old=fs.readFileSync(next);
  fs.unlinkSync(next);
  assert.equal(read('one').meta.status,'superseded');
  fs.writeFileSync(next,old);
  integrity.retire(read('two'));
  fs.unlinkSync(next);
  fs.writeFileSync(next,old);
  assert.equal(read('two').meta.integrity,'retired');
  assert.equal(lib.readLessons({status:'approved'}).length,0);
  assert.ok(fs.existsSync(prior));
});
test('T04: moving an enrolled ID to a different scope suppresses changed authority',t=>{
  const {home,make,read}=fixture(t);
  const file=make('one','Keep the data private.');
  integrity.approval(read('one'));
  fs.mkdirSync(path.join(home,'other'));
  fs.renameSync(file,path.join(home,'other','one.md'));
  assert.equal(read('one').meta.integrity,'changed');
  assert.equal(read('one').meta.status,'proposed');
});

test('T04: old approved snapshots cannot undo forget or directly remove an expiry',t=>{
  const {make,read}=fixture(t);
  const file=make('one','Keep data bounded.',{expires:'2099-01-01'});
  integrity.approval(read('one'));
  const raw=fs.readFileSync(file,'utf8');
  fs.writeFileSync(file,raw.replace('expires: 2099-01-01\n',''));
  assert.equal(read('one').meta.integrity,'lifecycle_changed');
  assert.equal(read('one').meta.status,'proposed');
  fs.writeFileSync(file,raw);
  integrity.lifecycle(read('one'),{status:'deleted'});
  fs.writeFileSync(file,raw.replace('status: approved','status: deleted'));
  assert.equal(read('one').meta.status,'deleted');
  fs.writeFileSync(file,raw);
  assert.equal(read('one').meta.status,'proposed');
  assert.equal(lib.readLessons({status:'approved'}).length,0);
});

test('T04: a modified enrolled successor cannot inject raw suppression against another rule',t=>{
  const {make,read}=fixture(t);
  make('one','Old audited rule.'); integrity.approval(read('one'));
  make('victim','Keep unrelated records.'); integrity.approval(read('victim'));
  const next=make('two','New audited rule.',{supersedes:'one',version:2}); integrity.approval(read('two'));
  const raw=fs.readFileSync(next,'utf8');
  fs.writeFileSync(next,raw.replace('supersedes: one','supersedes: victim'));
  assert.equal(read('two').meta.status,'proposed');
  assert.equal(read('one').meta.status,'superseded');
  fs.appendFileSync(read('one').file,'\n## Error signature\nNew trigger\n');
  assert.equal(read('one').meta.status,'superseded');
  assert.equal(read('victim').meta.status,'approved');
  assert.equal(integrity.trustedEdges(read('two')),false);
});

function diagnosticEnv(home) {
  return { PATH:process.env.PATH, HOME:home, ZAKERA_HOME:home, ZAKERA_LESSONS:home,
    XDG_CONFIG_HOME:path.join(home,'xdg-config'), XDG_DATA_HOME:path.join(home,'xdg-data'), XDG_CACHE_HOME:path.join(home,'xdg-cache'),
    ZAKERA_ENGINE_SOCKET:path.join(home,'no-engine.sock') };
}
const cli=path.resolve(__dirname,'../bin/zakera.cjs');
const {spawnSync,spawn}=require('node:child_process');
test('F03: optional v2 filename digests enroll on baseline/lifecycle, survive retirement and keep unbound records compatible',t=>{
  const {home,make,read}=fixture(t);
  const terminal=require('../lib/terminal.cjs');
  t.mock.method(terminal,'atTerminal',()=>true);
  t.mock.method(terminal,'confirmed',()=>true);
  t.mock.method(process.stdout,'write',()=>true);
  const one=make('one','Keep synthetic baseline logs private.');
  const two=make('two','Keep synthetic lifecycle logs private.');
  assert.equal(lib.readLessons({status:'approved'}).length,2);
  assert.ok(!fs.existsSync(path.join(home,'.zakera-integrity.json'))); // Reading is not enrollment.
  integrity.lifecycle(read('two'),{status:'archived'});
  assert.equal(require('../lib/integrity-cli.cjs').main(['--baseline']),0);
  let data=integrity.load();
  assert.equal(data.version,2);
  const id=integrity.key('example','one'), binding=data.records[id].location_hash;
  assert.match(binding,/^[a-f0-9]{64}$/);
  assert.equal(data.records[integrity.key('example','two')].location_hash,integrity.locationHash('example',two));
  assert.doesNotMatch(JSON.stringify(data),new RegExp(home+'|one\\.md|two\\.md'));
  const moved=path.join(path.dirname(one),'renamed.md');
  fs.renameSync(one,moved);
  assert.equal(read('one').meta.status,'approved'); // Known ID remains authoritative after rename.
  integrity.lifecycle(read('one'),{status:'archived'});
  assert.equal(integrity.load().records[id].location_hash,binding);
  integrity.retire(read('one'));
  assert.equal(integrity.load().records[id].location_hash,binding);
  make('changed-id','Not the original reviewed contents.');
  fs.renameSync(read('changed-id').file,one); // Old location stays reserved after retirement.
  assert.equal(read('changed-id').meta.integrity,'identity_changed');
  assert.throws(()=>integrity.approval(read('changed-id')),e=>e.code==='IDENTITY_CHANGED');
  data=integrity.load();
  delete data.records[integrity.key('example','two')].location_hash;
  data.records[integrity.key('example','two')].status='approved';
  const ledger=path.join(home,'.zakera-integrity.json');
  fs.writeFileSync(ledger,JSON.stringify(data));
  assert.equal(read('two').meta.status,'approved'); // Legitimate unbound v2 authority stays compatible.
  make('legacy','Keep pre-ledger records compatible.',{supersedes:'two'});
  assert.equal(read('legacy').meta.integrity,'legacy_unverified');
  assert.equal(read('legacy').meta.status,'approved');
  assert.equal(read('two').meta.status,'superseded'); // Preserve genuine legacy replacement edges.
  data.records[integrity.key('example','two')].location_hash='not-a-digest';
  fs.writeFileSync(ledger,JSON.stringify(data));
  assert.throws(()=>integrity.load(),/unreadable/);
  assert.equal(lib.readLessons({status:'approved'}).length,0);
});

test('F03: preview uses its classified snapshot and fresh reads reject ambiguous filename owners',t=>{
  const {home,make,read}=fixture(t);
  const file=make('one','Keep synthetic snapshot records private.');
  const known=lib.readLessons();
  const ledger=path.join(home,'.zakera-integrity.json');
  fs.writeFileSync(ledger,'invalid');
  assert.equal(integrity.preview(known)[0].id,'one'); // No second ledger read during preview.
  assert.equal(lib.readLessons({status:'approved'}).length,0); // No process-wide snapshot cache.
  fs.unlinkSync(ledger);
  integrity.approval(read('one'));
  const data=integrity.load();
  data.records[integrity.key('example','two')]={...data.records[integrity.key('example','one')]};
  fs.writeFileSync(ledger,JSON.stringify(data));
  assert.equal(read('one').meta.integrity,'identity_changed');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace('id: one','id: two'));
  assert.equal(read('two').meta.integrity,'identity_changed'); // Neither owner wins by insertion order.
  assert.equal(integrity.preview(lib.readLessons()).length,0);
});

test('T07: default integrity preview delivers metadata only and does not modify the store',t=>{
  const {home,make}=fixture(t);
  const rule='Synthetic private rule canary never print me.';
  const file=make('one',rule);
  const before=fs.readFileSync(file);
  const p=spawnSync(process.execPath,[cli,'integrity'],{env:diagnosticEnv(home),encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);
  assert.doesNotMatch(p.stdout,/Synthetic private rule canary/);
  const rows=JSON.parse(p.stdout).legacy_unverified;
  assert.equal(rows.length,1);
  assert.deepEqual(Object.keys(rows[0]).sort(),['hash','id','project','revision','status']);
  assert.equal(rows[0].status,'approved');
  assert.equal(rows[0].id,'one');
  assert.deepEqual(fs.readFileSync(file),before);
  assert.ok(!fs.existsSync(path.join(home,'.zakera-integrity.json')));
});
test('T07: doctor reports intended path and no backup age even before backup directory exists',t=>{
  const {home}=fixture(t);
  fs.writeFileSync(path.join(home,'config.json'),'{"semantic":{"enabled":false}}');
  const p=spawnSync(process.execPath,[cli,'doctor'],{env:diagnosticEnv(home),encoding:'utf8'});
  assert.match(p.stdout,/memory backups: 0 manifest\(s\), newest none; ~[\\/]backups[\\/]memory/);
  assert.match(p.stdout,/Off-disk copy and restore not verified/);
  assert.ok(!fs.existsSync(path.join(home,'backups')));
});
test('T07: unreleased schema-one ledger fails closed, reports recovery and remains untouched',t=>{
  const {home,make}=fixture(t);
  make('one','Keep the legacy record private.');
  const file=path.join(home,'.zakera-integrity.json');
  const raw=JSON.stringify({version:1,records:{[JSON.stringify(['example','one'])]:{hash:'a'.repeat(64),retired:false,supersedes:[]}}});
  fs.writeFileSync(file,raw);
  assert.throws(()=>integrity.load(),/Experimental integrity ledger v1.*No automatic migration/);
  assert.equal(lib.readLessons({status:'approved'}).length,0);
  const p=spawnSync(process.execPath,[cli,'integrity'],{env:diagnosticEnv(home),encoding:'utf8'});
  assert.equal(p.status,2);
  assert.match(p.stderr,/Experimental integrity ledger v1/);
  assert.equal(fs.readFileSync(file,'utf8'),raw);
});
test('T07: cancelled pipe does not produce an EPIPE stack trace for metadata preview',async t=>{
  const {home,make}=fixture(t);
  for(let i=0;i<400;i++) make('canary-'+i,'Synthetic confidential canary never print me '+i+'.');
  const p=spawn(process.execPath,[cli,'integrity'],{env:diagnosticEnv(home),stdio:['ignore','pipe','pipe']});
  let err='';p.stderr.setEncoding('utf8');p.stderr.on('data',x=>{err+=x;});
  p.stdout.destroy();
  const code=await new Promise((resolve,reject)=>{p.once('error',reject);p.once('close',resolve);});
  assert.equal(code,0,err);
  assert.doesNotMatch(err,/EPIPE|Synthetic confidential canary/);
});
