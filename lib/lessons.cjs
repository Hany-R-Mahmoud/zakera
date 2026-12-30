// The lesson files: reading, writing, naming, redaction, and which project a folder belongs to.
// A lesson is a Markdown file with a small front matter block:
//
//   ---
//   type: lesson
//   id: L-1a2b3c4d
//   project: shop            (or "global")
//   kind: mistake            (mistake | fix | decision | preference)
//   status: approved         (proposed | approved | rejected | expired | archived | superseded | deleted)
//   created: 2026-01-05
//   expires: 2026-07-04      (optional)
//   ---
//   # The rule, in one line
//
//   ## What happened
//   One or two lines.
//
//   ## Error signature     (optional: the exact error line this lesson is about)
//   error TS2550: Property 'findLast' does not exist
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config.cjs');
const { fold } = require('./words.cjs');

// A value written by yamlValue comes back as it was: JSON quotes and escapes are undone, plain quotes dropped.
function unquote(value) {
  if (/^".*"$/.test(value)) { try { const parsed = JSON.parse(value); if (typeof parsed === 'string') return parsed; } catch {} }
  return value.replace(/^['"]|['"]$/g, '');
}

function parseFrontmatter(raw) {
  // A file saved with a byte-order mark or Windows line ends is still a lesson.
  const text = String(raw).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return { meta: {}, body: text };
  const end = text.indexOf('\n---', 4);
  if (end < 0) return { meta: {}, body: text };
  const meta = {};
  for (const line of text.slice(4, end).split('\n')) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    const value = match[2].trim();
    meta[match[1]] = /^\[.*\]$/.test(value) ? value.slice(1, -1).split(',').map((item) => unquote(item.trim())).filter(Boolean) : unquote(value);
  }
  return { meta, body: text.slice(end + 4).replace(/^\n+/, '') };
}

function yamlValue(value) {
  if (Array.isArray(value)) return `[${value.map((item) => yamlValue(item)).join(', ')}]`;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const text = String(value ?? '');
  return /[:#\[\]{},&*!|>'"%@`]|^\s|\s$/.test(text) || text === '' ? JSON.stringify(text) : text;
}

const META_ORDER = ['type', 'id', 'project', 'kind', 'status', 'confidence', 'created', 'updated', 'expires', 'approved_at', 'rejected_at', 'seen_count', 'source'];

function serializeLesson(meta, body) {
  const keys = [...META_ORDER.filter((key) => meta[key] !== undefined), ...Object.keys(meta).filter((key) => !META_ORDER.includes(key))];
  return `---\n${keys.map((key) => `${key}: ${yamlValue(meta[key])}`).join('\n')}\n---\n\n${body.replace(/\s+$/, '')}\n`;
}

function ruleOf(body) {
  const match = body.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : body.split('\n').find((line) => line.trim()) || '';
}

// options: { project, includeGlobal, status } ("all" or one status; default every status).
function readLessons(options = {}) {
  const root = config.lessonsRoot();
  const out = [];
  const integrity = require('./integrity.cjs');
  let ledger, ledgerError = false;
  try { ledger = integrity.load(); } catch { ledgerError = true; ledger = {records:{}}; }
  const recordedIds = new Set(Object.keys(ledger.records).map(k=>JSON.parse(k)[1]));
  const locationOwners = integrity.locationOwners(ledger);
  let projects = [];
  try { projects = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name); }
  catch (error) { if (error.code === 'ENOENT') return out; throw error; }
  for (const folder of projects) {
    const project = folder.normalize('NFC');
    if (options.project && options.project !== project && !(options.includeGlobal && project === 'global')) continue;
    const files = fs.readdirSync(path.join(root, folder), { withFileTypes: true });
    const successors = new Map();
    for (const [key,record] of Object.entries(ledger.records)) {
      const [scope,id] = JSON.parse(key);
      if (scope===project) for (const prior of record.supersedes) successors.set(prior,id);
    }
    const start = out.length;
    for (const entry of files) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      const name = entry.name;
      const file = path.join(root, folder, name);
      const text = fs.readFileSync(file, 'utf8');
      const { meta, body } = parseFrontmatter(text);
      // These are reader-derived authority, never frontmatter supplied by an editor.
      delete meta.integrity;
      delete meta.superseded_by;
      if (meta.type !== 'lesson') {
        if (options.includeIncomplete && !meta.type) out.push({ file, project, meta, body, rule:'', revision:crypto.createHash('sha256').update(text).digest('hex') });
        continue;
      }
      const record = ledger.records[integrity.key(project,meta.id)];
      const changedIdentity = integrity.identityChanged({project,file,meta},locationOwners);
      // Only the ledger supplies enrolled edges, even after a direct edit. Retain the
      // historical raw-edge behavior for pre-ledger, same-scope records only.
      if (!ledgerError && !changedIdentity && !record && !recordedIds.has(String(meta.id)) && (!meta.project || meta.project===project) && meta.supersedes
          && ['approved', 'archived', 'expired', 'superseded', 'deleted'].includes(meta.status) && meta.approved_at) {
        for (const id of [meta.supersedes].flat()) successors.set(id, meta.id);
      }
      if (changedIdentity) {
        meta.integrity='identity_changed';
        if (meta.status==='approved' || meta.status==='expired') meta.status='proposed';
      } else if (['approved','expired','archived','superseded','deleted'].includes(meta.status)) {
        if (ledgerError || record?.retired) {
          meta.integrity = ledgerError ? 'ledger_unreadable' : 'retired';
          if (meta.status==='approved' || meta.status==='expired') meta.status='superseded';
        } else if (record && record.hash!==integrity.fingerprint(project,meta,body) || !record && recordedIds.has(String(meta.id))) {
          meta.integrity='changed';
          if (meta.status==='approved' || meta.status==='expired') meta.status='proposed';
        } else if (record && (meta.status==='approved'||meta.status==='expired') &&
            (record.status!=='approved' && record.status!=='expired' ||
              record.expires && (!meta.expires || String(meta.expires)>record.expires))) {
          meta.integrity='lifecycle_changed';
          meta.status='proposed';
        } else if (!record) meta.integrity='legacy_unverified';
      }
      out.push({ file, project, meta, body, rule: ruleOf(body), revision: crypto.createHash('sha256').update(text).digest('hex') });
    }
    for (let i = start; i < out.length; i++) {
      const { meta } = out[i];
      if (successors.has(meta.id) && (['approved', 'expired'].includes(meta.status) || meta.status==='proposed' && ledger.records[integrity.key(project,meta.id)])) {
        meta.status = 'superseded';
        meta.superseded_by = successors.get(meta.id);
      }
    }
  }
  return options.status && options.status !== 'all' ? out.filter(({meta}) => effectiveStatus(meta) === options.status) : out;
}

