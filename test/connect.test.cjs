// Connecting and disconnecting agents, always in a throwaway home.
const assert = require('node:assert/strict');
const { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

const BIN = path.join(__dirname, '../bin/zakera.cjs');
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

function fixture(files = {}) {
  const home = mkdtempSync(path.join(tmpdir(), 'zakera-connect-'));
  for (const [name, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(home, name)), { recursive: true }); writeFileSync(path.join(home, name), text); }
  const env = { ...process.env, HOME: home, ZAKERA_HOME: path.join(home, '.zakera') };
  for (const name of ['ZAKERA_LESSONS', 'ZAKERA_ENGINE_SOCKET', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME']) delete env[name];
  const run = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env, input: '' });
  return { home, run, file: (name) => path.join(home, name), text: (name) => readFileSync(path.join(home, name), 'utf8'), done: () => rmSync(home, { recursive: true, force: true }) };
}

const other = { hooks: [{ type: 'command', command: 'echo mine' }] };
// Every agent, with settings a user could already have.
const EVERYONE = {
  '.claude/settings.json': json({ model: 'x', hooks: { SessionStart: [other], Stop: [other] } }),
  '.codex/hooks.json': json({ hooks: { UserPromptSubmit: [other] } }),
  '.cursor/hooks.json': json({ version: 1, hooks: { stop: [{ command: 'echo mine' }] } }),
  '.gemini/config/hooks.json': json({ mine: { PreInvocation: [] } }),
  '.kimi-code/config.toml': 'model = "k"\n\n[[hooks]]\nevent = "Stop"\ncommand = "echo mine"\n',
  '.qwen/settings.json': json({ theme: 'dark' }),
  '.hermes/config.yaml': 'model: h\n',
  '.commandcode/settings.json': json({}),
  '.config/opencode/opencode.json': '{}',
  '.config/kilo/kilo.jsonc': '{}',
  '.config/amp/settings.json': '{}',
  '.grok/AGENTS.md': '# My rules\n\nBe brief.\n',
};
const WRITTEN = ['.config/opencode/plugins/zakera.ts', '.config/kilo/plugin/zakera.ts', '.config/amp/plugins/zakera.ts'];

