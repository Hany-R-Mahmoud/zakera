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
