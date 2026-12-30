'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config.cjs');

const lifetime = 7 * 86400000;
const limit = 256;
const digest = values => crypto.createHash('sha256').update(JSON.stringify(values)).digest('hex');
const owned = /^zakera-v1-[a-f0-9]{64}\.json$/;

function key({ project, id, version, rule }) {
  return digest([project, id, Number(version || 1), rule]);
}

function location(runtime, project, payload) {
  const id = payload.session_id || payload.conversationId || payload.conversation_id;
  if (typeof id !== 'string' || !id.trim()) return '';
  return path.join(config.stateDir(), 'first-turn', 'zakera-v1-' + digest([runtime,project,id]) + '.json');
}

function read(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat || !stat.isFile() || stat.size > 18000) return null;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (data?.owner !== 'zakera-v1' || Object.keys(data).length !== 4
    || typeof data.started !== 'boolean' || typeof data.answered !== 'boolean'
    || !Array.isArray(data.seen) || data.seen.length > limit
    || !data.seen.every(id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))) return null;
  return data;
}

function load(file) {
  try {
    if (file && fs.lstatSync(file).mtimeMs > Date.now() - lifetime) return read(file) || {};
  } catch {}
  return {};
}

function cleanup(dir, all = false) {
  const cutoff = Date.now() - lifetime;
  for (const name of fs.readdirSync(dir)) {
    const staged = /^zakera-v1-[a-f0-9]{64}\.json\.lock\.stage-(\d+)-([a-f0-9-]+)$/.exec(name);
    if (staged) {
      const stage = path.join(dir,name), identity = staged[1]+'-'+staged[2];
      try {
        const stat=fs.lstatSync(stage);
        if (!stat.isDirectory() || Date.now()-stat.mtimeMs<=staleLockMs || ownerAlive(Number(staged[1]))) continue;
        const entries=fs.readdirSync(stage);
        if (entries.length===1 && entries[0]===identity) fs.unlinkSync(path.join(stage,identity));
        if (!entries.length || entries.length===1 && entries[0]===identity) fs.rmdirSync(stage);
      } catch { /* Keep foreign or newly changed entries. */ }
      continue;
    }
    if (!owned.test(name) && !/^(claude|codex|qwen|commandcode|cursor|antigravity|hermes|opencode|kilo|amp|kimi|grok|text|json)-[a-f0-9]{24}$/.test(name)) continue;
    const file = path.join(dir, name);
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || (!all && stat.mtimeMs >= cutoff)) continue;
      if (owned.test(name) ? read(file) : !stat.size) fs.unlinkSync(file);
    } catch { /* Preserve foreign or unreadable files. */ }
  }
}

// Serialize the short read/union/atomic-write section, not search or host delivery.
const lockWaitMs = 250;
const staleLockMs = 60_000;
const sleeper = new Int32Array(new SharedArrayBuffer(4));

function ownerAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return true;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; }
}

function acquireLock(file) {
  const lock = file + '.lock';
  const identity = String(process.pid) + '-' + crypto.randomUUID();
  const stage = lock + '.stage-' + identity;
  const owner = path.join(lock, identity);
  const deadline = Date.now() + lockWaitMs;
  try {
    fs.mkdirSync(stage, { mode: 0o700 });
    fs.writeFileSync(path.join(stage, identity), '', { flag: 'wx', mode: 0o600 });
    while (Date.now() <= deadline) {
      try {
        // The final lock is published already populated. On POSIX rename may replace an
        // empty directory; active locks are never empty. Windows may refuse replacement.
        fs.renameSync(stage, lock);
        return () => {
          try { fs.unlinkSync(owner); fs.rmdirSync(lock); } catch {}
        };
      } catch (error) {
        if (!['EEXIST','ENOTEMPTY','EPERM','EACCES'].includes(error.code)) return null;
      }
      try {
        const stat = fs.lstatSync(lock);
        if (!stat.isDirectory()) return null;
        if (Date.now() - stat.mtimeMs > staleLockMs) {
          const entries = fs.readdirSync(lock);
          if (entries.length === 1 && /^\d+-[\da-f-]+$/i.test(entries[0])) {
            const pid = Number(entries[0].split('-')[0]);
            // Exactly one contender can unlink the unique dead owner's marker.
            if (!ownerAlive(pid)) {
              fs.unlinkSync(path.join(lock, entries[0]));
              fs.rmdirSync(lock); // any newly-acquired lock is populated, so this cannot remove it
              continue;
            }
          } else if (!entries.length) {
            fs.rmdirSync(lock); // cannot remove a new, populated lock even after a race
            continue;
          }
        }
      } catch { /* A competing hook may have released or recovered the lock. */ }
      Atomics.wait(sleeper, 0, 0, 10);
    }
  } finally { try { fs.rmSync(stage,{recursive:true,force:true}); } catch {} }
  return null;
}

// Called only after stdout accepts the reply. A failed write leaves the next request retryable.
function save(file, state, reset) {
  const dir = path.dirname(file);
  const tmp = file + '.' + crypto.randomUUID();
  let release;
  try {
    fs.mkdirSync(dir, { recursive:true, mode:0o700 });
    if (!fs.lstatSync(dir).isDirectory()) return;
    release = acquireLock(file);
    if (!release || (fs.existsSync(file) && !read(file))) return;
    const previous = reset ? {} : load(file);
    const seen = [...new Set([...(previous.seen || []), ...state.seen])].slice(-limit);
    const data = { owner:'zakera-v1', started:!!(previous.started || state.started), answered:!!(previous.answered || state.answered), seen };
    fs.writeFileSync(tmp, JSON.stringify(data), { flag:'wx', mode:0o600 });
    fs.renameSync(tmp, file);
    release(); release = null;
    if (reset || !previous.seen) cleanup(dir);
  } catch { /* A missing marker can cause a repeat, never a lost lesson. */ }
  finally { try { fs.unlinkSync(tmp); } catch {} if (release) release(); }
}

module.exports = { key, location, load, save, cleanup };