test('connect adds zakera to every agent found, keeps what was there, and disconnect gives the files back as they were', () => {
  const f = fixture(EVERYONE);
  try {
    const result = f.run('connect', '--yes');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stdout.match(/ connected/g).length, 12, result.stdout);
    const claude = JSON.parse(f.text('.claude/settings.json'));
    assert.deepEqual([claude.model, claude.hooks.SessionStart[0], claude.hooks.Stop], ['x', other, [other]]);
    assert.match(claude.hooks.SessionStart[1].hooks[0].command, /hook session-start --runtime=claude$/);
    assert.deepEqual(Object.keys(claude.hooks), ['SessionStart', 'Stop', 'UserPromptSubmit', 'PostToolUseFailure']);
    assert.equal(JSON.parse(f.text('.codex/hooks.json')).hooks.SessionStart[0].matcher, 'startup|clear|compact');
    assert.match(f.text('.kimi-code/config.toml'), /echo mine"\n\n# >>> zakera >>>\n\[\[hooks\]\]/);
    assert.match(f.text('.hermes/config.yaml'), /^model: h\n\n# >>> zakera >>>\nhooks:\n {2}pre_llm_call:/);
    for (const name of WRITTEN) assert.match(f.text(name), /Approved lessons from zakera/);

    // A second time changes nothing, not even the order: Codex ties its trust to a hook's place in the file.
    const before = Object.keys(EVERYONE).map(f.text);
    assert.equal(f.run('connect', '--yes').stdout.match(/already connected/g).length, 12);
    assert.deepEqual(Object.keys(EVERYONE).map(f.text), before);

    assert.equal(f.run('disconnect', '--yes').status, 0);
    for (const [name, text] of Object.entries(EVERYONE)) assert.equal(f.text(name), text, name);
    for (const name of WRITTEN) assert.equal(existsSync(f.file(name)), false, name);
  } finally { f.done(); }
});

test('nothing is written without a yes, and a dry run only shows the plan', () => {
  const f = fixture({ '.claude/settings.json': json({}) });
  try {
    const refused = f.run('connect');
    assert.equal(refused.status, 77);
    assert.match(refused.stdout, /Claude Code +add to ~\/\.claude\/settings\.json/);
    assert.equal(f.run('connect', '--dry-run').status, 0);
    assert.equal(f.text('.claude/settings.json'), json({}));
    assert.equal(existsSync(f.file('.zakera/backups')), false);
  } finally { f.done(); }
});

test('settings that cannot be changed with certainty are left alone, with the lines to add by hand', () => {
  const files = {
    '.claude/settings.json': '{\n  // my note\n  "model": "x"\n}\n',
    '.codex/hooks.json': json({ hooks: [] }),
    '.hermes/config.yaml': 'hooks:\n  on_exit: []\n',
    '.kimi-code/config.toml': 'hooks = []\n',
    '.config/amp/plugins/zakera.ts': 'export default 1\n',
  };
  const f = fixture(files);
  try {
    const result = f.run('connect', '--yes');
    assert.equal(result.stdout.match(/left alone/g).length, 5, result.stdout);
    for (const [name, text] of Object.entries(files)) assert.equal(f.text(name), text, name);
    assert.match(f.run('connect', 'claude', '--print').stdout, /hook session-start --runtime=claude/);
  } finally { f.done(); }
});

test('a changed file keeps its mode and its symlink, and its copy is readable by the user only', () => {
  const f = fixture({ 'dotfiles/claude.json': json({ model: 'x' }) });
  try {
    chmodSync(f.file('dotfiles/claude.json'), 0o640);
    mkdirSync(f.file('.claude'));
    symlinkSync(f.file('dotfiles/claude.json'), f.file('.claude/settings.json'));
    assert.equal(f.run('connect', 'claude', '--yes').status, 0);
    assert.equal(lstatSync(f.file('.claude/settings.json')).isSymbolicLink(), true);
    assert.match(f.text('dotfiles/claude.json'), /--runtime=claude/);
    assert.equal(statSync(f.file('dotfiles/claude.json')).mode & 0o777, 0o640);
    const dir = f.file('.zakera/backups'); const stamp = readdirSync(dir)[0];
    const copy = path.join(dir, stamp, readdirSync(path.join(dir, stamp))[0]);
    assert.equal(readFileSync(copy, 'utf8'), json({ model: 'x' }));
    assert.equal(statSync(copy).mode & 0o777, 0o600);
  } finally { f.done(); }
});

test('an old zakera line is replaced, not doubled, and a hook shared with another command keeps the other one', () => {
  const old = { type: 'command', command: '/old/zakera hook session-start --runtime=claude' };
  const f = fixture({ '.claude/settings.json': json({ hooks: { SessionStart: [{ hooks: [old, other.hooks[0]] }] } }) });
  try {
    f.run('connect', '--yes');
    const text = f.text('.claude/settings.json');
    assert.doesNotMatch(text, /\/old\/zakera/);
    assert.deepEqual(JSON.parse(text).hooks.SessionStart[0], other);
    assert.equal(text.match(/hook session-start/g).length, 1);
  } finally { f.done(); }
});

test('only the named agents are changed, and unknown names are refused', () => {
  const f = fixture({ '.claude/settings.json': json({}), '.cursor/hooks.json': json({ version: 1 }) });
  try {
    assert.equal(f.run('connect', 'cursor', '--yes').status, 0);
    assert.equal(f.text('.claude/settings.json'), json({}));
    assert.equal(f.run('connect', 'constructor', '--yes').status, 64);
    assert.equal(f.run('connect', '--list').stdout.trim(), 'Claude Code, Cursor');
  } finally { f.done(); }
});

test('disconnect refuses to infer ownership from matching commands when the registry is missing', () => {
  const file = '.claude/settings.json';
  const f = fixture({ [file]: '{}' });
  try {
    assert.equal(f.run('connect', 'claude', '--yes').status, 0);
    rmSync(f.file('.zakera/state/connections.json'));
    const settings = JSON.parse(f.text(file));
    const group = settings.hooks.SessionStart[0];
    const owned = group.hooks[0];
    const neighbors = [
      { command: 'my-zakera hook session-start --runtime=claude' },
      { command: '/elsewhere/zakera hook session-start --runtime=claude' },
      { command: owned.command + ' && echo mine' },
      { command: owned.command.replace('--runtime=claude', '--runtime=codex') },
      { command: owned.command.replace('session-start', 'tool-failure') },
    ];
    group.hooks.push(...neighbors);
    settings.hooks.Stop = [{ hooks: [owned] }];
    writeFileSync(f.file(file), json(settings));
    const before = f.text(file);
    const result = f.run('disconnect', '--yes');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /ownership record missing/);
    assert.match(result.stdout, /--print/);
    assert.equal(f.text(file), before);
  } finally { f.done(); }
});

