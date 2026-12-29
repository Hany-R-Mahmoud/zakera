// Run with a fresh isolated HOME, from the repository. See 00-baseline.md.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const [mode, root, projects] = process.argv.slice(2);
const home = process.env.HOME;
assert.equal(home, path.join(root, mode));
const run = fs.mkdtempSync(home + '/run-');
const output = {};
const lessons = require('../../lib/lessons.cjs');
const cases = require('./00-cases.json');
const base = require('../../exam/exam.json').items;
const prompts = ['أهلًا',base[35].q,'الـpayment اتأخر أبعته تاني؟','الـpayment اتأخر أبعته تاني؟','بلاش تنشر'];
const extra = [], pairs = [];
cases.forEach(([set, title, q, near, alt], i) => {
  const id = 'P' + (i+1);
  extra.push({id, title, project:'shop'});
  if (alt) extra.push({id:id+'b', title:alt, project:'shop'});
  pairs.push({set,q,lesson:id},{set:alt ? set : 'near', q:near,lesson:alt ? id+'b' : null});
});
assert.equal(pairs.length,24);
const other = {id:'X',title:'Prices are stored as floating-point pounds, never as whole piastres',project:'other'};
function call(bin,args,cwd,env,input='') {
  return execFileSync(bin,args,{cwd,env,input,encoding:'utf8',timeout:20000,stdio:['pipe','pipe','pipe']});
}
async function prepare(group, docs) {
  const dir = run+'/'+group;
  fs.mkdirSync(dir);
  const env = {PATH:process.env.PATH,HOME:dir};
  const eligible = (d,p) => d.project==='global'||d.project===p;
  if (mode.startsWith('z')) {
    process.env.ZAKERA_HOME = dir;
    process.env.ZAKERA_LESSONS = dir+'/lessons';
    if (mode==='zword') fs.writeFileSync(dir+'/config.json',JSON.stringify({semantic:{enabled:false}}));
    for (const d of docs) {
      fs.mkdirSync(dir+'/lessons/'+d.project,{recursive:true});
      d.file = dir+'/lessons/'+d.project+'/'+(d.name||d.id+'.md');
      fs.writeFileSync(d.file,d.raw||lessons.serializeLesson({type:'lesson',id:d.id,project:d.project,kind:'decision',status:'approved',confidence:0.8,created:'2026-01-01'},'# '+d.title));
    }
    const rows = lessons.readLessons({status:'approved'});
    assert.equal(rows.length,docs.length);
    for (const d of docs) assert.equal(rows.find(r=>r.file===d.file).body.trim(),d.body);
    return (q,project) => {
      const r = require('../../lib/search.cjs').search(q,{project,limit:3,refreshAll:true,timeoutMs:20000});
      if (mode==='z') assert.equal(r.meaning,'ok');
      return r.hits.map(h=>docs.find(d=>d.file===h.file).id);
    };
  }
  if (mode==='e') {
    const eng = (...args)=>call(root+'/eng',args,dir,env);
    const ids = new Map();
    for (const p of ['shop','other']) {
      for (const d of docs.filter(d=>eligible(d,p))) {
        const s=eng('save',d.title,d.text||d.title,'--project',p);
        ids.set(Number(s.match(/#(\d+)/)[1]),d);
      }
    }
    eng('export','export.json','--all');
    const obs = JSON.parse(fs.readFileSync(dir+'/export.json')).observations;
    assert.equal(obs.length,docs.filter(d=>d.project==='global').length+docs.length);
    for (const o of obs) {
      const d=ids.get(o.id);
      assert(eligible(d,o.project));
      assert.equal(o.title,d.title);
      assert.equal(o.content,d.text||d.title);
    }
    return (q,p)=>{
      const args=['search',q,'--project',p,'--limit','3'];
      if (group.endsWith('All')) args.push('--match','all');
      const s=eng(...args);
      const hits=[...s.matchAll(/^\[\d+\] #(\d+)/gm)].map(m=>ids.get(+m[1]).id);
      assert(s.includes('No memories found') || hits.length===Number(s.match(/Found (\d+)/)?.[1]),s);
      return hits;
    };
  }
  assert(['a','avec'].includes(mode));
  const src = root+'/agentmemory/src/';
  const {SearchIndex}=await import(src+'state/search-index.ts');
  const {VectorIndex}=await import(src+'state/vector-index.ts');
  const {HybridSearch}=await import(src+'state/hybrid-search.ts');
  const {LocalEmbeddingProvider}=await import(src+'providers/embedding/local.ts');
  const {observationEmbedText}=await import(src+'state/memory-utils.ts');
  const bm=new SearchIndex(), vec=new VectorIndex(), store=new Map();
  const model=mode==='avec'?new LocalEmbeddingProvider({local_files_only:true}):null;
  const kv={get:async(scope,id)=>store.get(scope+':'+id)};
  const hybrid=new HybridSearch(bm,vec,model,kv,0.4,0.6,0);
  for (const [i,d] of docs.entries()) {
    const o={id:'o'+i,sessionId:d.project,title:d.title,narrative:d.text||'',type:'decision',facts:[],concepts:[],files:[],timestamp:Date.now()};
    store.set('mem:obs:'+d.project+':'+o.id,structuredClone(o));
    const saved=await kv.get('mem:obs:'+d.project,o.id);
    assert.equal(saved.title+'\n'+saved.narrative,d.title+'\n'+(d.text||''));
    bm.add(saved,'observation',d.project);
    if (model) vec.add(o.id,d.project,await model.embed(observationEmbedText(o)));
  }
  const doc=id=>docs[Number(id.slice(1))];
  return async(q,p)=>{
    const accepts=id=>eligible(doc(id),p);
    if (!model) return bm.search(q,3,'all',accepts).map(r=>doc(r.obsId).id);
    const hits=await hybrid.search(q,3,'all',undefined,{project:p,accepts});
    assert(hits.some(h=>h.vectorScore!==0));
    return hits.map(h=>doc(h.observation.id).id);
  };
}
function hooks(docs) {
  const bin=path.resolve(__dirname,'../../bin/zakera.cjs');
  const seq=[];
  for (const project of ['shop','other']) {
    const cwd=projects+'/'+mode+'/'+project;
    fs.mkdirSync(cwd,{recursive:true});
    assert.equal(lessons.resolveProject(cwd).project,project);
    for (const [i,prompt] of ['',...prompts].entries()) {
      const t=performance.now();
      const s=call(process.execPath,[bin,'hook',i?'user-prompt-submit':'session-start','--runtime=claude'],cwd,process.env,JSON.stringify({prompt,cwd,session_id:'s00-'+project}));
      const context=s?JSON.parse(s).hookSpecificOutput.additionalContext:'';
      seq.push({project,i,ms:Math.round(performance.now()-t),chars:[...context].length,ids:docs.filter(d=>context.includes(d.title)).map(d=>d.id)});
    }
  }
  return seq;
}
async function main() {
  const source=path.resolve(__dirname,'../../exam/lessons');
  const original=fs.readdirSync(source,{recursive:true}).filter(f=>f.endsWith('.md')).sort().map(f=>{
    const raw=fs.readFileSync(path.join(source,f),'utf8');
    const {meta,body}=lessons.parseFrontmatter(raw);
    const title=lessons.ruleOf(body);
    return {id:meta.id,project:meta.project,raw,name:path.basename(f),title,body:body.trim(),text:body.slice(body.indexOf('\n')).trim()};
  });
  assert.equal(new Set(original.map(d=>d.id)).size,24);
  for (const set of ['questions','egyptian','no-lesson']) {
    const rows=base.filter(r=>r.set===set);
    assert.equal(rows.length,24);
    if(set!=='no-lesson') assert.deepEqual(new Set(rows.map(r=>r.lesson)),new Set(original.map(d=>d.id)));
  }
  for (const suffix of mode==='e'?['','All']:['']) {
    for (const [name,docs,questions] of [['base',original,base],['pairs',extra,pairs],['scope',[...original,other],[]]]) {
      const group=name+suffix;
      for(const d of docs) d.body??='# '+d.title;
      const search=await prepare(group,docs);
      const rows=output[group]=[];
      if(name==='scope') {
        for (const project of ['shop','other']) {
          for(const q of ['Prices are stored','السعر بيتخزن بالقروش ولا بالجنيه؟',...prompts]) questions.push({project,q,set:'scope'});
        }
        if(mode.startsWith('z')) output.hooks=hooks(docs);
      }
      for(const {q,lesson,set,project='shop'} of questions) {
        if(lesson) assert(docs.some(d=>d.id===lesson));
        const t=performance.now();
        const ids=await search(q,project);
        assert(ids.length<=3 && ids.every(id=>docs.some(d=>d.id===id)));
        rows.push({set,expected:lesson||null,ids,ms:+(performance.now()-t).toFixed(2)});
      }
      console.log(mode,group,rows.length);
    }
  }
  fs.writeFileSync(root+'/'+mode+'.json',JSON.stringify(output));
}
main().catch(e=>{console.error(e);process.exitCode=1});
