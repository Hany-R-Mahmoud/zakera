'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync, spawn } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const manifest = require('./benchmarks/v1/manifest.json');
const measurement = require('./measurement.cjs');
const contrastV2 = require('./contrast-v2.json');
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
    '-b','2048','-ub','2048','-ngl','99','--log-disable'], { stdio:'ignore', timeout: 300000,
    env:{PATH:process.env.PATH,HOME:tmp} });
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

function measure(tmp, mode, extra = false) {
  const rows = [];
  let ids, dir, previousGroup, rules;
  const cases = extra ? contrastV2.items.map(item => [item.id,'contrast-v2','shop','ar-EG','ar',item.expected,item.forbidden,hash(item.q)]) : inputs;
  const asked = extra ? contrastV2.items.map(item => item.q) : queries;
  for (const [i,[id,set,project,,,expected,forbidden,queryHash]] of cases.entries()) {
    const group = extra ? 'pairs' : id.split('-')[0];
    if (group !== previousGroup) {
      dir = fs.mkdtempSync(path.join(tmp, group));
      ids = prepare(dir, group);
      if (mode === 'words') fs.writeFileSync(path.join(dir,'config.json'),'{"semantic":{"enabled":false}}');
      rules = new Map(lib.readLessons({status:'approved'}).map(lesson=>[lesson.meta.id,lesson.rule]));
      previousGroup = group;
    }
    assert.equal(hash(asked[i]),queryHash);
    for (const key of [...expected,...forbidden]) assert(ids.has(key));
    const t = performance.now();
    lib.readLessons();
    const begin = performance.now();
    const result = search(asked[i], { project, limit:3, refreshAll:true, timeoutMs:20000,
      minScore:mode === 'zero' ? 0 : mode === 'search' ? 0.40 : undefined });
    const ms = performance.now()-begin;
    const hits = result.hits.map(hit => {
      assert(['global',project].includes(ids.get(hit.id)) && hit.status === 'approved', 'Scope or approval violation: ' + id);
      return [hit.id,hit.score];
    });
    const status = ms >= 20000 ? 'timeout' : result.meaning === (mode === 'words' ? 'off' : 'ok') ? 'ok' : 'engine_failure';
    const candidatesBefore = [...ids].filter(([,scope])=>['global',project].includes(scope)).map(([key])=>key);
    const row = { id,set,expected,forbidden,querySHA256:queryHash,hits,status,ms:+ms.toFixed(3),readMs:+(begin-t).toFixed(3),
      chars:result.hits.reduce((sum,h)=>sum+h.snippet.length,0), candidatesBefore,
      candidateIds:result.hits.map(hit=>hit.id) };
    if (mode === 'zero') row.simulation046 = {kind:'score-filter-only',
      before:row.candidateIds,after:hits.filter(([,score])=>score>=0.46).map(([key])=>key)};
    if (mode === 'default' || mode === 'words') {
      row.hook = measurement.hook(dir,asked[i],rules,mode,i,project);
      row.hook.candidatesBefore = candidatesBefore;
      assert(row.hook.emittedIds.every(key=>candidatesBefore.includes(key)), 'Hook scope violation: '+id);
    }
    rows.push(row);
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
  if (data.info.measurement) return currentSummary(data,previous);
  assert(!previous?.info.measurement,'Legacy archive cannot be compared with reproducible schema 2');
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

function validateCurrent(data) {
  const info = data.info.measurement;
  assert.equal(info.schema,2);
  assert.deepEqual(info.protocol,measurement.protocol,'Unsupported measurement protocol');
  assert.equal(info.command,data.command);
  assert.equal(info.snapshot.revision,data.revision);
  assert.deepEqual(info.settings.semantic,data.info.settings);
  assert.equal(hash(JSON.stringify(info.snapshot.product)),data.product,'Product content manifest mismatch');
  assert.deepEqual(Object.keys(data.runs),data.command === 'model' ? ['search','default','zero','words'] : ['words']);
  assert.equal(data.contrastV2.version,contrastV2.version);
  assert.deepEqual(Object.keys(data.contrastV2.runs),Object.keys(data.runs));
  for (const [group,runs] of [['v1',data.runs],['v2',data.contrastV2.runs]]) {
    for (const [mode,rows] of Object.entries(runs)) {
      if (group === 'v1') score(rows);
      assert.equal(rows.length,group === 'v1' ? 110 : contrastV2.items.length);
      for (const [i,row] of rows.entries()) {
        const spec = group === 'v1' ? {id:inputs[i][0],expected:inputs[i][5],forbidden:inputs[i][6],queryHash:inputs[i][7]}
          : {...contrastV2.items[i],queryHash:hash(contrastV2.items[i].q)};
        assert.deepEqual([row.id,row.expected,row.forbidden,row.querySHA256],[spec.id,spec.expected,spec.forbidden,spec.queryHash]);
        assert.equal(row.status,'ok',row.id+': '+row.status);
        assert(row.hits.length<=3 && row.hits.every(([id,s])=>row.candidatesBefore.includes(id) && Number.isFinite(s)));
        assert.equal(new Set(row.candidatesBefore).size,row.candidatesBefore.length);
        assert.equal(new Set(row.hits.map(([id])=>id)).size,row.hits.length);
        assert.deepEqual(row.candidateIds,row.hits.map(([id])=>id));
        for (const key of ['ms','readMs','chars']) assert(Number.isFinite(row[key]) && row[key]>=0);
        if (mode === 'zero') assert.deepEqual(row.simulation046,{kind:'score-filter-only',
          before:row.candidateIds,after:row.hits.filter(([,s])=>s>=0.46).map(([id])=>id)});
        if (mode === 'default' || mode === 'words') {
          assert.equal(row.hook.status,'ok',row.id+': hook '+row.hook.status);
          assert.equal(row.hook.exitCode,0);
          assert.equal(row.hook.chars,row.hook.text.length);
          assert.equal(row.hook.text,row.hook.stdout ? JSON.parse(row.hook.stdout).hookSpecificOutput.additionalContext : '');
          assert(Number.isFinite(row.hook.ms) && row.hook.ms >= 0);
          assert.deepEqual(row.hook.hostReceipt,{status:'not-measured',ids:null});
          assert.deepEqual(row.hook.candidatesBefore,row.candidatesBefore);
          assert(row.hook.emittedIds.every(id=>row.candidatesBefore.includes(id)));
          assert(row.hook.chars<=info.settings.lookup.chars);
        }
      }
    }
  }
}

function currentMetrics(data) {
  const result = {};
  for (const [mode,rows] of Object.entries(data.runs)) {
    result['v1/'+mode] = score(rows);
    if (mode === 'zero') result['v1/simulation-0.46'] = score(rows,0.46);
    if (mode === 'default' || mode === 'words') {
      // Full rule text in captured CLI output, never inferred from search scores.
      result['v1/'+mode+'-hook-stdout'] = score(rows.map(row=>({...row,hits:row.hook.emittedIds.map(id=>[id,1])})));
    }
  }
  for (const [mode,rows] of Object.entries(data.contrastV2.runs)) {
    const routes = {[mode]:row=>row.candidateIds};
    if (mode === 'zero') routes['simulation-0.46'] = row=>row.simulation046.after;
    if (mode === 'default' || mode === 'words') routes[mode+'-hook-stdout'] = row=>row.hook.emittedIds;
    for (const [route,idsOf] of Object.entries(routes)) result['v2/'+route] = {
      'contrast@3':{n:rows.length,ids:rows.filter(row=>idsOf(row).some(id=>row.expected.includes(id))).map(row=>row.id)},
      conflicting:{n:rows.length,ids:rows.filter(row=>idsOf(row).some(id=>row.forbidden.includes(id))).map(row=>row.id)},
    };
  }
  return result;
}

function currentSummary(data, previous) {
  validateCurrent(data);
  if (previous) {
    measurement.compare(data.info.measurement,previous.info.measurement);
    validateCurrent(previous);
  }
  const lines = ['# Zakera measurement schema 2 · '+data.revision,'',
    'v1 remains 110 cases per route. Egyptian contrast v2 is a separate development set (6 cases, provisional labels).',
    'Hook stdout is captured from the real CLI, with full-rule coverage. Host receipt is NOT MEASURED; no host was invoked.',
    measurement.protocol.zero,
    'Simulation 0.46 filters zero-search scores only; it is neither default search nor hook delivery.',
    'Content fingerprints include tracked and untracked runtime inputs. '+(data.info.measurement.snapshot.dirty ? 'Working tree DIRTY: not a frozen release candidate.' : 'Working tree clean.'),
    'Timing: search includes cold index work on the first case of each fixture group. Hook subprocess wall time is separate; no speed comparison is claimed.',''];
  const metrics = currentMetrics(data);
  const old = previous && currentMetrics(previous);
  for (const [mode,rows] of Object.entries(data.runs)) {
    const timing = (label,samples) => {
      const sorted = samples.map(row=>row.ms).sort((a,b)=>a-b);
      lines.push(`${label}: n=${samples.length}, first ${samples[0].ms} ms, p50/p95 ${sorted[Math.ceil(sorted.length/2)-1]}/${sorted[Math.ceil(sorted.length*0.95)-1]} ms, ${samples.reduce((n,r)=>n+r.chars,0)} total UTF-16 units.`,'');
    };
    timing(mode,rows);
    if (rows[0].hook) timing(mode+' hook',rows.map(row=>row.hook));
  }
  for (const [route,groups] of Object.entries(metrics)) {
    lines.push('## '+route,'','|Measure|Count|Δ baseline|Added cases|Removed cases|','|---|---|---|---|---|');
    for (const [name,{n,ids}] of Object.entries(groups)) {
      const prior = old?.[route][name];
      if (prior) assert.equal(prior.n,n,'Incomparable denominator');
      lines.push('|'+[name,ids.length+'/'+n,prior ? ids.length-prior.ids.length : '—',
        prior ? ids.filter(id=>!prior.ids.includes(id)).join(', ') : '',
        prior ? prior.ids.filter(id=>!ids.includes(id)).join(', ') : ''].join('|')+'|');
    }
    lines.push('');
  }
  for (const id of ['pairs-19','pairs-20']) {
    const row = data.runs[data.command === 'model' ? 'default' : 'words'].find(row=>row.id===id);
    lines.push(id+' hook stdout IDs: '+(row.hook.emittedIds.join(', ') || '(none)')+'; host receipt: not measured.');
  }
  return lines.join('\n')+'\n';
}

async function main() {
  execFileSync(process.execPath,[file('benchmarks/v1/recount.cjs')],{timeout:10000});
  assert.equal(inputs.length,110);
  queries.forEach((q,i)=>assert.equal(hash(q),inputs[i][7]));
  assert.equal(new Set(contrastV2.items.map(item=>item.id)).size,contrastV2.items.length);
  assert(contrastV2.items.every(item=>item.q && [...item.expected,...item.forbidden].every(id=>pairIds.has(id))));
  if (command === 'check') return console.log('Archive, 110 v1 inputs and separate Egyptian contrast v2 verified; no model or host measured');
  if (command === 'report') return process.stdout.write(summary(require(path.resolve(output)),base && require(path.resolve(base))));
  assert(['words','model'].includes(command) && output, 'Use check, words PREFIX, model PREFIX or report FILE.json [BASE.json]');
  assert(!fs.existsSync(output+'.json') && !fs.existsSync(output+'.md'),'Output exists; use a new prefix');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'zk-'));
  let engine;
  try {
    process.env.ZAKERA_ENGINE_SOCKET = path.join(tmp,'offline.sock');
    const measured = measurement.provenance(command);
    const data = { id:crypto.randomUUID(), date:new Date().toISOString(), revision:git('rev-parse','HEAD'),
      product:hash(JSON.stringify(measured.snapshot.product)), command, info:{...provenance(),measurement:measured}, runs:{},
      contrastV2:{version:contrastV2.version,runs:{}} };
    if (base) measurement.compare(measured,require(path.resolve(base)).info.measurement);
    if (command === 'model') {
      engine = await start(tmp,data.info);
      data.startupMs = engine.startupMs;
      data.runs.search = measure(tmp,'search');
      data.runs.default = measure(tmp,'default');
      data.runs.zero = measure(tmp,'zero');
    }
    data.runs.words = measure(tmp,'words');
    for (const mode of Object.keys(data.runs)) data.contrastV2.runs[mode] = measure(tmp,mode,true);
    measurement.assertStable(measured);
    fs.writeFileSync(output+'.json',JSON.stringify(data)+'\n',{flag:'wx'});
    const report = summary(data,base && require(path.resolve(base)));
    fs.writeFileSync(output+'.md',report,{flag:'wx'});
    console.log(report.split('\n').filter(line=>/^(##|n=|\|(questions@3|egyptian@3|near|no-lesson|conflicting))/.test(line)).join('\n'));
  } finally {
    engine?.child.kill();
    fs.rmSync(tmp,{recursive:true,force:true});
  }
}
if (require.main === module) main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports = {score,summary,measure,validateCurrent,currentMetrics};
