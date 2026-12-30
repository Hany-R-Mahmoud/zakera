// Optional loopback-only web UI for browsing and reviewing Zakera lessons.
// No external assets, no analytics, no daemon, no second approval path.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const config = require('./config.cjs');
const lessonsLib = require('./lessons.cjs');
const cli = require('./lesson-cli.cjs');
const clean = require('./clean.cjs');
const searchLib = require('./search.cjs');
const semantic = require('./semantic.cjs');
const words = require('./words.cjs');
const { locked, isConflict, conflictHint } = require('./lesson-write.cjs');
const terminal = require('./terminal.cjs');

const UI_DIR = path.join(__dirname, '..', 'ui');
const MAX_BODY_BYTES = 64 * 1024;
const VALID_STATUSES = new Set(['all', 'approved', 'proposed', 'rejected', 'expired', 'superseded', 'archived', 'deleted']);
const VALID_KINDS = new Set(['all', 'mistake', 'fix', 'decision', 'preference']);
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const STATIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/styles.css', { file: 'styles.css', type: 'text/css; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
]);
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

function validScope(scope) {
  return scope === 'global' || (Boolean(scope) && lessonsLib.safeProject(scope) === scope && !['unknown', 'home', 'scratch'].includes(scope));
}

function scopeFlag(scope) {
  if (!validScope(scope)) return '';
  return scope === 'global' ? '--global' : `--project ${/^[\w.-]+$/.test(scope) ? scope : `'${scope}'`}`;
}

// IDs are untrusted Markdown metadata, not shell arguments or option names.
const safeCommandId = (id) => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id);

function sectionOf(body, heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = String(body || '').match(new RegExp(`^## ${escaped}\\n([\\s\\S]*?)(?=\\n## |$)`, 'm'));
  const value = match ? match[1].trim() : '';
  return value === '-' ? '' : value;
}

function formatLesson(lesson) {
  const { meta, project, rule, body, revision } = lesson;
  const rawLang = meta.language || meta.lang;
  const language = typeof rawLang === 'string' && rawLang.trim() ? rawLang.trim().slice(0, 32) : null;
  return {
    id: String(meta.id || ''),
    scope: project,
    kind: String(meta.kind || 'mistake'),
    status: lessonsLib.effectiveStatus(meta),
    rawStatus: String(meta.status || ''),
    version: Number(meta.version || 1),
    pinned: String(meta.pinned) === 'true',
    rule: lessonsLib.redact(rule, Infinity),
    what_happened: lessonsLib.redact(sectionOf(body, 'What happened'), 1200),
    root_cause: lessonsLib.redact(sectionOf(body, 'Root cause'), 800),
    evidence: lessonsLib.redact(sectionOf(body, 'Evidence'), 800),
    error_signature: lessonsLib.redact(sectionOf(body, 'Error signature'), 400),
    source: meta.source ? lessonsLib.redact(meta.source, 120) : '',
    topic_key: meta.topic_key ? String(meta.topic_key) : '',
    supersedes: meta.supersedes || null,
    superseded_by: meta.superseded_by || null,
    merge_key: meta.merge_key || null,
    created: String(meta.created || ''),
    updated: String(meta.updated || ''),
    approved_at: String(meta.approved_at || ''),
    rejected_at: String(meta.rejected_at || ''),
    expires: String(meta.expires || ''),
    review_after: String(meta.review_after || ''),
    seen_count: Number(meta.seen_count || 1),
    language,
    revision,
  };
}

function lessonFamily(known, lesson) {
  const family = new Set([lesson.meta.id]);
  const local = known.filter((item) => item.project === lesson.project);
  for (let size = 0; size !== family.size;) {
    size = family.size;
    for (const item of local) {
      const ids = [item.meta.id, item.meta.supersedes].flat().filter(Boolean);
      if (ids.some((id) => family.has(id))) ids.forEach((id) => family.add(id));
    }
  }
  return local
    .filter((item) => family.has(item.meta.id) && lessonsLib.effectiveStatus(item.meta) !== 'deleted')
    .sort((a, b) => Number(a.meta.version || 1) - Number(b.meta.version || 1));
}

function findScoped(known, id, scope) {
  if (!id || typeof id !== 'string') return { error: 'not_found' };
  const matches = known.filter((item) => item.meta.id === id);
  if (!matches.some((item) => item.project === scope)) return { error: 'not_found' };
  if (matches.length !== 1 || (matches[0].meta.project && matches[0].meta.project !== scope)) return { error: 'conflict' };
  return { lesson: matches[0] };
}

function listScopes(defaultProject) {
  const found = new Set(['global']);
  const root = config.lessonsRoot();
  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const name = entry.name.normalize('NFC');
      if (validScope(name)) found.add(name);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (defaultProject && validScope(defaultProject)) found.add(defaultProject);
  const rest = [...found].filter((s) => s !== 'global').sort((a, b) => a.localeCompare(b));
  return ['global', ...rest];
}

