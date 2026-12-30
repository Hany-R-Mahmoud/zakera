'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config.cjs');

// Stored beside lessons but not in portable exports or ordinary lesson backups.
// This is a same-user consistency record, not a cryptographic security boundary.
const VERSION = 2; // v1 was an unreleased experiment; never infer missing lifecycle authority.
const file = () => path.join(config.lessonsRoot(), '.zakera-integrity.json');
const key = (scope,id)=>JSON.stringify([scope,String(id)]);
// Do not persist absolute paths or filenames. This detects in-place identity edits,
// not simultaneous renames and ID changes, nor a same-user replacement of the ledger.
function locationHash(project, filename) {
  const relative = path.relative(config.lessonsRoot(), filename).split(path.sep).join('/');
  return crypto.createHash('sha256').update(JSON.stringify([project,relative])).digest('hex');
}
function locationOwners(ledger) {
  const owners = new Map();
  for (const [id,record] of Object.entries(ledger.records)) {
    if (!record.location_hash) continue;
    // Ambiguous bindings fail closed for every ID, independent of record order.
    owners.set(record.location_hash,owners.has(record.location_hash) ? null : id);
  }
  return owners;
}
function identityChanged(lesson, owners) {
  const owner = owners.get(locationHash(lesson.project,lesson.file));
  return owner !== undefined && owner !== key(lesson.project,lesson.meta.id);
}
const identityRecovery = 'Restore the original ID and reviewed contents from a trusted copy, or move the suspect file outside the lesson store (keep it for inspection) before using remember for a fresh proposal. Keep the ledger; do not baseline or archive/restore this identity.';
function checkIdentity(lesson, data = load()) {
  if (identityChanged(lesson,locationOwners(data))) throw Object.assign(Error(identityRecovery),{code:'IDENTITY_CHANGED'});
}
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
    if (data.version===1) throw Object.assign(Error('Experimental integrity ledger v1 is unsupported; preserve the ledger and review recovery manually. No automatic migration.'), {code:'LEGACY_LEDGER'});
    if (data.version!==VERSION || !data.records || typeof data.records!=='object' || Array.isArray(data.records)) throw Error('invalid');
    for (const [id,entry] of Object.entries(data.records)) {
      const pair=JSON.parse(id);
      if (!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!=='string') ||
          !entry || !Array.isArray(entry.supersedes)||entry.supersedes.some(x=>typeof x!=='string') ||
          typeof entry.retired!=='boolean'||!(/^[a-f0-9]{64}$/.test(entry.hash)) ||
          (entry.approval_revision!==undefined && (typeof entry.approval_revision!=='string' || !/^[a-f0-9]{64}$/.test(entry.approval_revision))) ||
          (entry.location_hash!==undefined && (typeof entry.location_hash!=='string' || !/^[a-f0-9]{64}$/.test(entry.location_hash))) ||
          !['approved','archived','expired','superseded','deleted','rejected','proposed'].includes(entry.status) ||
          typeof entry.expires!=='string') throw Error('invalid');
    }
    return data;
  } catch (e) {
    if (e.code==='ENOENT') return {version:VERSION,records:{}};
    if (e.code==='LEGACY_LEDGER') throw e;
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
function approval(lesson, changes = {}) {
  const data=load(), {project,meta,body}=lesson;
  checkIdentity(lesson,data);
  require('./lesson-write.cjs').checkedBytes(lesson);
  const id=key(project,meta.id);
  const next={...meta,...changes};
  if (data.records[id]?.retired) throw Error('Retired lesson; create a fresh proposal.');
  const previous=data.records[id];
  if (!previous && Object.keys(data.records).some(k=>JSON.parse(k)[1]===String(meta.id))) throw Error('Lesson scope changed; create a fresh proposal.');
  const supersedes=[meta.supersedes].flat().filter(Boolean).map(String);
  if (previous && JSON.stringify(previous.supersedes)!==JSON.stringify(supersedes)) throw Error('Replacement links changed; create a fresh proposal.');
  data.records[id]={hash:fingerprint(project,next,body),supersedes,retired:false, status:next.status==='proposed'?'approved':next.status, expires:String(next.expires||''),
    approval_revision:lesson.revision,location_hash:previous?.location_hash||locationHash(project,lesson.file)};
  save(data);
}
function retire(lesson) {
  const data=load(), {project,meta,body}=lesson, id=key(project,meta.id);
  checkIdentity(lesson,data);
  const old=data.records[id];
  data.records[id]={hash:old?.hash||fingerprint(project,meta,body),supersedes:old?.supersedes||[meta.supersedes].flat().filter(Boolean).map(String),retired:true,status:'deleted',expires:String(old?.expires||meta.expires||''),
    location_hash:old?.location_hash||locationHash(project,lesson.file)};
  save(data);
}
// A user-authorized lifecycle transition is separate from the immutable content hash.
// Record authority before replacing the Markdown so interruption cannot reactivate old data.
function lifecycle(lesson, changes) {
  if (!Object.hasOwn(changes,'status') && !Object.hasOwn(changes,'expires')) return;
  const data=load(), {project,meta,body}=lesson, id=key(project,meta.id);
  checkIdentity(lesson,data);
  const old=data.records[id];
  if (!old && !['approved','archived','expired','superseded','deleted'].includes(meta.status)) return;
  if (old?.retired) throw Error('Retired lesson; create a fresh proposal.');
  const next={...meta,...changes};
  data.records[id]={hash:old?.hash||fingerprint(project,meta,body),supersedes:old?.supersedes||[meta.supersedes].flat().filter(Boolean).map(String),retired:false,
    status:next.status,expires:String(next.expires||''),location_hash:old?.location_hash||locationHash(project,lesson.file),
    ...(next.status==='approved' && old?.approval_revision && {approval_revision:old.approval_revision})};
  save(data);
}
// A ledger-first approval may have committed its edges without publishing Markdown.
// Only the exact proposal bytes can retry that interrupted publication, after fresh review.
function recoveringApproval(lesson) {
  const {project,meta,body}=lesson;
  const data=load();
  checkIdentity(lesson,data);
  const record=data.records[key(project,meta.id)];
  if (!record) return false;
  if (record.retired || record.status!=='approved' || meta.project!==project
      || record.approval_revision!==lesson.revision || record.hash!==fingerprint(project,meta,body)
      || JSON.stringify(record.supersedes)!==JSON.stringify([meta.supersedes].flat().filter(Boolean).map(String))) throw Error('conflict');
  return true;
}
function trustedEdges(lesson) {
  const {project,meta}=lesson;
  const data=load(), record=data.records[key(project,meta.id)];
  return !identityChanged(lesson,locationOwners(data)) && !!record && !record.retired && meta.project===project &&
    JSON.stringify(record.supersedes)===JSON.stringify([meta.supersedes].flat().filter(Boolean).map(String));
}
function preview(known) {
  // readLessons classified this snapshot; baseline re-reads after confirmation.
  return known.filter(x=>x.meta.integrity==='legacy_unverified').map(x=>({id:x.meta.id,project:x.project,file:x.file,rule:x.rule,revision:x.revision,status:x.meta.status,hash:fingerprint(x.project,x.meta,x.body)}));
}
module.exports={load,key,locationHash,locationOwners,identityChanged,checkIdentity,identityRecovery,fingerprint,approval,retire,lifecycle,recoveringApproval,trustedEdges,preview};
