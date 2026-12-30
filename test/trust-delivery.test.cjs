'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const config = require('../lib/config.cjs');
const lessons = require('../lib/lessons.cjs');
const session = require('../lib/session.cjs');
const delivery = require('../lib/delivery.cjs');

const long = 'Always retain the full audit decision. ' + 'راجع السياق والتصريح الصحيح 🔐 '.repeat(20) + ' Never publish personal data.';
const short = 'Use synthetic records only.';
const sample = (rule, id, pinned) => ({file:'/tmp/' + id + '.md',project:'global',rule,meta:{id,kind:'decision',pinned:String(pinned),status:'approved'}});

test('F04: empty project header and invitation fit completely within the budget', t => {
  t.mock.method(lessons,'resolveProject',()=>({project:'fixture',source:'fixture'}));
  t.mock.method(lessons,'readLessons',()=>[]);
  const cfg = JSON.parse(JSON.stringify(config.DEFAULTS));
  cfg.session.invite = true;
  t.mock.method(config,'settings',()=>cfg);
  const header = '[zakera] project: fixture (fixture, codex). No approved lessons yet.';
  const invite = 'If this session teaches something worth keeping (a mistake, a fix, a decision), propose it: zakera lesson add "<rule>" --what "<what happened>". The owner approves it later.';
  for (const [cap, expected] of [[20,''],[header.length-1,''],[header.length,header],
    [header.length+invite.length,header],[header.length+invite.length+1,header+'\n'+invite]]) {
    cfg.session.total_chars = cap;
    assert.equal(session.build('/tmp','codex').text,expected);
  }
});

test('T02: startup emits complete ranked rules, not a clipped qualifier or a lower-ranked substitute', t => {
  t.mock.method(lessons,'resolveProject',()=>({project:'global',source:'fixture'}));
  t.mock.method(lessons,'readLessons',()=>[sample(long,'long',true),sample(short,'short',false)]);
  const cfg = JSON.parse(JSON.stringify(config.DEFAULTS));
  cfg.session.invite = false;
  t.mock.method(config,'settings',()=>cfg);
  for (const cap of [230,750,1500]) {
    cfg.session.total_chars = cap;
    const output = session.build('/tmp','codex');
    assert.ok(output.text.length <= cap);
    if (output.shown.length) assert.ok(output.text.includes(long));
    else assert.ok(!output.text.includes('Always retain') && !output.text.includes(short));
    if (cap === 1500) assert.ok(output.text.includes(long));
    assert.equal(output.counts.lessons,output.shown.length);
  }
});

test('T02: automatic lookup omits oversized ranked rules and does not mark or count them', t => {
  t.mock.method(lessons,'resolveProject',()=>({project:'global',source:'fixture'}));
  const search = require('../lib/search.cjs');
  const hits = [sample(long,'long',true),sample(short,'short',false)].map(x=>({...x,id:x.meta.id,version:1,status:'approved',signature_match:true,snippet:x.rule}));
  t.mock.method(search,'search',()=>({terms:['audit'],hits,meaning:'off'}));
  let logged;
  t.mock.method(search,'logUse',(_,result)=>{logged=result.hits;});
  delete require.cache[require.resolve('../lib/lookup.cjs')];
  const {lookup} = require('../lib/lookup.cjs');
  const cfg = JSON.parse(JSON.stringify(config.DEFAULTS));
  t.mock.method(config,'settings',()=>cfg);
  for (const cap of [230,750,1500]) {
    cfg.lookup.chars = cap;
    const seen = new Set();
    const text = lookup('first-prompt',{prompt:'audit',cwd:'/tmp'},{seen});
    assert.ok(text.length <= cap);
    if (seen.size) assert.ok(text.includes(long));
    else assert.ok(!text.includes('Always retain') && !text.includes(short));
    assert.equal(logged.length,seen.size);
    if (cap === 1500) assert.ok(text.includes(long));
  }
  cfg.lookup.chars = 230;
  const errorText = lookup('tool-failure',{error:'audit',cwd:'/tmp'},{});
  assert.ok(errorText.length <= 230);
  assert.ok(!errorText.includes('Always retain'));
  assert.equal(logged.length,0);
  delete require.cache[require.resolve('../lib/lookup.cjs')];
});