function inspectSemantic() {
  let cfg;
  try { cfg = config.settings(); } catch (error) {
    return { mode: 'invalid_config', enabled: false, model: '', modelPresent: false, socketPresent: false, reason: String(error?.message || error).slice(0, 160) };
  }
  const s = cfg.semantic;
  if (s && s.enabled === false) {
    return { mode: 'off', enabled: false, model: '', modelPresent: false, socketPresent: false, reason: 'switched_off' };
  }
  if (!semantic.settings()) {
    return { mode: 'invalid_config', enabled: false, model: String(s?.model || ''), modelPresent: false, socketPresent: false, reason: 'invalid_config' };
  }
  const modelPath = path.join(config.engineDir(), 'models', `${s.model}.gguf`);
  const modelPresent = fs.existsSync(modelPath);
  const socketPath = config.socketFile();
  let socketPresent = false;
  try { socketPresent = fs.lstatSync(socketPath).isSocket(); } catch {}
  const mode = !modelPresent ? 'model_missing' : !socketPresent ? 'socket_missing' : 'enabled';
  return { mode, enabled: true, model: s.model, modelPresent, socketPresent, reason: mode === 'enabled' ? '' : mode };
}

function readIndexCount(approvedFiles) {
  const file = semantic.indexFile();
  if (!fs.existsSync(file)) return { exists: false, indexed: 0, totalRows: 0, error: '' };
  let db;
  try {
    const emit = process.emitWarning;
    process.emitWarning = (warning, ...rest) => { if (!/SQLite/i.test(String(warning))) emit.call(process, warning, ...rest); };
    let DatabaseSync;
    try { DatabaseSync = require('node:sqlite').DatabaseSync; } finally { process.emitWarning = emit; }
    db = new DatabaseSync(file, { readOnly: true });
    const rows = db.prepare('select file from lessons').all();
    const indexed = rows.filter((row) => approvedFiles.has(row.file)).length;
    return { exists: true, indexed, totalRows: rows.length, error: '' };
  } catch (error) {
    return { exists: true, indexed: 0, totalRows: 0, error: String(error?.message || error).slice(0, 160) };
  } finally {
    try { db?.close(); } catch {}
  }
}

function countByStatus(rows) {
  const counts = { approved: 0, proposed: 0, rejected: 0, expired: 0, superseded: 0, archived: 0, deleted: 0 };
  for (const lesson of rows) {
    const st = lessonsLib.effectiveStatus(lesson.meta);
    counts[st] = (counts[st] || 0) + 1;
  }
  return counts;
}

function readBackups() {
  const dir = path.join(config.home(), 'backups', 'memory');
  const out = [];
  let stat;
  try { stat = fs.lstatSync(dir); } catch { return { exists: false, backups: [], error: '' }; }
  if (!stat.isDirectory()) return { exists: true, backups: [], error: 'Backup directory is not a regular folder.' };
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (error) {
    return { exists: true, backups: [], error: String(error?.message || error).slice(0, 160) };
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const id = entry.name.slice(0, -5);
    if (!UUID_RE.test(id)) continue;
    const file = path.join(dir, entry.name);
    try {
      const info = fs.lstatSync(file);
      if (!info.isFile() || info.nlink !== 1) continue;
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      const data = typeof parsed?.data === 'string' ? JSON.parse(parsed.data) : null;
      out.push({
        id,
        terminalCommand: `zakera restore ${id}`,
        count: Array.isArray(data) ? data.length : null,
        bytes: info.size,
        createdAt: info.mtime.toISOString(),
        readable: Array.isArray(data),
      });
    } catch {
      out.push({ id, terminalCommand: `zakera restore ${id}`, count: null, bytes: 0, createdAt: '', readable: false });
    }
  }
  out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { exists: true, backups: out, error: '' };
}

function terminalCommandsForLesson(lesson, known) {
  const scope = lesson.project;
  const flag = scopeFlag(scope);
  const id = lesson.meta.id;
  if (!flag || !safeCommandId(id) || known.filter((item) => item.meta.id === id).length !== 1
    || (lesson.meta.project && lesson.meta.project !== scope)) return {};
  return {
    approve: `zakera lesson approve ${id}`,
    reject: lesson.meta.status === 'proposed' ? `zakera review --candidate ${clean.proposalKey(lesson)} ${flag}` : '',
    review: `zakera review ${flag}`,
    forget: `zakera forget ${id} ${flag}`,
    restore: `zakera lesson restore ${id} ${flag}`,
    purge: `zakera lesson purge ${id} ${flag}`,
  };
}

