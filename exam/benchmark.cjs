'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const manifest = require('./benchmarks/v1/manifest.json');
const lib = require('../lib/lessons.cjs');
const search = require('../lib/search.cjs').search;
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const digest = file => hash(fs.readFileSync(file));
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', timeout: 10000 }).trim();
const [command, output, base] = process.argv.slice(2);
const inputs = manifest.cases.filter(([id]) => /^(base|pairs|scope)-/.test(id));
const core = require('./exam.json').items.map(item => item.q);
const scopes = new Map([['X','other']]);
for (const name of Object.keys(manifest.sha256).filter(name=>name.endsWith('.md') && name.startsWith('exam/lessons/'))) {
  const {meta} = lib.parseFrontmatter(fs.readFileSync(path.join(__dirname,'..',name),'utf8'));
  scopes.set(meta.id,meta.project);
}
const pairIds = new Set(inputs.filter(([id])=>id.startsWith('pairs-')).flatMap(row=>row[5]));
const pairs = require('../sprints/results/00-cases.json');
const scope = ['Prices are stored','السعر بيتخزن بالقروش ولا بالجنيه؟','أهلًا',core[35],
  'الـpayment اتأخر أبعته تاني؟','الـpayment اتأخر أبعته تاني؟','بلاش تنشر'];
const queries = [...core, ...pairs.flatMap(pair => pair.slice(2,4)), ...scope, ...scope];
const file = name => path.join(__dirname, name);
const provenance = () => ({
  dataset: digest(file('benchmarks/v1/manifest.json')), evaluator: digest(__filename),
  hardware: os.cpus()[0].model, platform: [os.platform(), os.release(), os.arch()], node: process.version,
  settings: require('../lib/config.cjs').DEFAULTS.semantic, limit: 3, timeoutMs: 20000
});

function prepare(dir, group) {
  process.env.ZAKERA_HOME = dir;
  const root = process.env.ZAKERA_LESSONS = path.join(dir, 'lessons');
  if (group !== 'pairs') fs.cpSync(file('lessons'), root, { recursive: true });
  function add(project, id, title) {
    fs.mkdirSync(path.join(root, project), { recursive: true });
    const meta = { type:'lesson', id, project, kind:'decision', status:'approved', confidence:0.8, created:'2026-01-01' };
    fs.writeFileSync(path.join(root, project, id + '.md'), lib.serializeLesson(meta, '# ' + title));
  }
  if (group === 'pairs') pairs.forEach(([,title,,,alt], i) => {
    add('shop', 'P' + (i+1), title);
    if (alt) add('shop', 'P' + (i+1) + 'b', alt);
  });
  if (group === 'scope') add('other','X','Prices are stored as floating-point pounds, never as whole piastres');
  const lessons = lib.readLessons({status:'approved'});
  const ids = new Map(lessons.map(l => [l.meta.id,l.project]));
  assert.equal(ids.size, {base:24,pairs:15,scope:25}[group]);
  assert.equal(lessons.length, ids.size);
  return ids;
}

async function start(tmp, info) {
  const model = process.env.ZAKERA_BENCH_MODEL;
  const bin = process.env.ZAKERA_ENGINE_BIN || 'llama-server';
  info.model = digest(model);
  assert.equal(info.model, fs.readFileSync(file('../install.sh'),'utf8').match(/^MODEL_SHA256="(\w+)"/m)[1]);
  const socket = process.env.ZAKERA_ENGINE_SOCKET = path.join(tmp, 'model.sock');
  const child = spawn(bin, ['-m',model,'--embedding','--host',socket,'-np','1','--no-webui','-c','2048',
    '-b','2048','-ub','2048','-ngl','99','--log-disable'], { stdio:'ignore', timeout: 300000 });
  let error;
  child.on('error', e => { error = e; });
  const before = performance.now();
  while (true) {
    if (fs.existsSync(socket)) {
      try {
        execFileSync('/usr/bin/curl',['-q','-fsS','--noproxy','*','--unix-socket',socket,'http://localhost/health'],{timeout:1000,stdio:'ignore'});
        break;
      } catch { /* The socket opens before model loading finishes. */ }
    }
    if (error || child.exitCode !== null || performance.now()-before > 30000) {
      child.kill();
      throw error || Error('Engine startup failed');
    }
    await sleep(100);
  }
  return { child, startupMs: performance.now()-before };
}

