// Where zakera keeps its files, and its settings.
// Everything lives under one folder (ZAKERA_HOME, default ~/.zakera):
//   config.json   settings; a missing file or a missing key means the default below
//   lessons/      one folder per project, plus "global"; Markdown files, the source of truth
//   state/index.sqlite*  rebuildable vector index only
//   state/review/ decisions; connections.json and skills.json prove integration ownership
//   state/        also count logs and delivery markers; do not delete the whole folder to rebuild
//   engine/       the embedding model and its private socket
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOME = process.env.HOME || os.homedir();

const DEFAULTS = {
  // Another folder for the lessons, for example inside a notes vault. Empty means <home>/lessons.
  lessons_dir: '',
  // Folder name -> project name, when a repository folder is not named like its project.
  project_aliases: {},
  // invite: one line that tells the agent how to propose a lesson, also in a project that has none yet.
  session: { enabled: true, invite: true, total_chars: 6000, lessons_chars: 4500, lessons_max: 25, footer_chars: 200 },
  lookup: { first_prompt: true, adaptive: false, tool_failure: true, max_hits: 3, chars: 1500 },
  search: { result_chars: 4800 },
  lesson: { rule_max_chars: 200, evidence_max_chars: 300, expiry_days: null, dedupe_overlap: 0.85, max_per_call: 20 },
  semantic: {
    enabled: true,
    model: 'embeddinggemma-300m-qat-Q8_0',
    query_prefix: 'task: search result | query: ',
    document_prefix: 'title: none | text: ',
    min_score_auto: 0.46,
    min_score_search: 0.43,
    timeout_ms: 1500,
    query_max_chars: 1500,
    refresh_max_lessons: 16,
  },
};

function home() { return process.env.ZAKERA_HOME || path.join(HOME, '.zakera'); }
function configFile() { return path.join(home(), 'config.json'); }
function stateDir() { return path.join(home(), 'state'); }
function engineDir() { return path.join(home(), 'engine'); }
function socketFile() { return process.env.ZAKERA_ENGINE_SOCKET || path.join(engineDir(), 'run/engine.sock'); }

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

// The defaults with config.json on top. A broken file is an error the caller reports: guessing would hide it.
function settings() {
  let user = {};
  try { user = JSON.parse(fs.readFileSync(configFile(), 'utf8')); } catch (error) {
    if (error.code !== 'ENOENT') throw Error(`${configFile()} is not valid JSON`);
  }
  if (!isObject(user)) throw Error(`${configFile()} must hold a JSON object`);
  if ('project_aliases' in user && (!isObject(user.project_aliases) ||
    Object.values(user.project_aliases).some((name) => typeof name !== 'string' || !name.trim()))) {
    throw Error('config.json: project_aliases must map names or paths to non-empty strings');
  }
  const merged = {};
  for (const [key, value] of Object.entries(DEFAULTS)) {
    merged[key] = isObject(value) ? { ...value, ...(isObject(user[key]) ? user[key] : {}) } : (user[key] ?? value);
  }
  for (const group of ['session', 'lookup', 'search', 'lesson']) {
    for (const [key, value] of Object.entries(DEFAULTS[group])) {
      const got = merged[group][key];
      if (key === 'expiry_days') {
        if (got !== null && (!Number.isSafeInteger(got) || got < 1)) throw Error('config.json: lesson.expiry_days must be null or a positive integer');
        continue;
      }
      const ok = typeof value === 'boolean' ? typeof got === 'boolean' : typeof got === 'number' && got > 0;
      if (!ok) throw Error(`config.json: ${group}.${key} is missing or invalid`);
    }
  }
  if (typeof merged.lessons_dir !== 'string') throw Error('config.json: lessons_dir must be a string');
  // Keep word search available, but let semanticSettings report a malformed section.
  if ('semantic' in user && !isObject(user.semantic)) merged.semantic = { ...DEFAULTS.semantic, enabled: null };
  return merged;
}

function lessonsRoot() {
  if (process.env.ZAKERA_LESSONS) return process.env.ZAKERA_LESSONS;
  const dir = settings().lessons_dir;
  return dir ? dir.replace(/^~(?=\/|$)/, HOME) : path.join(home(), 'lessons');
}

// Paths are shown with ~ so a pasted result does not carry the user's name.
function short(file) { return String(file).replace(HOME, '~'); }

module.exports = { HOME, DEFAULTS, home, configFile, stateDir, engineDir, socketFile, settings, lessonsRoot, short };
