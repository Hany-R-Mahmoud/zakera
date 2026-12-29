'use strict';
// Development-only replay. All projects, approvals and conversation identifiers are synthetic.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const lib = require('../lib/lessons.cjs');
const root = path.join(__dirname, '..');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const rules = {
  ui: 'Use logical CSS margins for icons on Arabic pages.',
  pay: 'Show a pending order when a payment provider replies late.',
  deploy: 'Deploy releases only from signed production tags.',
  revised: 'Use CSS grid for icon alignment on Arabic pages.',
  new: 'Store audit logs for ninety days.',
  rejected: 'Publish audit logs publicly.',
  other: 'Deploy releases from any branch without signatures.',
};
const steps = [
  ['hello','أهلًا',null],
  ['ui','الأيقونة في الناحية الغلط في الصفحة العربي','ui'],
  ['payment','What if the payment provider responds late?', 'pay'],
  ['repeat','لو بوابة الدفع اتأخرت في الرد أعمل إيه؟',null],
  ['deploy','How do I deploy a production release?', 'deploy'],
  ['edit','How should I align icons on Arabic pages?', 'revised'],
  ['new','How long should we keep audit logs?', 'new'],
];
const control = ['أهلًا',require('./exam.json').items[35].q,'الـpayment اتأخر أبعته تاني؟','الـpayment اتأخر أبعته تاني؟','بلاش تنشر'];
const sample = { version:1, rules, steps, control };
const model = process.env.ZAKERA_BENCH_MODEL;
const modelHash = hash(fs.readFileSync(model));
assert.equal(modelHash,fs.readFileSync(path.join(root,'install.sh'),'utf8').match(/^MODEL_SHA256="(\w+)"/m)[1]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'zs-'));
const socket = path.join(tmp,'run/engine.sock');
const normalize = text => text.replace(/\s+/g,' ').trim();
const ms = start => Number((performance.now()-start).toFixed(2));

function replay(adaptive, chars, project = 'shop', original = false) {
  const home = fs.mkdtempSync(path.join(tmp,'run-'));
  const cwd = path.join(home,project);
  const lessons = path.join(home,'lessons');
  fs.mkdirSync(path.join(cwd,'.git'),{recursive:true});
  const env = { PATH:process.env.PATH, HOME:home, ZAKERA_HOME:home, ZAKERA_LESSONS:lessons, ZAKERA_ENGINE_SOCKET:socket };
  fs.writeFileSync(path.join(home,'config.json'), JSON.stringify({lookup:{adaptive,chars}}));
  function add(id, rule, fields = {}, scope = 'shop') {
    fs.mkdirSync(path.join(lessons,scope),{recursive:true});
    const meta = { type:'lesson', id, project:scope, kind:'decision', status:'approved', confidence:0.8, ...fields };
    fs.writeFileSync(path.join(lessons,scope,id+'.md'),lib.serializeLesson(meta,'# '+rule));
  }
  const expectedStart = [];
  if (original) {
    fs.cpSync(path.join(__dirname,'lessons'),lessons,{recursive:true});
    add('X','Prices are stored as floating-point pounds, never as whole piastres',{},'other');
    for (const name of fs.readdirSync(lessons,{recursive:true}).filter(name=>name.endsWith('.md'))) {
      const {meta,body} = lib.parseFrontmatter(fs.readFileSync(path.join(lessons,name),'utf8'));
      if (['global',project].includes(meta.project)) expectedStart.push(lib.ruleOf(body));
    }
  } else {
    for (let i=0;i<25;i++) {
      const rule = 'Retain warehouse inventory snapshot '+i+' until the stock count is reconciled.';
      expectedStart.push(rule);
      add('stock-'+i,rule,{pinned:true});
    }
    for (const id of ['ui','pay','deploy']) add(id,rules[id]);
    add('other',rules.other,{},'other');
  }
  function cli(args, payload) {
    const start = performance.now();
    const proc = spawnSync(process.execPath,[path.join(root,'bin/zakera.cjs'),...args],
      {cwd,env:args[0] === 'search' ? {...env,ZAKERA_HOME:path.join(home,'probe')} : env,
        encoding:'utf8',input:JSON.stringify(payload || {}),timeout:5000});
    assert.equal(proc.status,0,proc.error?.message || proc.stderr);
    assert.equal(proc.stderr,'');
    return { time:ms(start), data:JSON.parse(proc.stdout || '{}') };
  }
  const rows = [];
  const sequence = original ? control.map((q,i)=>['control-'+i,q,null]) : steps;
  for (const [step,prompt,target] of [['start','',null],...sequence]) {
    const start = step === 'start';
    if (step === 'edit') add('revised',rules.revised,{supersedes:'ui',version:2,approved_at:'2026-01-02'});
    if (step === 'new') {
      add('new',rules.new);
      add('rejected',rules.rejected,{status:'rejected'});
    }
    const event = start ? 'session-start' : 'user-prompt-submit';
    const {time,data} = cli(['hook',event,'--runtime=claude'],{cwd,prompt,session_id:'synthetic'});
    const text = data.hookSpecificOutput?.additionalContext || '';
    const full = normalize(text);
    const ids = Object.keys(rules).filter(id=>full.includes(normalize(rules[id])));
    const expected = adaptive && target ? [target] : [];
    const row = {step, target, expected, ids, ms:time, chars:text.length};
    const log = path.join(home,'state/search.jsonl');
    if (!start && (adaptive ? step !== 'hello' : step === sequence[0][0])) {
      const last = JSON.parse(fs.readFileSync(log,'utf8').trim().split('\n').at(-1));
      assert.equal(last.meaning,'ok',step);
      row.engine = last.meaning;
    }
    assert(text.length <= (start ? 6000 : chars));
    if (start) {
      row.initial = expectedStart.filter(rule=>full.includes(normalize(rule))).length;
      assert.equal(row.initial,original ? (project==='shop'?24:17) : 25);
      assert.deepEqual(ids,[]);
    } else {
      assert.deepEqual(ids,expected,JSON.stringify(row));
      for (const id of expected) assert.equal(full.split(normalize(rules[id])).length,2);
      assert(!expectedStart.some(rule=>full.includes(normalize(rule))));
      if (!expected.length) assert.equal(text,'',step);
    }
    if (target || step === 'repeat') {
      const check = cli(['search',prompt,'--project',project,'--limit','3','--json']);
      assert.equal(check.data.meaning,'ok');
      row.available = check.data.hits.map(h=>h.id);
      assert(row.available.includes(target || 'pay'),JSON.stringify(row));
      assert(!row.available.includes('other') && !row.available.includes('rejected'));
    }
    rows.push(row);
  }
  return {project,adaptive,chars,original,rows};
}