function childSave(file, key) {
  return new Promise((resolve,reject)=>{
    const src = 'require(' + JSON.stringify(path.resolve(__dirname,'../lib/delivery.cjs')) + ').save(process.argv[1],{started:true,answered:true,seen:[process.argv[2]]},false)';
    const p = spawn(process.execPath,['-e',src,file,key],{stdio:'ignore'});
    p.on('error',reject);
    p.on('exit',code=>code===0?resolve():reject(new Error('child exit '+code)));
  });
}

test('T03: concurrent marker saves union fingerprints across processes, and explicit reset replaces them', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'zakera-marker-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const file=path.join(tmp,'zakera-v1-'+ 'a'.repeat(64)+'.json');
  await Promise.all([childSave(file,'b'.repeat(64)),childSave(file,'c'.repeat(64)),childSave(file,'d'.repeat(64))]);
  assert.deepEqual(delivery.load(file).seen.sort(),['b','c','d'].map(x=>x.repeat(64)));
  delivery.save(file,{started:true,answered:false,seen:['e'.repeat(64)]},true);
  assert.deepEqual(delivery.load(file).seen,['e'.repeat(64)]);
  assert.equal(delivery.load(file).answered,false);
});

test('T03: a live lock bounds the wait and an empty abandoned lock is recoverable', t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'zakera-lock-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const file=path.join(tmp,'zakera-v1-'+ 'a'.repeat(64)+'.json');
  const lock=file+'.lock';
  fs.mkdirSync(lock);
  const owner = path.join(lock,process.pid+'-00000000-0000-0000-0000-000000000000');
  fs.writeFileSync(owner,'');
  const old=new Date(Date.now()-120000);
  fs.utimesSync(lock,old,old);
  const started=Date.now();
  delivery.save(file,{started:true,seen:['b'.repeat(64)]},false);
  assert.ok(Date.now()-started<2000);
  assert.ok(!fs.existsSync(file));
  fs.unlinkSync(owner);
  fs.utimesSync(lock,old,old);
  delivery.save(file,{started:true,seen:['c'.repeat(64)]},false);
  assert.deepEqual(delivery.load(file).seen,['c'.repeat(64)]);
  assert.ok(!fs.existsSync(lock));
});

test('T03: concurrent saves recover a stale empty legacy lock without stealing a populated active lock', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'zakera-stale-lock-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const file=path.join(tmp,'zakera-v1-'+ 'a'.repeat(64)+'.json');
  fs.mkdirSync(file+'.lock');
  const old=new Date(Date.now()-120000);
  fs.utimesSync(file+'.lock',old,old);
  await Promise.all(['b','c','d','e','f'].map(x=>childSave(file,x.repeat(64))));
  assert.deepEqual(delivery.load(file).seen.sort(),['b','c','d','e','f'].map(x=>x.repeat(64)));
  assert.deepEqual(fs.readdirSync(tmp),[path.basename(file)]);
});

test('T03: dead synthetic owner is recovered after expiry; abandoned staging directory is cleaned', async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'zakera-dead-lock-'));
  t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
  const file=path.join(tmp,'zakera-v1-'+ 'a'.repeat(64)+'.json');
  const proc=spawn(process.execPath,['-e','setInterval(()=>{}, 1000)'],{stdio:'ignore'});
  const identity=proc.pid+'-00000000-0000-0000-0000-000000000000';
  const lock=file+'.lock',stage=lock+'.stage-'+identity;
  for (const dir of [lock,stage]) { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir,identity),''); }
  const exited=new Promise(resolve=>proc.once('exit',resolve));
  proc.kill(); await exited;
  const old=new Date(Date.now()-120000);
  for (const dir of [lock,stage]) fs.utimesSync(dir,old,old);
  await Promise.all(['b','c','d'].map(x=>childSave(file,x.repeat(64))));
  assert.deepEqual(delivery.load(file).seen.sort(),['b','c','d'].map(x=>x.repeat(64)));
  delivery.cleanup(tmp);
  assert.deepEqual(fs.readdirSync(tmp),[path.basename(file)]);
});