test('corrupt or manually edited connection ownership never changes settings', () => {
  const f = fixture({ '.claude/settings.json': '{}' });
  try {
    assert.equal(f.run('connect', 'claude', '--yes').status, 0);
    const file = f.file('.zakera/state/connections.json');
    const original = f.text('.zakera/state/connections.json');
    const before = f.text('.claude/settings.json');
    for (const value of ['{', json([{ ...JSON.parse(original)[0], launcher: '/another/zakera' }])]) {
      writeFileSync(file, value);
      const result = f.run('disconnect', '--yes');
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /trusted backup|trusted.*backup/);
      assert.equal(f.text('.claude/settings.json'), before);
    }
    writeFileSync(file, original);
    writeFileSync(f.file('.claude/settings.json'), before.replace('--runtime=claude', '--runtime=claude --edited'));
    const edited = f.text('.claude/settings.json');
    const result = f.run('disconnect', '--yes');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /edited/);
    assert.equal(f.text('.claude/settings.json'), edited);
  } finally { f.done(); }
});

test('a changed plugin blocks removal without editing other agent files', () => {
  const f = fixture(EVERYONE);
  try {
    assert.equal(f.run('connect', 'amp', 'claude', '--yes').status, 0);
    const file = WRITTEN[2];
    const edited = f.text(file) + '// local change\n';
    writeFileSync(f.file(file), edited);
    const before = f.text('.claude/settings.json');
    assert.notEqual(f.run('disconnect', '--yes').status, 0);
    assert.equal(f.text(file), edited);
    assert.equal(f.text('.claude/settings.json'), before);
  } finally { f.done(); }
});

test('every agent has its manual section, and the files an agent gets match what the section says', () => {
  const f = fixture();
  try {
    for (const name of ['claude', 'codex', 'cursor', 'antigravity', 'kimi', 'qwen', 'hermes', 'commandcode', 'opencode', 'kilo', 'amp', 'grok', 'other']) assert.match(f.run('connect', name, '--print').stdout, new RegExp(`^## ${name}\n`), name);
    const fromGuide = (name) => JSON.parse(/```json\n([\s\S]*?)```/.exec(f.run('connect', name, '--print').stdout)[1]);
    const files = { claude: '.claude/settings.json', codex: '.codex/hooks.json', cursor: '.cursor/hooks.json', antigravity: '.gemini/config/hooks.json', qwen: '.qwen/settings.json', commandcode: '.commandcode/settings.json' };
    for (const [name, file] of Object.entries(files)) { assert.equal(f.run('connect', name, '--yes').status, 0, name); assert.deepEqual(JSON.parse(f.text(file)), fromGuide(name), name); }
  } finally { f.done(); }
});
