'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const config = require('./config.cjs');
const lib = require('./lessons.cjs');
const cli = require('./lesson-cli.cjs');
const { locked, replace } = require('./lesson-write.cjs');
const { fold } = require('./words.cjs');

const hash = value => createHash('sha256').update(value).digest('hex');
const keyFor = (kind, sources) => hash(JSON.stringify([kind, sources.map(l => [l.project, path.basename(l.file), l.meta.id, l.revision])]));
const record = key => path.join(config.stateDir(), 'review', key + '.json');
// Mirrors lib/lessons.cjs comparable() so duplicate checks stay precomputed once per scan.
const comparable = rule => String(rule).normalize('NFC').replace(/[٠-٩۰-۹]/g, digit => String(digit.charCodeAt(0) & 15))
  .trim().replace(/\s+/g, ' ').replace(/[.!]$/, '');
const ruleTokens = rule => new Set(lib.normalizeRule(rule).split(' ').filter(token => token.length >= 3));

function sharedOverlap(left, right) {
  if (!left.size || !right.size) return 0;
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  const minSize = small.size;
  // Safe lower bound for shared / minSize >= 0.7 before computing the exact IEEE-754 ratio.
  const minNeeded = Math.max(1, Math.floor(0.7 * minSize));
  let shared = 0;
  let remaining = minSize;
  for (const token of small) {
    if (large.has(token)) shared += 1;
    remaining -= 1;
    if (shared + remaining < minNeeded) return 0;
  }
  return shared / minSize;
}

function due(key) {
  const file = record(key);
  if (!fs.existsSync(file)) return true;
  if (!fs.lstatSync(file).isFile()) throw Error('refused');
  const decision = JSON.parse(fs.readFileSync(file, 'utf8'));
  return decision.until !== 'ignore' && decision.until <= lib.todayISO();
}

function proposalKey(lesson) {
  return keyFor(Array.isArray(lesson.meta.supersedes) ? 'merge' : 'proposal', [lesson]);
}

function proposalDue(lesson) {
  return due(proposalKey(lesson));
}

function facts(lesson) {
  const rule = lib.redact(lesson.rule, Infinity);
  const text = fold(rule.toLowerCase());
  return { id: lesson.meta.id, version: Number(lesson.meta.version || 1), lesson_status: lib.effectiveStatus(lesson.meta),
    source: lib.redact(lesson.meta.source || ''), rule, expires: lesson.meta.expires,
    numbers: text.match(/\d+(?:\.\d+)?/g) || [], pinned: lesson.meta.pinned === 'true',
    negated: /\b(?:no|not|never|don't|cannot|mustn't)\b|(?:^|\s)(?:لا|مش|بلاش|لن|ممنوع|ما\s+\S+ش)(?=\s|$)/u.test(text) };
}

function vectors(lessons, enabled) {
  const engine = require('./semantic.cjs');
  const settings = engine.settings();
  if (!settings) return { status:'disabled' };
  if (!enabled) return { status:'not_requested' };
  const values = [];
  for (let i = 0; i < lessons.length; i += 16) {
    const batch = lessons.slice(i,i+16).map(l => settings.document_prefix + engine.lessonText(l.rule,l.body));
    const result = engine.embed(batch, settings);
    if (!result) return { status:'unavailable' };
    values.push(...result);
  }
  return { status:'available', values };
}

