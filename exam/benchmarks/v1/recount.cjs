'use strict';
// Sprint 00 saved positional tuples. Bind each tuple to its original input before scoring.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
const read = file => fs.readFileSync(path.join(root, file));
const digest = data => createHash('sha256').update(data).digest('hex');
const archive = 'sprints/results/00-';
const files = ['exam/exam.json', 'exam/holdout.json', ...['cases.json','runs.json','run.cjs','baseline.md'].map(s => archive+s), 'exam/benchmarks/v1/recount.cjs'];
const scopes = new Map();
for (const name of fs.readdirSync(path.join(root, 'exam/lessons'), {recursive:true}).sort()) {
  if (!name.endsWith('.md')) continue;
  const file = 'exam/lessons/'+name.split(path.sep).join('/');
  files.push(file);
  const id = read(file).toString().match(/^id: (.+)$/m)[1];
  assert(!scopes.has(id));
  scopes.set(id, file.split('/')[2]);
}
assert.equal(scopes.size, 24);
const core = JSON.parse(read(files[0])).items;
const holdout = JSON.parse(read(files[1])).items;
const pairs = JSON.parse(read(archive+'cases.json')).flatMap(([set,,q,near,alt],i) => {
  const id = `P${i+1}`;
  return [{set,q,lesson:id,avoid:alt ? id+'b' : null}, {set:alt ? set : 'near',q:near,lesson:alt ? id+'b' : null,avoid:alt ? id : null}];
});
const prompts = ['أهلًا',core[35].q,'الـpayment اتأخر أبعته تاني؟','الـpayment اتأخر أبعته تاني؟','بلاش تنشر'];
const scope = ['shop','other'].flatMap(project => ['Prices are stored','السعر بيتخزن بالقروش ولا بالجنيه؟',...prompts].map((q,i) => ({project,q,set:'scope',lesson:[project==='shop'?'L-ex17':'X',project==='shop'?'L-ex17':'X',null,'L-ex12',project==='shop'?'L-ex18':null,project==='shop'?'L-ex18':null,null][i]})));
const hooks = ['shop','other'].flatMap((project,i) => [{project,set:'start',q:'',targets:[...scopes].filter(([,p])=>p==='global'||p===project).map(([id])=>id).concat(i?['X']:[])},...scope.slice(i*7+2,i*7+7).map(row=>({...row,set:'prompt'}))]);
const groups = {base:core,pairs,scope,hooks,holdout};
assert.deepEqual(Object.values(groups).map(rows=>rows.length),[72,24,14,12,36]);
const cases = [];
for (const [group,rows] of Object.entries(groups)) rows.forEach(({q,set,project='shop',lesson,targets,avoid},i) => {
  const lang = set==='start'?'none':set==='mixed'?'mixed':set==='msa'?'ar':/\p{Script=Arabic}/u.test(q)?(/[a-z]/i.test(q)?'mixed':'ar-EG'):'en';
  const to = set==='en'||set==='contrast'?'ar':'en';
  if (lesson && group!=='pairs') assert(lesson==='X'||scopes.has(lesson));
  cases.push([`${group}-${i+1}`,set,project,lang,lesson?to:'none',targets??(lesson?[lesson]:[]),avoid?[avoid]:[],digest(q)]);
});
const runs = JSON.parse(read(archive+'runs.json'));
const scores = {};
for (const [mode,run] of Object.entries(runs)) {
  const score = {questions:0,egyptian:0,'no-lesson':0,msa:0,en:0,mixed:0,contrast:0,near:0,first:0,conflicting:0,leaks:0};
  for (const group of ['base','pairs','scope']) {
    assert.equal(run[group].length,groups[group].length);
    run[group].forEach(([ids,ms],i)=>{
      const {set,lesson,avoid,project} = groups[group][i];
      assert(ids.length<=3 && Number.isFinite(ms));
      for (const id of ids) assert(group==='pairs'?pairs.some(row=>row.lesson===id):scopes.has(id)||(group==='scope'&&id==='X'));
      if (group==='scope') score.leaks += Number(ids.some(id=>!['global',project].includes(id==='X'?'other':scopes.get(id))));
      else score[set] += Number(lesson?ids.includes(lesson):ids.length>0);
      if (avoid) { score.first += Number(ids[0]===lesson); score.conflicting += Number(ids.includes(avoid)); }
    });
  }
  scores[mode]=score;
}
assert.deepEqual(Object.values(scores.z),[24,23,9,3,3,3,6,9,6,6,0]);
assert.deepEqual(runs.z.hooks.map(([ids])=>ids.length),[24,0,0,0,0,0,17,0,0,0,0,0]);
const manifest = {version:1,reference:'1b9bd0736299d3e8fb061f24dbfbd59aae004639',tree:'Isolated reference for z/zword; Sprint 00 runner, cases and archive were untracked additions. Recount after local 01/02 edits; product code not loaded.',limit:3,minScore:0.4,sha256:Object.fromEntries(files.map(file=>[file,digest(read(file))])),scores,columns:['id','set','project','queryLanguage','targetLanguage','expected','forbidden','querySHA256'],cases};
if (process.argv[2]==='--print') console.log(JSON.stringify(manifest,null,2));
else { assert.deepEqual(manifest,JSON.parse(read('exam/benchmarks/v1/manifest.json'))); console.table(scores); }