// The same rule with or without Arabic vowel marks, capitals or punctuation is one rule.
function normalizeRule(rule) {
  return fold(String(rule || '')).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function lessonId(project, rule) {
  return `L-${crypto.createHash('sha1').update(`${project}|${normalizeRule(rule)}`).digest('hex').slice(0, 8)}`;
}

function slugify(rule) {
  return (normalizeRule(rule).split(' ').filter(Boolean).slice(0, 8).join('-') || 'lesson').slice(0, 60);
}

function tokens(text) { return new Set(normalizeRule(text).split(' ').filter((token) => token.length >= 3)); }

function overlap(a, b) {
  const left = tokens(a); const right = tokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const token of left) if (right.has(token)) shared += 1;
  return shared / Math.min(left.size, right.size);
}

// Keep operators, units, case and version separators intact. Only sentence endings are optional.
function comparable(rule) {
  return String(rule).normalize('NFC').replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15))
    .trim().replace(/\s+/g, ' ').replace(/[.!]$/, '');
}

function isDuplicateRule(a, b) {
  return comparable(a) === comparable(b);
}

// Lessons are injected into every later session, so nothing that looks like a secret or a contact is stored.
const SECRET_PATTERNS = [
  /\b(?:sk|rk|pk|sess|key)-[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:ghp|gho|github_pat|xox[baprs])[_-][A-Za-z0-9_-]{12,}\b/g,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  // Named secrets with any value.
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|pwd|secret|apikey)\s*[:=]\s*[^\s,;]+/gi,
  // Bare "token"/"key": an assignment, or a long value carrying a digit. "cache key: user-id" is prose, not a secret.
  /\b(?:token|key)\s*=\s*[^\s,;]+/gi,
  /\b(?:token|key)\s*:\s*(?=[^\s,;]*\d)[^\s,;]{12,}/gi,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
];
const PHONE_LIKE = /\+?[\d٠-٩۰-۹][\d٠-٩۰-۹\s-]{8,}[\d٠-٩۰-۹]/g;
// An ISO date, optionally followed by an hour, is not a phone number.
function isDateRun(found) {
  const parts = found.trim().replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15)).split(/\s+/);
  return parts.some((part) => /^\d{4}-\d{2}-\d{2}$/.test(part)) && parts.every((part) => /^\d{4}-\d{2}-\d{2}$/.test(part) || /^\d{1,2}$/.test(part));
}