function scan(known, scope, semantic) {
  const local = known.filter(l => l.project === scope && l.meta.status !== 'deleted')
    .sort((a,b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0);
  const counts = {};
  const active = [];
  const candidates = [];
  const decided = new Set(local.map(l => l.meta.merge_key).filter(Boolean));
  const frequencies = new Map();
  for (const l of known) frequencies.set(l.meta.id,(frequencies.get(l.meta.id) || 0) + 1);
  const factCache = new Map();
  const cachedFacts = lesson => {
    let value = factCache.get(lesson);
    if (!value) { value = facts(lesson); factCache.set(lesson, value); }
    return value;
  };
  let bytes = 0;
  function add(kind, sources, reason, extra = {}) {
    const key = keyFor(kind,sources);
    if (decided.has(key) || !due(key)) return;
    const choices = ['defer','ignore'];
    if (kind === 'proposal' || kind === 'merge') choices.push('approve','reject');
    if (sources.length === 2 && kind !== 'semantic' && new Set(sources.map(l=>l.meta.topic_key).filter(Boolean)).size <= 1) choices.push('merge');
    const origins = sources[0].meta.supersedes;
    const merge = kind === 'merge';
    const originals = merge ? local.filter(l => origins.includes(l.meta.id) && frequencies.get(l.meta.id) === 1 && lib.effectiveStatus(l.meta) === 'approved') : [];
    candidates.push({ key, kind, scope, reason, choices, sources:sources.map(cachedFacts),
      active_affected:sources.filter(l=>lib.effectiveStatus(l.meta)==='approved').length,
      active_chars:sources.reduce((n,l)=>n+l.rule.length,0), disk_bytes_freed:0,
      ...(merge && { originals:originals.map(cachedFacts), active_affected:originals.length,
        incomplete_merge: originals.length !== origins.length || originals.length < 2,
        character_delta:sources[0].rule.length-originals.reduce((n,l)=>n+l.rule.length,0) }), ...extra });
  }
  for (const lesson of local) {
    bytes += fs.statSync(lesson.file).size;
    const {meta, rule} = lesson;
    const status = lib.effectiveStatus(meta);
    const issues = [];
    if (meta.type !== 'lesson') issues.push('missing lesson type');
    if (!meta.id || typeof meta.id !== 'string') issues.push('missing or invalid ID');
    else if (frequencies.get(meta.id) !== 1) issues.push('ambiguous ID');
    if (!rule || !/^#[ \t]+\S/m.test(lesson.body)) issues.push('missing rule heading');
    if (meta.project && meta.project !== scope) issues.push('project differs from folder');
    if (!['approved','proposed','rejected','archived','expired','superseded'].includes(status)) issues.push('missing or invalid status');
    if (issues.length) {
      counts.incomplete = (counts.incomplete || 0) + 1;
      add('incomplete',[lesson],issues.join(', '),{ file:path.basename(lesson.file), next:'Correct the Markdown file and rerun clean.' });
      continue;
    }
    counts[status] = (counts[status] || 0) + 1;
    if (meta.status === 'proposed') {
      if (Array.isArray(meta.supersedes)) add('merge',[lesson],'Proposed merge awaiting approval.');
      else add('proposal',[lesson],'Awaiting owner approval.');
    }
    if (status !== 'approved') continue;
    active.push(lesson);
    if (meta.review_after && meta.review_after <= lib.todayISO()) add('due',[lesson],'Review date reached.',{review_after:meta.review_after});
  }
  const analysis = vectors(active, semantic);
  const details = active.map(cachedFacts);
  const numberKeys = details.map(d => d.numbers.join());
  const comparables = active.map(l => comparable(l.rule));
  const tokenSets = active.map(l => ruleTokens(l.rule));
  const dot = analysis.values ? require('./semantic.cjs').dot : null;
  for (let i=0; i<active.length; i++) {
    const a = active[i], left = details[i], leftNumbers = numberKeys[i];
    const leftComp = comparables[i], leftTokens = tokenSets[i], leftTopic = a.meta.topic_key;
    for (let j=i+1; j<active.length; j++) {
      const b = active[j];
      if (leftComp === comparables[j]) {
        add('duplicate',[a,b],'Same rule after safe normalization.');
        continue;
      }
      const topic = leftTopic && leftTopic === b.meta.topic_key;
      if (topic) {
        const right = details[j];
        const different = left.negated !== right.negated || leftNumbers !== numberKeys[j];
        add('conflict',[a,b],different ? 'Numbers or negation differ.' : 'Different rules share a topic key.');
        continue;
      }
      const overlap = sharedOverlap(leftTokens, tokenSets[j]);
      if (overlap >= 0.7) {
        const right = details[j];
        const different = left.negated !== right.negated || leftNumbers !== numberKeys[j];
        if (different) add('conflict',[a,b],'Numbers or negation differ.');
        else add('similar',[a,b],'Shared wording. Compare meaning before deciding.',{overlap});
      } else if (dot) {
        const score = dot(analysis.values[i],analysis.values[j]);
        if (score >= 0.85) add('semantic',[a,b],'Similar meaning only. Check the originals.',{score});
      }
    }
  }
  return { counts, bytes, semantic:analysis.status, candidates };
}

function run(known, scope, opts, result, interactive) {
  const report = scan(known,scope,opts.semantic);
  const pending = report.candidates.length > 0;
  if (!opts.candidate) return result(pending ? 'pending' : 'success',pending ? 'Use review --candidate KEY in this scope.' : 'No reviews due.',report);
  const candidate = report.candidates.find(c => c.key === opts.candidate);
  if (!candidate) return result('conflict','Refresh clean before deciding.');
  const actions = ['ignore','defer','merge'].filter(action => opts[action]);
  if (!actions.length && interactive && candidate.choices.includes('approve')) {
    const lesson = known.find(l => l.meta.id === candidate.sources[0].id && l.project === scope);
    const answer = require('./terminal.cjs').answer(cli.preview(lesson) + 'Type yes to approve, no to reject, Enter to skip: ');
    if (!['yes','no'].includes(answer)) return result('cancelled','Proposal kept for review.');
    const status = answer === 'yes' ? 'approved' : 'rejected';
    if (!cli.setStatus(lesson.meta.id,status,lib.todayISO(),lesson)) throw Error('conflict');
    return result('success','Review the remaining candidates.',{id:lesson.meta.id,version:Number(lesson.meta.version || 1),lesson_status:status});
  }
  if (!actions.length) return result('pending','Choose a review action.',{candidates:[candidate]});
  const [action] = actions;
  if (actions.length !== 1 || !candidate.choices.includes(action)) throw Error('refused');
  const until = opts.defer || 'ignore';
  if (opts.defer && (!/^\d{4}-\d\d-\d\d$/.test(until) || until <= lib.todayISO() || lib.addDays(until,0) !== until)) throw Error('refused');
  return locked(() => {
    const fresh = lib.readLessons({includeIncomplete:true});
    const sources = candidate.sources.map(s => {
      const matches = fresh.filter(l => candidate.kind === 'incomplete'
        ? l.project === scope && path.basename(l.file) === candidate.file : l.meta.id === s.id);
      if (matches.length !== 1 || matches[0].project !== scope || lib.effectiveStatus(matches[0].meta) !== s.lesson_status) throw Error('conflict');
      return matches[0];
    });
    if (keyFor(candidate.kind,sources) !== candidate.key || !due(candidate.key) || fresh.some(l=>l.meta.merge_key===candidate.key)) throw Error('conflict');
    if (action === 'merge') {
      const topic = sources.find(l=>l.meta.topic_key)?.meta.topic_key;
      const proposal = cli.proposeLocked({project:scope,rule:opts.merge,kind:sources[0].meta.kind,source:'review',topic_key:topic},
        lib.todayISO(),undefined,{sources,key:candidate.key});
      if (!proposal.proposed) return result('refused',proposal.rejected);
      const lesson = lib.readLessons().find(l=>l.meta.id===proposal.proposed.id);
      return result('pending','Review the proposed replacement in a terminal.',{id:lesson.meta.id,version:Number(lesson.meta.version),
        lesson_status:'proposed',active_affected:sources.length,character_delta:lesson.rule.length-candidate.active_chars,disk_bytes_freed:0});
    }
    const file = record(candidate.key);
    const dir = path.dirname(file);
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    if (!fs.lstatSync(dir).isDirectory()) throw Error('refused');
    const revision = fs.existsSync(file) ? hash(fs.readFileSync(file)) : undefined;
    replace({file,revision},JSON.stringify({until})+'\n');
    return result('success','Review the remaining candidates.',{key:candidate.key,until});
  });
}

module.exports = { run, proposalDue, proposalKey };
