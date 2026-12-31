'use strict';
const lessons=require('./lessons.cjs');
const integrity=require('./integrity.cjs');
const terminal=require('./terminal.cjs');
const {locked}=require('./lesson-write.cjs');

function main(args) {
  if (args.some(x=>x!=='--baseline')) return 64;
  integrity.load(); // malformed ledger must not be overwritten
  const known=lessons.readLessons();
  const before=integrity.preview(known);
  const conflicts=known.filter(l=>l.meta.integrity==='identity_changed').map(l=>({id:l.meta.id,project:l.project,revision:l.revision}));
  if (!args.includes('--baseline')) {
    process.stdout.write(JSON.stringify({operation:'integrity-preview',legacy_unverified:before.map(({id,project,revision,hash,status})=>({id,project,revision,hash,status})),changes:0,
      ...(conflicts.length && {identity_conflicts:conflicts,next:integrity.identityRecovery})})+'\n');
    return 0;
  }
  if (!terminal.atTerminal()) return 77;
  if (conflicts.length) process.stdout.write(integrity.identityRecovery+'\n');
  // One explicit confirmation per exact record. No bulk automatic trust.
  const accepted=[];
  for (const item of before) {
    if (terminal.confirmed(`Review legacy trust [${item.project}] ${item.id}: ${item.rule}\nType yes to baseline this exact record: `)) accepted.push(item);
  }
  let count=0;
  locked(()=>{
    const fresh=lessons.readLessons();
    for (const item of accepted) {
      const lesson=fresh.find(l=>l.file===item.file && l.project===item.project && l.meta.id===item.id && l.revision===item.revision && l.meta.integrity==='legacy_unverified');
      if (!lesson) throw Error('Lesson changed; review again.');
    }
    for (const item of accepted) {
      integrity.approval(fresh.find(l=>l.file===item.file && l.project===item.project && l.meta.id===item.id && l.revision===item.revision));
      count++;
    }
  });
  process.stdout.write(JSON.stringify({operation:'integrity-baseline',count})+'\n');
  return 0;
}
module.exports={main};