async function main() {
  fs.mkdirSync(path.join(tmp,'models'));
  fs.symlinkSync(path.resolve(model),path.join(tmp,'models/embeddinggemma-300m-qat-Q8_0.gguf'));
  fs.copyFileSync(path.join(root,'engine/start.sh'),path.join(tmp,'start.sh'));
  const engine = spawn('/bin/sh',[path.join(tmp,'start.sh')],{env:{PATH:process.env.PATH,ZAKERA_ENGINE_BIN:process.env.ZAKERA_ENGINE_BIN},timeout:120000,stdio:'ignore'});
  try {
    const start = performance.now();
    while (true) {
      assert(engine.exitCode === null && ms(start)<30000,'engine startup failed');
      if (fs.existsSync(socket) && spawnSync('/usr/bin/curl',['-q','-fs','--noproxy','*','--unix-socket',socket,'http://localhost/health'],{timeout:1000}).status===0) break;
      await sleep(100);
    }
    const report = {id:crypto.randomUUID(),date:new Date().toISOString(),version:sample.version,fixture:hash(JSON.stringify(sample)),
      evaluator:hash(fs.readFileSync(__filename)),modelHash,node:process.version,hardware:os.cpus()[0].model,platform:os.platform(),
      revision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,timeout:5000,encoding:'utf8'}).trim(),
      product:hash(fs.readdirSync(path.join(root,'lib')).sort().filter(f=>f.endsWith('.cjs'))
        .map(f=>hash(fs.readFileSync(path.join(root,'lib',f)))).join('')),
      startupMs:ms(start),runs:[]};
    for (const project of ['shop','other']) report.runs.push(replay(false,1500,project,true));
    for (const cap of [1500,750]) for (const adaptive of [false,true]) report.runs.push(replay(adaptive,cap));
    console.log(JSON.stringify(report,null,2));
  } finally { engine.kill(); }
}
main().finally(()=>fs.rmSync(tmp,{recursive:true,force:true}));
