'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config.cjs');

// Stored beside lessons but not in portable exports or ordinary lesson backups.
// This is a same-user consistency record, not a cryptographic security boundary.
const file = () => path.join(config.lessonsRoot(), '.zakera-integrity.json');
const key = (scope,id)=>JSON.stringify([scope,String(id)]);
function fingerprint(project, meta, body) {
  const text = String(body).replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
  const rule = require('./lessons.cjs').ruleOf(text);
  // Approval covers the emitted rule and explicit retrieval-routing fields, not arbitrary appended
  // notes. Full-file revisions still protect stale decisions and writes.
  const field = name => (text.match(new RegExp('^## ' + name + '\\n(.+)$', 'm')) || [])[1] || '';
  return crypto.createHash('sha256').update(JSON.stringify([
    project, String(meta.project || project), String(meta.id), String(meta.version || 1),
    String(meta.topic_key || ''), String(meta.kind || ''), [meta.supersedes].flat().filter(Boolean),
    rule, field('What happened'), field('Error signature')
  ])).digest('hex');
}
function load() {
  try {
    const data=JSON.parse(fs.readFileSync(file(),'utf8'));
    if (data.version!==1 || !data.records || typeof data.records!=='object' || Array.isArray(data.records)) throw Error('invalid');
    for (const [id,entry] of Object.entries(data.records)) {
      const pair=JSON.parse(id);
      if (!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!=='string') ||
          !entry || !Array.isArray(entry.supersedes)||entry.supersedes.some(x=>typeof x!=='string') ||
          typeof entry.retired!=='boolean'||!(/^[a-f0-9]{64}$/.test(entry.hash))) throw Error('invalid');
    }
    return data;
  } catch (e) {
    if (e.code==='ENOENT') return {version:1,records:{}};
    throw Error('Integrity ledger unreadable; inspect storage before changing trust.');
  }
}
// Caller holds the lesson-store lock. Write before publishing authority: a failed publication
// can suppress a predecessor but can never silently resurrect a superseded lesson.
function save(data) {
  const dest=file(), tmp=dest+'.'+crypto.randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,JSON.stringify(data)+'\n',{flag:'wx',mode:0o600,flush:true});
    fs.renameSync(tmp,dest);
  } finally {fs.rmSync(tmp,{force:true});}
}
function approval(lesson) {
  const data=load(), {project,meta,body}=lesson;
  const id=key(project,meta.id);
  if (data.records[id]?.retired) throw Error('Retired lesson; create a fresh proposal.');
  const previous=data.records[id];
  const supersedes=[meta.supersedes].flat().filter(Boolean).map(String);
  if (previous && JSON.stringify(previous.supersedes)!==JSON.stringify(supersedes)) throw Error('Replacement links changed; create a fresh proposal.');
  data.records[id]={hash:fingerprint(project,meta,body),supersedes,retired:false};
  save(data);
}
function retire(lesson) {
  const data=load(), {project,meta,body}=lesson, id=key(project,meta.id);
  const old=data.records[id];
  data.records[id]={hash:old?.hash||fingerprint(project,meta,body),supersedes:old?.supersedes||[meta.supersedes].flat().filter(Boolean).map(String),retired:true};
  save(data);
}
function preview(known) {
  return known.filter(x=>x.meta.integrity==='legacy_unverified').map(x=>({id:x.meta.id,project:x.project,rule:x.rule,revision:x.revision,hash:fingerprint(x.project,x.meta,x.body)}));
}
module.exports={load,key,fingerprint,approval,retire,preview};
