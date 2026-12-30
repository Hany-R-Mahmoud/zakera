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