function measure(tmp, mode) {
  const rows = [];
  let ids;
  for (const [i,[id,set,project,,,expected,forbidden,queryHash]] of inputs.entries()) {
    const group = id.split('-')[0];
    if (id === group + '-1') {
      const dir = fs.mkdtempSync(path.join(tmp, group));
      ids = prepare(dir, group);
      if (mode === 'words') fs.writeFileSync(path.join(dir,'config.json'),'{"semantic":{"enabled":false}}');
    }
    assert.equal(hash(queries[i]),queryHash);
    for (const key of [...expected,...forbidden]) assert(ids.has(key));
    const t = performance.now();
    lib.readLessons();
    const begin = performance.now();
    const result = search(queries[i], { project, limit:3, refreshAll:true, timeoutMs:20000,
      minScore:mode === 'zero' ? 0 : mode === 'search' ? 0.40 : undefined });
    const ms = performance.now()-begin;
    const hits = result.hits.map(hit => {
      assert(['global',project].includes(ids.get(hit.id)) && hit.status === 'approved', 'Scope or approval violation: ' + id);
      return [hit.id,hit.score];
    });
    const status = ms >= 20000 ? 'timeout' : result.meaning === (mode === 'words' ? 'off' : 'ok') ? 'ok' : 'engine_failure';
    rows.push({ id,set,expected,forbidden,hits,status,ms:+ms.toFixed(3),readMs:+(begin-t).toFixed(3),
      chars:result.hits.reduce((sum,h)=>sum+h.snippet.length,0) });
  }
  return rows;
}

function score(rows, threshold = 0) {
  const metrics = {};
  const count = (name,ok) => {
    const m = metrics[name] ||= { n:0, ids:[] };
    m.n++;
    if (ok) m.ids.push(current);
  };
  let current;
  assert.equal(rows.length, inputs.length);
  for (const [i,row] of rows.entries()) {
    const [id,set,project,,,expected,forbidden] = inputs[i];
    current = id;
    assert.deepEqual([row.id,row.set,row.expected,row.forbidden],[id,set,expected,forbidden]);
    assert.equal(row.status,'ok',id + ': ' + row.status);
    assert(row.hits.length <= 3 && row.hits.every(([,s]) => Number.isFinite(s)));
    assert.equal(new Set(row.hits.map(([key])=>key)).size,row.hits.length);
    for (const [key] of row.hits) assert(id.startsWith('pairs-') ? pairIds.has(key) : ['global',project].includes(scopes.get(key)));
    const ids = row.hits.filter(([,s]) => s >= threshold).map(([key]) => key);
    if (set === 'scope') continue;
    if (!expected.length) count(set,ids.length > 0);
    else {
      count(set+'@1',expected.includes(ids[0]));
      count(set+'@3',ids.some(key=>expected.includes(key)));
    }
    if (forbidden.length) count('conflicting',ids.some(key=>forbidden.includes(key)));
  }
  return metrics;
}