function decorateCandidate(candidate, known, scope) {
  const id = candidate.sources?.[0]?.id || '';
  const match = id ? known.find((l) => l.project === scope && l.meta.id === id) : null;
  const commands = match ? terminalCommandsForLesson(match, known) : {};
  const proposal = candidate.kind === 'proposal' || candidate.kind === 'merge';
  return {
    ...candidate,
    expectedRevision: match?.revision || '',
    commandsBlocked: proposal && !commands.approve,
    terminalCommands: proposal ? commands : {},
  };
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    const type = String(req.headers['content-type'] || '');
    if (!type.toLowerCase().startsWith('application/json')) {
      reject(Object.assign(Error('JSON content type required'), { statusCode: 415 }));
      return;
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(Error('Request body too large'), { statusCode: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('object required');
        resolve(parsed);
      } catch {
        reject(Object.assign(Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', (error) => reject(Object.assign(error, { statusCode: 400 })));
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendText(res, statusCode, contentType, body) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(body, 'utf8');
  res.writeHead(statusCode, { ...SECURITY_HEADERS, 'Content-Type': contentType, 'Content-Length': buf.length });
  res.end(buf);
}

function tokenMatches(provided, expected) {
  if (typeof provided !== 'string' || !provided) return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function createServer(options = {}) {
  const defaultLang = options.lang === 'en' ? 'en' : 'ar';
  const cwdProject = (() => {
    try {
      const resolved = lessonsLib.resolveProject(process.cwd(), { readOnly: true });
      return validScope(resolved.project) ? resolved.project : '';
    } catch { return ''; }
  })();
  const requestedProject = options.project ? lessonsLib.safeProject(options.project) : '';
  const defaultProject = validScope(requestedProject) ? requestedProject : cwdProject;
  const token = options.token || crypto.randomBytes(32).toString('base64url');
  let expectedHost = '';
  let expectedOrigin = '';

  const server = http.createServer(async (req, res) => {
    try {
      if (req.headers.host !== expectedHost) {
        sendJson(res, 403, { error: 'invalid_host' });
        return;
      }
      const url = new URL(req.url || '/', expectedOrigin);
      const method = req.method || 'GET';

      if (method === 'GET' && url.pathname === '/favicon.ico') {
        res.writeHead(204, SECURITY_HEADERS);
        res.end();
        return;
      }

      if (method === 'GET' && STATIC_FILES.has(url.pathname)) {
        const entry = STATIC_FILES.get(url.pathname);
        const content = fs.readFileSync(path.join(UI_DIR, entry.file));
        sendText(res, 200, entry.type, content);
        return;
      }

      if (!url.pathname.startsWith('/api/')) {
        sendJson(res, 404, { error: 'not_found' });
        return;
      }

      // Guard every API endpoint: session token, fetch metadata, and Origin check.
      const fetchSite = req.headers['sec-fetch-site'];
      if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
        sendJson(res, 403, { error: 'forbidden_site' });
        return;
      }
      const origin = req.headers.origin;
      if (method !== 'GET') {
        if (origin !== expectedOrigin) {
          sendJson(res, 403, { error: 'invalid_origin' });
          return;
        }
      } else if (origin && origin !== expectedOrigin) {
        sendJson(res, 403, { error: 'invalid_origin' });
        return;
      }
      if (!tokenMatches(req.headers['x-zakera-token'], token)) {
        sendJson(res, 403, { error: 'unauthorized' });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/bootstrap') {
        const scopes = listScopes(defaultProject);
        const initialScope = defaultProject && scopes.includes(defaultProject)
          ? defaultProject
          : (scopes.find((s) => s !== 'global') || 'global');
        sendJson(res, 200, {
          version: require('../package.json').version,
          defaultLang,
          currentProject: defaultProject,
          initialScope,
          scopes,
          semantic: inspectSemantic(),
          privacy: { localOnly: true, injectsIntoAgentContext: true },
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/lessons') {
        const scope = url.searchParams.get('scope') || 'global';
        if (!validScope(scope)) { sendJson(res, 400, { error: 'invalid_scope' }); return; }
        const includeGlobal = scope !== 'global' && url.searchParams.get('includeGlobal') === '1';
        const status = url.searchParams.get('status') || 'all';
        const kind = url.searchParams.get('kind') || 'all';
        const pinnedOnly = url.searchParams.get('pinned') === '1';
        const q = String(url.searchParams.get('q') || '').trim();
        if (!VALID_STATUSES.has(status) || !VALID_KINDS.has(kind)) { sendJson(res, 400, { error: 'invalid_filter' }); return; }

        const all = lessonsLib.readLessons({ status: 'all' });
        const emptyStore = all.filter((l) => lessonsLib.effectiveStatus(l.meta) !== 'deleted').length === 0;
        const inScope = (lesson) => lesson.project === scope || (includeGlobal && lesson.project === 'global');
        const matchesMeta = (lesson) => {
          const st = lessonsLib.effectiveStatus(lesson.meta);
          if (status === 'all' ? st === 'deleted' : st !== status) return false;
          if (kind !== 'all' && String(lesson.meta.kind || 'mistake') !== kind) return false;
          if (pinnedOnly && String(lesson.meta.pinned) !== 'true') return false;
          return true;
        };

        let meaning = 'not_used';
        let rows;
        if (q) {
          const semState = inspectSemantic();
          const byFile = new Map();
          if (['all', 'approved', 'proposed'].includes(status)) {
            const searched = searchLib.search(q, {
              project: scope,
              limit: 25,
              explain: true,
              approvedOnly: status === 'approved',
              refreshAll: false,
            });
            meaning = searched.meaning || (semState.mode === 'enabled' ? 'ok' : semState.mode);
            for (const hit of searched.hits) {
              const doc = all.find((l) => l.file === hit.file);
              if (!doc || !inScope(doc) || !matchesMeta(doc)) continue;
              byFile.set(doc.file, {
                ...formatLesson(doc),
                match: {
                  method: hit.signature_match ? 'signature' : hit.meaning !== undefined ? 'meaning' : 'words',
                  matchedTerms: hit.matched || [],
                  similarity: hit.meaning ?? null,
                  rankReason: hit.explanation?.rank || '',
                },
              });
            }
          } else {
            meaning = semState.mode === 'off' ? 'off' : semState.mode === 'enabled' ? 'not_used' : 'down';
          }
          // Word-only fallback for non-active filtered statuses (archived, rejected, expired, superseded, deleted) or missed active filters.
          if (!['approved', 'proposed'].includes(status)) {
            const terms = words.termsFor(q);
            const foldedQuery = words.fold(q.toLowerCase());
            for (const doc of all) {
              if (byFile.has(doc.file) || !inScope(doc) || !matchesMeta(doc)) continue;
              if (status === 'all' && ['approved', 'proposed'].includes(lessonsLib.effectiveStatus(doc.meta))) continue;
              const text = `${doc.rule}\n${doc.body}`;
              const score = terms.length ? words.scoreText(text, terms) : (words.fold(text.toLowerCase()).includes(foldedQuery) ? 1 : 0);
              if (score <= 0) continue;
              const foldedText = words.fold(text.toLowerCase());
              byFile.set(doc.file, {
                ...formatLesson(doc),
                match: {
                  method: 'words',
                  matchedTerms: terms.filter((term) => foldedText.includes(term)).slice(0, 6),
                  similarity: null,
                  rankReason: 'filtered word match',
                },
              });
            }
          }
          rows = [...byFile.values()];
        } else {
          rows = all
            .filter((l) => inScope(l) && matchesMeta(l))
            .sort((a, b) => {
              const pinDiff = Number(String(b.meta.pinned) === 'true') - Number(String(a.meta.pinned) === 'true');
              if (pinDiff) return pinDiff;
              return String(b.meta.updated || b.meta.created || '').localeCompare(String(a.meta.updated || a.meta.created || ''));
            })
            .map(formatLesson);
        }

        sendJson(res, 200, {
          scope,
          includeGlobal,
          status,
          kind,
          pinnedOnly,
          query: q,
          meaning,
          semantic: inspectSemantic(),
          emptyStore,
          lessons: rows,
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/lesson') {
        const scope = url.searchParams.get('scope') || '';
        const id = url.searchParams.get('id') || '';
        if (!validScope(scope)) { sendJson(res, 400, { error: 'invalid_scope' }); return; }
        const all = lessonsLib.readLessons({ status: 'all' });
        const found = findScoped(all, id, scope);
        if (found.error) { sendJson(res, found.error === 'conflict' ? 409 : 404, { error: found.error }); return; }
        const history = lessonFamily(all, found.lesson).map(formatLesson);
        const commands = terminalCommandsForLesson(found.lesson, all);
        sendJson(res, 200, {
          lesson: formatLesson(found.lesson),
          history,
          commandsBlocked: !commands.approve,
          terminalCommands: commands,
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/review') {
        const scope = url.searchParams.get('scope') || 'global';
        if (!validScope(scope)) { sendJson(res, 400, { error: 'invalid_scope' }); return; }
        const useSemantic = url.searchParams.get('semantic') === '1';
        const known = lessonsLib.readLessons({ includeIncomplete: true });
        const report = clean.run(known, scope, { 'dry-run': true, semantic: useSemantic }, (status, next, data = {}) => ({ scope, status, next, ...data }), false);
        sendJson(res, 200, {
          ...report,
          semanticState: inspectSemantic(),
          candidates: (report.candidates || []).map((c) => decorateCandidate(c, known, scope)),
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/health') {
        const scope = url.searchParams.get('scope') || 'global';
        if (!validScope(scope)) { sendJson(res, 400, { error: 'invalid_scope' }); return; }
        const all = lessonsLib.readLessons({ includeIncomplete: true });
        const validAll = all.filter((l) => l.meta.type === 'lesson');
        const approvedFiles = new Set(validAll.filter((l) => lessonsLib.effectiveStatus(l.meta) === 'approved').map((l) => l.file));
        const sem = inspectSemantic();
        const index = readIndexCount(approvedFiles);
        const report = clean.run(all, scope, { 'dry-run': true, semantic: false }, (status, next, data = {}) => ({ scope, status, next, ...data }), false);
        sendJson(res, 200, {
          scope,
          semantic: sem,
          index: { ...index, approvedTotal: approvedFiles.size },
          scopeCounts: countByStatus(validAll.filter((l) => l.project === scope)),
          totalCounts: countByStatus(validAll),
          issues: (report.candidates || []).map((c) => decorateCandidate(c, all, scope)),
          bytes: report.bytes || 0,
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/tools') {
        const agents = require('./connect.cjs').inspect();
        const skills = require('./skills.cjs').inspect();
        sendJson(res, 200, {
          agents: agents.map((agent) => ({
            ...agent,
            skills: agent.skillsSupported ? (skills.hosts?.[agent.name] || []) : [],
            commands: safeCommandId(agent.name) ? {
              connect: `zakera connect ${agent.name} --dry-run`,
              disconnect: `zakera disconnect ${agent.name} --dry-run`,
              ...(agent.skillsSupported ? { skillsConnect: `zakera connect --skills ${agent.name} --dry-run`, skillsDisconnect: `zakera disconnect --skills ${agent.name} --dry-run` } : {}),
            } : {},
          })),
          skillsError: skills.error || '',
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/data') {
        const scope = url.searchParams.get('scope') || 'global';
        if (!validScope(scope)) { sendJson(res, 400, { error: 'invalid_scope' }); return; }
        let cfg;
        let configError = '';
        try { cfg = config.settings(); } catch (error) { configError = String(error?.message || error).slice(0, 160); }
        const all = lessonsLib.readLessons({ status: 'all' });
        const exportableCount = all.filter((l) => l.project === scope && !['deleted', 'rejected'].includes(lessonsLib.effectiveStatus(l.meta))).length;
        const backups = readBackups();
        const flag = scopeFlag(scope);
        sendJson(res, 200, {
          scope,
          configError,
          config: cfg ? {
            configFile: config.short(config.configFile()),
            lessonsDir: config.short(config.lessonsRoot()),
            semanticEnabled: cfg.semantic?.enabled !== false,
            model: cfg.semantic?.model || '',
            minScoreSearch: cfg.semantic?.min_score_search,
            minScoreAuto: cfg.semantic?.min_score_auto,
            adaptiveLookup: Boolean(cfg.lookup?.adaptive),
            firstPromptLookup: Boolean(cfg.lookup?.first_prompt),
            expiryDays: cfg.lesson?.expiry_days,
          } : null,
          exportPreview: {
            scope,
            count: exportableCount,
            estimateOnly: true,
            command: `zakera export ./zakera-export ${flag}`,
          },
          importPreview: {
            scope,
            command: `zakera import ./zakera-import ${flag}`,
          },
          backups,
          privacy: {
            localOnly: true,
            injectsIntoAgentContext: true,
            noAnalytics: true,
          },
        });
        return;
      }

      if (method === 'GET' && url.pathname === '/api/pending-check') {
        const kind = url.searchParams.get('kind') || '';
        const scope = url.searchParams.get('scope') || '';
        const id = url.searchParams.get('id') || '';
        const expectedRevision = url.searchParams.get('expectedRevision') || '';
        const expectedStatus = url.searchParams.get('expectedStatus') || '';

        if (kind === 'backup-restore') {
          const all = lessonsLib.readLessons({ status: 'all' });
          sendJson(res, 200, { outcome: 'refreshed', counts: countByStatus(all) });
          return;
        }
        if (kind === 'connect' || kind === 'disconnect') {
          const agent = require('./connect.cjs').inspect().find((a) => a.name === id);
          if (!agent) { sendJson(res, 404, { outcome: 'missing' }); return; }
          const expected = kind === 'connect' ? 'connected' : 'not_connected';
          const outcome = agent.state === expected ? 'confirmed' : 'still_pending';
          sendJson(res, 200, { outcome, agent });
          return;
        }
        if (!validScope(scope) || !id) { sendJson(res, 400, { error: 'invalid_params' }); return; }
        const all = lessonsLib.readLessons({ status: 'all' });
        const found = findScoped(all, id, scope);
        if (found.error === 'conflict') { sendJson(res, 200, { outcome: 'conflict', lesson: null }); return; }
        if (found.error === 'not_found') {
          const outcome = kind === 'purge' ? 'confirmed' : 'missing';
          sendJson(res, 200, { outcome, lesson: null });
          return;
        }
        const current = formatLesson(found.lesson);
        const unchanged = current.status === expectedStatus && (!expectedRevision || current.revision === expectedRevision);
        let outcome = 'conflict';
        if (current.status === 'expired' && current.rawStatus === 'proposed') outcome = 'expired';
        else if (kind === 'approve') outcome = current.status === 'approved' ? 'confirmed' : current.status === 'rejected' ? 'rejected' : unchanged ? 'still_pending' : 'conflict';
        else if (kind === 'reject') outcome = current.status === 'rejected' ? 'confirmed' : unchanged ? 'still_pending' : 'conflict';
        else if (kind === 'forget') outcome = current.status === 'deleted' ? 'confirmed' : unchanged ? 'still_pending' : 'conflict';
        else if (kind === 'restore') {
          const target = expectedStatus === 'deleted' ? 'archived' : 'approved';
          outcome = current.status === target ? 'confirmed' : unchanged ? 'still_pending' : 'conflict';
        } else if (kind === 'purge') outcome = unchanged ? 'still_pending' : 'conflict';
        sendJson(res, 200, { outcome, lesson: current });
        return;
      }

      if (method === 'POST' && url.pathname === '/api/preview-redaction') {
        const body = await parseJsonBody(req);
        const maxRule = (() => { try { return config.settings().lesson.rule_max_chars; } catch { return 200; } })();
        const maxEvidence = (() => { try { return config.settings().lesson.evidence_max_chars; } catch { return 300; } })();
        const fields = [
          ['rule', maxRule + 1],
          ['what_happened', 600],
          ['root_cause', 400],
          ['evidence', maxEvidence],
          ['error_signature', 200],
        ];
        const preview = {};
        let blocked = false;
        for (const [key, limit] of fields) {
          const raw = String(body[key] ?? '');
          const checked = lessonsLib.redactAssignments(raw);
          if (checked === null) { blocked = true; preview[key] = '[UNSAFE_SECRET_ASSIGNMENT]'; }
          else preview[key] = lessonsLib.redact(raw, limit);
        }
        sendJson(res, 200, { blocked, ruleTooLong: preview.rule.length > maxRule, ruleTooShort: preview.rule.length > 0 && preview.rule.length < 12, maxRule, preview });
        return;
      }

      if (method === 'POST' && url.pathname === '/api/lessons/propose') {
        const body = await parseJsonBody(req);
        const scope = String(body.scope || '');
        if (!validScope(scope)) { sendJson(res, 400, { error: 'invalid_scope' }); return; }
        const snapshot = locked(() => {
          const outcome = cli.proposeLocked({
            rule: body.rule,
            project: scope,
            kind: body.kind || 'mistake',
            what_happened: body.what_happened || '',
            root_cause: body.root_cause || '',
            evidence: body.evidence || '',
            error_signature: body.error_signature || '',
            topic_key: body.topic_key || undefined,
            source: 'ui',
          }, lessonsLib.todayISO());
          if (outcome.rejected) return { outcome };
          const targetId = (outcome.proposed || outcome.renewed).id;
          const known = lessonsLib.readLessons({ status: 'all' });
          const found = findScoped(known, targetId, scope);
          const commands = found.lesson ? terminalCommandsForLesson(found.lesson, known) : {};
          return { outcome, lesson: found.lesson ? formatLesson(found.lesson) : null, commands };
        });
        const { outcome } = snapshot;
        if (outcome.rejected) { sendJson(res, 400, { status: 'refused', reason: outcome.rejected, id: outcome.id || null }); return; }
        sendJson(res, 200, {
          status: outcome.proposed ? 'pending' : 'renewed',
          lesson: snapshot.lesson,
          commandsBlocked: !snapshot.commands.approve,
          terminalCommand: outcome.proposed ? snapshot.commands.approve || '' : '',
        });
        return;
      }

      if (method === 'POST' && url.pathname === '/api/lessons/edit') {
        const body = await parseJsonBody(req);
        const scope = String(body.scope || '');
        const id = String(body.id || '');
        const expectedRevision = String(body.expectedRevision || '');
        const rule = String(body.rule || '');
        if (!validScope(scope) || !id || !expectedRevision) { sendJson(res, 400, { error: 'invalid_params' }); return; }
        const result = locked(() => {
          const fresh = lessonsLib.readLessons({ status: 'all' });
          const found = findScoped(fresh, id, scope);
          if (found.error) return { code: found.error === 'conflict' ? 409 : 404, body: { status: found.error } };
          const parent = found.lesson;
          if (parent.revision !== expectedRevision || lessonsLib.effectiveStatus(parent.meta) !== 'approved') {
            return { code: 409, body: { status: 'conflict', current: formatLesson(parent) } };
          }
          if (lessonsLib.isDuplicateRule(parent.rule, rule)) return { code: 400, body: { status: 'refused', reason: 'same_rule' } };
          const proposal = cli.proposeLocked({
            rule,
            project: scope,
            kind: parent.meta.kind,
            supersedes: parent.meta.id,
            source: 'ui edit',
          }, lessonsLib.todayISO());
          if (proposal.rejected) return { code: 400, body: { status: 'refused', reason: proposal.rejected } };
          const newId = (proposal.proposed || proposal.renewed).id;
          const known = lessonsLib.readLessons({ status: 'all' });
          const next = findScoped(known, newId, scope).lesson;
          const commands = next ? terminalCommandsForLesson(next, known) : {};
          return {
            code: 200,
            body: {
              status: 'pending',
              previous_rule: lessonsLib.redact(parent.rule, Infinity),
              lesson: next ? formatLesson(next) : null,
              commandsBlocked: !commands.approve,
              terminalCommand: commands.approve || '',
            },
          };
        });
        sendJson(res, result.code, result.body);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/lessons/revert') {
        const body = await parseJsonBody(req);
        const scope = String(body.scope || '');
        const id = String(body.id || '');
        const expectedRevision = String(body.expectedRevision || '');
        const version = Number(body.version);
        const from = body.from ? String(body.from) : '';
        if (!validScope(scope) || !id || !expectedRevision || !Number.isInteger(version) || version < 1) {
          sendJson(res, 400, { error: 'invalid_params' }); return;
        }
        const result = locked(() => {
          const fresh = lessonsLib.readLessons({ status: 'all' });
          const found = findScoped(fresh, id, scope);
          if (found.error) return { code: found.error === 'conflict' ? 409 : 404, body: { status: found.error } };
          const parent = found.lesson;
          if (parent.revision !== expectedRevision || lessonsLib.effectiveStatus(parent.meta) !== 'approved') {
            return { code: 409, body: { status: 'conflict', current: formatLesson(parent) } };
          }
          const matches = lessonFamily(fresh, parent).filter((item) =>
            Number(item.meta.version || 1) === version
            && lessonsLib.effectiveStatus(item.meta) === 'superseded'
            && (!from || item.meta.id === from));
          if (matches.length !== 1) return { code: matches.length ? 409 : 404, body: { status: matches.length ? 'conflict' : 'not_found' } };
          const old = matches[0];
          if (body.fromRevision && body.fromRevision !== old.revision) throw Error('conflict');
          const proposal = cli.proposeLocked({
            rule: old.rule,
            project: scope,
            kind: parent.meta.kind,
            supersedes: parent.meta.id,
            source: 'revert ' + old.meta.id,
          }, lessonsLib.todayISO(), old.meta.id);
          if (proposal.rejected) return { code: 400, body: { status: 'refused', reason: proposal.rejected } };
          const newId = (proposal.proposed || proposal.renewed).id;
          const known = lessonsLib.readLessons({ status: 'all' });
          const next = findScoped(known, newId, scope).lesson;
          const commands = next ? terminalCommandsForLesson(next, known) : {};
          return {
            code: 200,
            body: {
              status: 'pending',
              previous_rule: lessonsLib.redact(parent.rule, Infinity),
              lesson: next ? formatLesson(next) : null,
              commandsBlocked: !commands.approve,
              terminalCommand: commands.approve || '',
            },
          };
        });
        sendJson(res, result.code, result.body);
        return;
      }

      if (method === 'POST' && (url.pathname === '/api/lessons/pin' || url.pathname === '/api/lessons/archive')) {
        const body = await parseJsonBody(req);
        const scope = String(body.scope || '');
        const id = String(body.id || '');
        const expectedRevision = String(body.expectedRevision || '');
        if (!validScope(scope) || !id || !expectedRevision) { sendJson(res, 400, { error: 'invalid_params' }); return; }
        const isPin = url.pathname === '/api/lessons/pin';
        const result = locked(() => {
          const fresh = lessonsLib.readLessons({ status: 'all' });
          const found = findScoped(fresh, id, scope);
          if (found.error) return { code: found.error === 'conflict' ? 409 : 404, body: { status: found.error } };
          const lesson = found.lesson;
          if (lesson.revision !== expectedRevision || lessonsLib.effectiveStatus(lesson.meta) !== 'approved') {
            return { code: 409, body: { status: 'conflict', current: formatLesson(lesson) } };
          }
          if (fs.lstatSync(lesson.file).nlink !== 1) return { code: 400, body: { status: 'refused' } };
          const changes = isPin
            ? { status: 'approved', updated: lessonsLib.todayISO(), pinned: body.pinned ? true : undefined }
            : { status: 'archived', updated: lessonsLib.todayISO() };
          cli.update(lesson, changes);
          const refreshed = findScoped(lessonsLib.readLessons({ status: 'all' }), id, scope).lesson;
          return { code: 200, body: { status: 'success', lesson: formatLesson(refreshed) } };
        });
        sendJson(res, result.code, result.body);
        return;
      }

      if (method === 'POST' && ['/api/review/defer', '/api/review/ignore', '/api/review/merge'].includes(url.pathname)) {
        const body = await parseJsonBody(req);
        const scope = String(body.scope || '');
        const key = String(body.key || '');
        if (!validScope(scope) || !/^[a-f0-9]{64}$/.test(key)) { sendJson(res, 400, { error: 'invalid_params' }); return; }
        const opts = { candidate: key, semantic: body.semantic === true };
        if (url.pathname === '/api/review/defer') opts.defer = String(body.until || '');
        else if (url.pathname === '/api/review/ignore') opts.ignore = true;
        else opts.merge = String(body.rule || '');
        try {
          const known = lessonsLib.readLessons({ includeIncomplete: true });
          const report = clean.run(known, scope, opts, (status, next, data = {}) => {
            const response = { scope, status, next, ...data };
            // Capture command eligibility while the merge writer still owns the lock.
            if (opts.merge && data.id) {
              const fresh = lessonsLib.readLessons();
              const found = findScoped(fresh, data.id, scope);
              const commands = found.lesson ? terminalCommandsForLesson(found.lesson, fresh) : {};
              response.commandsBlocked = !commands.approve;
              response.terminalCommand = commands.approve || '';
            }
            return response;
          }, false);
          const code = report.status === 'conflict' ? 409 : report.status === 'refused' ? 400 : 200;
          sendJson(res, code, report);
        } catch (error) {
          const conflict = isConflict(error);
          sendJson(res, conflict ? 409 : 400, { status: conflict ? 'conflict' : 'refused', next: conflict ? conflictHint(error) : 'Check input values.', ...(conflict ? { failure: error.code || 'conflict' } : {}) });
        }
        return;
      }

      if (method === 'POST' && url.pathname === '/api/health/ping') {
        const sem = inspectSemantic();
        if (sem.mode !== 'enabled') { sendJson(res, 200, { ok: false, semantic: sem, ms: 0 }); return; }
        const s = semantic.settings();
        const started = Date.now();
        const result = semantic.embed([`${s.query_prefix}health check`], s, 2000);
        const ms = Date.now() - started;
        sendJson(res, 200, { ok: Boolean(result), semantic: sem, ms });
        return;
      }

      if (method === 'POST' && url.pathname === '/api/data/backup') {
        const report = require('./manage.cjs').execute(['backup', '--json']);
        sendJson(res, report.status === 'success' ? 200 : report.status === 'conflict' ? 409 : 400, report);
        return;
      }

      if (method === 'POST' && url.pathname === '/api/shutdown') {
        sendJson(res, 200, { status: 'closing' });
        setImmediate(() => {
          server.close(() => { if (typeof options.onShutdown === 'function') options.onShutdown(); });
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
        });
        return;
      }

      sendJson(res, 404, { error: 'not_found' });
    } catch (error) {
      if (isConflict(error)) {
        sendJson(res, 409, { status: 'conflict', failure: error.code || 'conflict', next: conflictHint(error) });
        return;
      }
      const code = error.statusCode || 500;
      sendJson(res, code, { error: code === 500 ? 'internal_error' : String(error?.message || error).slice(0, 160) });
    }
  });

  return {
    server,
    token,
    start(port = 0) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => {
          const addr = server.address();
          expectedHost = `127.0.0.1:${addr.port}`;
          expectedOrigin = `http://${expectedHost}`;
          const url = `${expectedOrigin}/#token=${token}`;
          resolve({ host: expectedHost, origin: expectedOrigin, port: addr.port, url });
        });
      });
    },
  };
}

function main(argv) {
  let port = 0;
  let lang = 'ar';
  let project = '';
  let noOpen = false;
  let forceOpen = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      process.stdout.write('Usage: zakera ui [--port N] [--lang ar|en] [--project NAME] [--no-open | --open]\n');
      process.stdout.write('Starts a temporary local loopback interface. Press Ctrl+C or click Close UI to stop it.\n');
      return 0;
    }
    if (arg === '--no-open') { noOpen = true; continue; }
    if (arg === '--open') { forceOpen = true; continue; }
    if (arg === '--port' && argv[i + 1] !== undefined) {
      port = Number(argv[++i]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) { process.stderr.write('zakera ui: --port must be 0..65535\n'); return 64; }
      continue;
    }
    if (arg === '--lang' && argv[i + 1] !== undefined) {
      lang = argv[++i];
      if (!['ar', 'en'].includes(lang)) { process.stderr.write('zakera ui: --lang must be ar or en\n'); return 64; }
      continue;
    }
    if (arg === '--project' && argv[i + 1] !== undefined) {
      project = argv[++i];
      if (!validScope(lessonsLib.safeProject(project))) { process.stderr.write('zakera ui: invalid --project name\n'); return 64; }
      continue;
    }
    process.stderr.write(`zakera ui: unknown option ${arg}\n`);
    return 64;
  }
  if (noOpen && forceOpen) { process.stderr.write('zakera ui: choose either --open or --no-open\n'); return 64; }

  const instance = createServer({
    lang,
    project,
    onShutdown: () => process.exit(0),
  });
  const stop = () => {
    instance.server.close(() => process.exit(0));
    if (typeof instance.server.closeAllConnections === 'function') instance.server.closeAllConnections();
    setTimeout(() => process.exit(0), 500).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  instance.start(port).then(({ url }) => {
    process.stdout.write(`Zakera UI (local only): ${url}\n`);
    process.stdout.write('Keep this URL private until you stop the UI. Stop with Ctrl+C or the Close UI button. The memory engine keeps running.\n');
    if (process.platform === 'darwin' && (forceOpen || (!noOpen && terminal.atTerminal()))) {
      const opener = spawn('/usr/bin/open', [url], { stdio: 'ignore', detached: true });
      const fallback = () => process.stderr.write('Browser did not open. Open the private link above manually.\n');
      opener.once('error', fallback);
      opener.once('exit', code => { if (code !== 0) fallback(); });
      opener.unref();
    }
  }).catch((error) => {
    process.stderr.write(`zakera ui: ${String(error?.message || error).slice(0, 200)}\n`);
    process.exitCode = 2;
  });
  return 0;
}

module.exports = { createServer, main };
