// One memory entry for every coding agent: zakera hook <event> --runtime=<agent>.
// Each agent's own hook or plugin sends its payload on stdin and gets the same memory back in the shape it reads.
//   session-start       the approved lessons of the project (session.cjs)
//   user-prompt-submit  first message of a session: approved lessons that match it (lookup.cjs)
//   first-turn          both together, for agents with a single hook at the start of a turn
//   tool-failure        a failed tool call: the approved lesson whose recorded error line matches
// Agents call their prompt hook on every message, so a marker per session (a hash, no content) keeps the
// answer to the first one. It is written after the answer went out: an agent that gave up waiting asks again.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const config = require('./config.cjs');
const session = require('./session.cjs');
const { lookup } = require('./lookup.cjs');
const semantic = require('./semantic.cjs');

const EVENTS = { 'session-start': 'SessionStart', 'user-prompt-submit': 'UserPromptSubmit', 'first-turn': 'UserPromptSubmit', 'tool-failure': 'PostToolUseFailure' };
const hookJson = (text, event) => ({ hookSpecificOutput: { hookEventName: EVENTS[event], additionalContext: text } });
const contextJson = (text) => ({ context: text });
const plain = (text) => text;
// What each agent reads back from a hook. "text" and "json" are for any agent that is not listed.
const AGENTS = {
  claude: hookJson,
  codex: hookJson,
  qwen: hookJson,
  commandcode: hookJson,
  cursor: (text) => ({ additional_context: text }),
  antigravity: (text) => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] }),
  hermes: contextJson,
  opencode: contextJson,
  kilo: contextJson,
  amp: contextJson,
  // Kimi adds plain text to the prompt. Grok hooks cannot add context: its rules file tells it to run the command.
  kimi: plain,
  grok: plain,
  text: plain,
  json: contextJson,
};
const SEEN_DAYS = 7;
// A single hook at the start of the turn may find the model asleep; these agents allow it the time to wake.
const WAKE_MS = 3000;

function promptOf(payload) {
  const value = payload.prompt ?? payload.submitted_prompt ?? payload.lastUserInput ?? payload.extra?.user_message ?? '';
  if (typeof value === 'string') return value;
  return Array.isArray(value) ? value.map((part) => (typeof part === 'string' ? part : part?.text)).filter((part) => typeof part === 'string').join('\n') : '';
}

function cwdOf(payload) {
  return [payload.cwd, payload.workspacePaths?.[0], payload.workspace_roots?.[0]].find((dir) => typeof dir === 'string' && path.isAbsolute(dir)) || process.cwd();
}

function errorOf(payload) {
  return [payload.error, payload.tool_response].map((value) => (typeof value === 'string' ? value : value ? JSON.stringify(value) : '')).filter(Boolean).join('\n');
}

// The file that says this session has its answer, or '' when the agent sends no session id.
function markerFor(runtime, payload) {
  const id = payload.session_id || payload.conversationId || payload.conversation_id;
  return id ? path.join(config.stateDir(), 'first-turn', `${runtime}-${crypto.createHash('sha256').update(String(id)).digest('hex').slice(0, 24)}`) : '';
}

// When the marker cannot be written the next message gets the memory again: twice is better than never.
function remember(marker) {
  const dir = path.dirname(marker);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(marker, '', { mode: 0o600 });
    const oldest = Date.now() - SEEN_DAYS * 24 * 60 * 60 * 1000;
    for (const other of fs.readdirSync(dir)) {
      try { if (fs.statSync(path.join(dir, other)).mtimeMs < oldest) fs.unlinkSync(path.join(dir, other)); } catch {}
    }
  } catch {}
}

// Antigravity asks before every model call; a subagent already has its task from the main one.
function notAFirstCall(runtime, payload) {
  return runtime === 'antigravity' && Boolean(payload.invocationNum || (payload.rootConversationId && payload.rootConversationId !== payload.conversationId));
}

// The agent's reply for this event, or null when there is nothing to add.
function respond(event, runtime, payload = {}) {
  if (!Object.hasOwn(EVENTS, event) || !Object.hasOwn(AGENTS, runtime)) return null;
  const cfg = config.settings();
  const cwd = cwdOf(payload);
  const parts = [];
  if (event === 'session-start') semantic.wake();
  if ((event === 'session-start' || event === 'first-turn') && cfg.session.enabled) {
    const result = session.build(cwd, runtime);
    session.logOutcome(result, runtime);
    parts.push(result.text);
  }
  if ((event === 'user-prompt-submit' || event === 'first-turn') && cfg.lookup.first_prompt) {
    parts.push(lookup('first-prompt', { prompt: promptOf(payload), cwd }, { runtime, timeoutMs: event === 'first-turn' ? WAKE_MS : undefined }));
  }
  if (event === 'tool-failure' && cfg.lookup.tool_failure) parts.push(lookup('tool-failure', { error: errorOf(payload), cwd }, { runtime }));
  const text = parts.filter(Boolean).join('\n\n');
  return text ? AGENTS[runtime](text, event) : null;
}

function render(value) { return value === null ? '' : `${typeof value === 'string' ? value : JSON.stringify(value)}\n`; }

// zakera hook <event> --runtime=<agent>
function main(argv) {
  const event = String(argv[0]);
  const runtime = String(argv.find((arg) => arg.startsWith('--runtime=')) || '').slice('--runtime='.length);
  // Own keys only: "constructor" is neither an event nor an agent.
  if (!Object.hasOwn(EVENTS, event) || !Object.hasOwn(AGENTS, runtime)) {
    process.stderr.write(`usage: zakera hook ${Object.keys(EVENTS).join('|')} --runtime=${Object.keys(AGENTS).join('|')}\n`);
    return 64;
  }
  let payload = {};
  // A person or Grok runs this from a shell, where stdin may never close.
  if (runtime !== 'grok' && !process.stdin.isTTY) { try { payload = JSON.parse(fs.readFileSync(0, 'utf8')) || {}; } catch { payload = {}; } }
  const once = event === 'user-prompt-submit' || event === 'first-turn';
  const marker = once ? markerFor(runtime, payload) : '';
  if (notAFirstCall(runtime, payload) || (marker && fs.existsSync(marker))) return 0;
  // Memory is an extra: a failure here is named on stderr and never fails the agent's turn.
  let reply;
  try { reply = render(respond(event, runtime, payload)); } catch (error) {
    process.stderr.write(`zakera hook: ${String(error?.message || error).slice(0, 200)}\n`);
    return 0;
  }
  process.stdout.on('error', () => {});
  process.stdout.write(reply, (error) => { if (marker && !error) remember(marker); });
  return 0;
}

module.exports = { AGENTS, EVENTS, respond, main };