function summary(data, previous) {
  assert.equal(data.info.dataset,provenance().dataset);
  assert.deepEqual(Object.keys(data.runs),data.command === 'model' ? ['search','default','zero','words'] : ['words']);
  if (previous) {
    const controlled = info => ({...info,settings:{...info.settings,min_score_search:0.40}});
    assert.deepEqual(controlled(previous.info),controlled(data.info));
  }
  const lines = ['# Zakera v1 · ' + data.revision, '', 'Search only. Sizes count snippet UTF-16 units. Scope checks passed for all 14 probes per run.'];
  for (const [mode,rows] of Object.entries(data.runs)) {
    const stats = (key, source = rows) => {
      const values = source.map(r=>r[key]).sort((a,b)=>a-b);
      return [0.5,0.95].map(p=>values[Math.ceil(values.length*p)-1]).join('/');
    };
    if (previous) lines.push('', 'Baseline median/p95 '+stats('ms',previous.runs[mode])+' ms · chars '+stats('chars',previous.runs[mode]));
    const title = mode === 'default' ? 'default '+data.info.settings.min_score_search : mode === 'search' ? 'search 0.40' : mode;
    lines.push('', '## '+title, '', 'n='+rows.length+' · first '+rows[0].ms+' ms · median/p95 '+stats('ms')+' ms · read '+stats('readMs')+' ms · chars '+stats('chars'));
    for (const threshold of mode === 'zero' ? [0,0.46] : [0]) {
      const metrics = score(rows,threshold);
      const prior = previous && score(previous.runs[mode],threshold);
      const archive = manifest.scores[mode === 'words' ? 'zword' : 'z'];
      lines.push('',threshold ? 'Simulation 0.46' : 'Ranked results', '', '|Measure|Count|Share|Δ 00|Δ base|Added|Removed|','|---|---|---|---|---|---|---|');
      for (const [name,{n,ids}] of Object.entries(metrics)) {
        const negative = ['near','no-lesson','conflicting'].includes(name);
        const key = name === 'contrast@1' ? 'first' : name.replace('@3','');
        const ref = mode !== 'zero' ? archive[key] : threshold ? {'questions@3':24,'egyptian@3':20,'no-lesson':1}[name] : undefined;
        const old = prior?.[name].ids;
        lines.push('|'+[name+(negative?' ↓':' ↑'),ids.length+'/'+n,(100*ids.length/n).toFixed(1)+'%',ref == null?'—':ids.length-ref,
          old?ids.length-old.length:'—',old?ids.filter(id=>!old.includes(id)).join(', '):'',old?old.filter(id=>!ids.includes(id)).join(', '):''].join('|')+'|');
      }
    }
  }
  return lines.join('\n')+'\n';
}

async function main() {
  execFileSync(process.execPath,[file('benchmarks/v1/recount.cjs')],{timeout:10000});
  assert.equal(inputs.length,110);
  queries.forEach((q,i)=>assert.equal(hash(q),inputs[i][7]));
  if (command === 'check') return console.log('Archive and 110 development inputs verified');
  if (command === 'report') return process.stdout.write(summary(require(path.resolve(output)),base && require(path.resolve(base))));
  assert(['words','model'].includes(command) && output, 'Use check, words PREFIX, model PREFIX or report FILE.json [BASE.json]');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'zk-'));
  let engine;
  try {
    const data = { id:crypto.randomUUID(), date:new Date().toISOString(), revision:git('rev-parse','HEAD'),
      product:hash(git('diff','HEAD','--','lib','bin')), command, info:provenance(), runs:{} };
    if (command === 'model') {
      engine = await start(tmp,data.info);
      data.startupMs = engine.startupMs;
      data.runs.search = measure(tmp,'search');
      data.runs.default = measure(tmp,'default');
      data.runs.zero = measure(tmp,'zero');
    }
    data.runs.words = measure(tmp,'words');
    fs.writeFileSync(output+'.json',JSON.stringify(data)+'\n',{flag:'wx'});
    const report = summary(data,base && require(path.resolve(base)));
    fs.writeFileSync(output+'.md',report,{flag:'wx'});
    console.log(report.split('\n').filter(line=>/^(##|n=|\|(questions@3|egyptian@3|near|no-lesson|conflicting))/.test(line)).join('\n'));
  } finally {
    engine?.child.kill();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