// Consume the whole quoted value before shortening any field. Never echo an incomplete assignment.
const ASSIGNMENT = /(?:["'](?:token|key)["']|\b(?:token|key)(?=\s*(?:=|:\s*["']))|\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|pwd|secret|authorization)["']?|كلمة\s+المرور["']?)\s*[:=]\s*/gi;
function redactAssignments(text) {
  let result = '', start = 0;
  for (const match of text.matchAll(ASSIGNMENT)) {
    if (match.index < start) continue;
    result += text.slice(start, match.index) + '[REDACTED]';
    start = match.index + match[0].length;
    const quote = text[start];
    if (quote === '"' || quote === "'") {
      for (start++; start < text.length && text[start] !== quote; start++) {
        if (text[start] === '\\') start++;
      }
      if (start >= text.length) return null;
      start++;
    } else {
      if (!quote || /[\\[{]/.test(quote)) return null;
      while (start < text.length && !/[,;\n]/.test(text[start])) start++;
    }
  }
  return result + text.slice(start);
}

function redact(value, limit = 900) {
  let text = (redactAssignments(String(value ?? '')) ?? '[REDACTED]').replace(/\s+/g, ' ').trim();
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, '[REDACTED]');
  text = text.replace(PHONE_LIKE, (found) => (isDateRun(found) ? found : '[REDACTED]'));
  return text.slice(0, limit);
}

// The name a project's lessons are stored and looked up under: lower case letters, digits, dot, dash, underscore.
function safeProject(name) {
  return Array.from(String(name || '').normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}._-]+/gu, '-')
    .replace(/^[-.]+/, '')).slice(0, 60).join('').replace(/[-.]+$/, '');
}

// Keep the first checkout's existing lesson folder. A second checkout with the same name gets its own key.
function projectKey(dir, aliases, readOnly) {
  const root = fs.realpathSync(dir).normalize('NFC');
  const name = path.basename(root).toLowerCase();
  const alias = Object.hasOwn(aliases, root) ? aliases[root] : Object.hasOwn(aliases, name) ? aliases[name] : null;
  if (alias !== null) {
    const key = safeProject(alias);
    if (!key || ['global', 'scratch', 'unknown', 'home'].includes(key)) throw Error('Invalid project alias for ' + name);
    return key;
  }
  const id = crypto.createHash('sha256').update(root).digest('hex');
  const base = safeProject(name) || 'project';
  const registry = path.join(config.home(), 'projects');
  if (!readOnly) fs.mkdirSync(registry, { recursive: true, mode: 0o700 });
  const unique = Array.from(base).slice(0, 47).join('') + '-' + id.slice(0, 12);
  for (const key of [base, unique]) {
    if (['global', 'scratch', 'unknown', 'home'].includes(key)) continue;
    const file = path.join(registry, key + '.id');
    if (readOnly && !fs.existsSync(file)) return key;
    if (!readOnly) {
      try {
        fs.writeFileSync(file, id, { flag: 'wx', mode: 0o600 });
        return key;
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
    const owner = fs.readFileSync(file, 'utf8');
    if (owner === id) return key;
    if (!/^[a-f0-9]{64}$/.test(owner)) throw Error('Invalid project record: ' + key);
  }
  throw Error('Project name conflict. Set a project_aliases entry for this path.');
}

// In a git worktree .git is a file that points into the main repository: the project is that repository.
function gitProjectDir(dir) {
  try {
    const marker = path.join(dir, '.git');
    if (!fs.statSync(marker).isFile()) return dir;
    const main = /^gitdir:\s*(.+?)\/\.git\/worktrees\/[^/]+\s*$/m.exec(fs.readFileSync(marker, 'utf8'));
    return main ? path.resolve(dir, main[1]) : dir;
  } catch { return dir; }
}

// Which project a working folder belongs to: the folder that holds .git, by its name (or its alias in
// config.json). A temporary folder is "scratch", the home folder is "home"; neither gets project lessons.
function resolveProject(cwd, { readOnly = false } = {}) {
  const raw = String(cwd || '').trim();
  if (!raw) return { project: 'unknown', source: 'none' };
  let real = raw;
  try { real = fs.realpathSync(raw); } catch {}
  if (/^\/(?:private\/)?tmp(?:\/|$)/.test(real)) return { project: 'scratch', source: 'scratch' };
  try { if (real === fs.realpathSync(config.HOME)) return { project: 'home', source: 'home' }; } catch {}
  const aliases = config.settings().project_aliases;
  const named = (dir) => projectKey(dir, aliases, readOnly);
  let probe = real;
  for (let depth = 0; depth < 12; depth += 1) {
    if (fs.existsSync(path.join(probe, '.git'))) return { project: named(gitProjectDir(probe)), source: 'git' };
    const parent = path.dirname(probe);
    if (parent === probe) break;
    probe = parent;
  }
  return { project: named(real), source: 'folder' };
}

function todayISO(date = new Date()) { return date.toISOString().slice(0, 10); }
// Past its expiry date: hidden everywhere, also before "lesson expire" marks it expired.
function expired(meta, today = todayISO()) { return Boolean(meta?.expires) && String(meta.expires) < today; }
function effectiveStatus(meta, today) {
  return ['approved', 'proposed'].includes(meta.status) && expired(meta, today) ? 'expired' : meta.status;
}
function addDays(iso, days) { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }

module.exports = { parseFrontmatter, serializeLesson, readLessons, ruleOf, normalizeRule, lessonId, slugify, overlap, isDuplicateRule, redactAssignments, redact, safeProject, resolveProject, todayISO, expired, effectiveStatus, addDays };
