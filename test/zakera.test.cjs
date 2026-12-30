// A small fake engine on a Unix socket stands in for the model: it "understands" that a few Arabic and English
// words mean the same, so the tests are exact and need no model. The real model is judged by "zakera exam".
const assert = require('node:assert/strict');
const { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const test = require('node:test');

const ROOT = path.join(__dirname, '..');
const BIN = path.join(ROOT, 'bin/zakera.cjs');

// Dimension 0 is "undo", 1 is "secrets", 2 is "colour", 3 is everything else.
const ENGINE = `
const http = require('node:http'), fs = require('node:fs');
const [socket, log, delay, more] = process.argv.slice(1);
const ideas = [/undo|revert|رجّع|تراجع/i, /secret|token|أسرار|مفاتيح/i, /colour|لون/i];
http.createServer((req, res) => {
  let body = ''; req.on('data', (part) => { body += part; });
  req.on('end', () => {
    const input = JSON.parse(body).input;
    fs.appendFileSync(log, input.length + '\\n');
    const data = input.map((text, index) => { const v = ideas.map((idea) => idea.test(text) ? 1 : 0); v.push(v.includes(1) ? 0.1 : 1); for (let i = 0; i < Number(more || 0); i += 1) v.push(0); return { index, embedding: v }; });
    setTimeout(() => res.end(JSON.stringify({ data })), Number(delay));
  });
}).listen(socket, () => process.stdout.write('ready'));
`;

// more: extra numbers per vector, to stand in for another model.
async function engine(home, delay = 0, more = 0) {
  const socket = path.join(home, 'e.sock'), log = path.join(home, 'engine.log');
  writeFileSync(log, '');
  const child = spawn(process.execPath, ['-e', ENGINE, socket, log, String(delay), String(more)], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('exit', () => reject(Error('fake engine did not start'))); });
  return { socket, embedded: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(Number), stop: () => { child.removeAllListeners(); child.kill(); } };
}

// A throwaway home with one repository, "shop". Session start shows lessons by name only (lessons_chars: 1),
// so the first-prompt lookup has something to add; a test that wants them in full sets its own budget.
function fixture({ semantic, session, lookup } = {}) {
  const home = mkdtempSync(path.join(process.platform === 'linux' ? require('node:os').homedir() : tmpdir(), 'zakera-'));
  const data = path.join(home, '.zakera'), repo = path.join(home, 'repo/shop'), lessons = path.join(data, 'lessons');
  mkdirSync(path.join(repo, '.git'), { recursive: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(path.join(data, 'config.json'), JSON.stringify({ session: { lessons_chars: 1, ...session }, ...(semantic ? { semantic } : {}), ...(lookup ? { lookup } : {}) }));
  const env = { ...process.env, HOME: home, ZAKERA_HOME: data, ZAKERA_ENGINE_SOCKET: path.join(home, 'e.sock') };
  delete env.ZAKERA_LESSONS;
  const lesson = (name, rule, { project = 'global', status = 'approved', front = '', what = 'Something happened.', extra = '' } = {}) => {
    mkdirSync(path.join(lessons, project), { recursive: true });
    const file = path.join(lessons, project, `${name}.md`);
    writeFileSync(file, `---\ntype: lesson\nid: L-${name}\nproject: ${project}\nkind: mistake\nstatus: ${status}\ncreated: 2026-01-01\nconfidence: 0.8\n${front}---\n# ${rule}\n\n## What happened\n${what}\n${extra}`);
    return file;
  };
  const run = (args, input = '', cwd = repo) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env, input, cwd });
  const find = (query, args = []) => JSON.parse(run(['search', query, '--json', ...args]).stdout);
  const hook = (event, runtime, payload = {}) => run(['hook', event, `--runtime=${runtime}`], JSON.stringify({ cwd: repo, ...payload }));
  const inProcess = (code, ...args) => spawnSync(process.execPath, ['-e', code, ...args], { encoding: 'utf8', env, cwd: repo });
  return { home, data, repo, lessons, env, lesson, run, find, hook, inProcess, index: path.join(data, 'state/index.sqlite'), names: (result) => result.hits.map((hit) => path.basename(hit.file, '.md')) };
}

async function withEngine(run, options = {}) {
  const f = fixture(options);
  const server = await engine(f.home, options.delay);
  try { await run(f, server); } finally { server.stop(); rmSync(f.home, { recursive: true, force: true }); }
}
const added = (result) => JSON.parse(result.stdout).hookSpecificOutput.additionalContext;

test('an Arabic question finds an English lesson, inside its project only, and never a rejected one', () => withEngine((f) => {
  f.lesson('undo', 'Revert only the last commit when asked.');
  f.lesson('undo-blog', 'Undo in the blog project needs a backup.', { project: 'blog' });
  f.lesson('undo-rejected', 'Undo everything at once.', { status: 'rejected' });
  f.lesson('secrets', 'Never print a secret.');
  const result = f.find('رجّع آخر حاجة');
  assert.equal(result.meaning, 'ok');
  assert.deepEqual(f.names(result), ['undo']);
  assert.deepEqual(f.names(f.find('رجّع آخر حاجة', ['--project', 'blog'])).sort(), ['undo', 'undo-blog']);
}));

test('only new and changed lessons are embedded again, and removed ones leave the index', () => withEngine((f, server) => {
  f.lesson('undo', 'Revert only the last commit.');
  const secrets = f.lesson('secrets', 'Never print a secret.');
  f.find('undo it');
  f.find('undo it');
  f.lesson('undo', 'Revert only the last commit, never two.');
  f.find('undo it');
  f.lesson('secrets', 'Never print a secret.', { status: 'rejected' });
  f.find('undo it');
  assert.deepEqual(server.embedded(), [3, 1, 2, 1]); // each count includes the question itself
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(f.index, { readOnly: true });
  try { assert.equal(db.prepare('select file from lessons').all().map((row) => row.file).includes(secrets), false); } finally { db.close(); }
  assert.equal(statSync(f.index).mode & 0o777, 0o600);
}));

test('clean only uses the local model on request and never creates a project record or index', () => withEngine(f => {
  f.lesson('undo','Undo a schema migration.',{project:'shop'});
  f.lesson('revert','Revert broken changes safely.',{project:'shop'});
  const preview = (...args) => JSON.parse(f.run(['clean','--json',...args]).stdout);
  assert.equal(preview().semantic,'not_requested');
  const report = preview('--semantic');
  assert.equal(report.semantic,'available');
  assert.equal(report.candidates[0].kind,'semantic');
  assert.ok(!report.candidates[0].choices.includes('merge'));
  assert.equal(existsSync(f.index),false);
  assert.equal(existsSync(path.join(f.data,'projects')),false);
  assert.equal(existsSync(path.join(f.data,'state')),false);
}));

test('the first search by a person sees every lesson, however many are new; a hook takes them in batches', () => withEngine((f, server) => {
  for (let n = 0; n < 40; n += 1) f.lesson(`undo-${String(n).padStart(2, '0')}`, `Undo number ${n} the careful way.`);
  f.hook('user-prompt-submit', 'claude', { session_id: 'b1', prompt: 'undo it' });
  f.find('undo it');
  assert.deepEqual(server.embedded().slice(-2), [17, 25]); // each count includes the question itself
}));

test('a damaged index is dropped and filled again, whether the damage is in its first bytes or in a later page', () => withEngine((f) => {
  for (let n = 0; n < 40; n += 1) f.lesson(`undo-${String(n).padStart(2, '0')}`, `Undo number ${n} the careful way.`);
  for (let n = 0; n < 3; n += 1) f.find('undo it');
  writeFileSync(f.index, 'this is not a database, only text that is long enough to be read as a header');
  for (let n = 0; n < 3; n += 1) assert.equal(f.find('undo it').meaning, 'ok');
  const bytes = readFileSync(f.index);
  assert.ok(bytes.length > 8192, String(bytes.length));
  bytes.fill(0x5a, 4096);
  writeFileSync(f.index, bytes);
  for (let n = 0; n < 3; n += 1) assert.equal(f.find('undo it').meaning, 'ok');
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(f.index, { readOnly: true });
  try { assert.equal(db.prepare('select count(*) as n from lessons').get().n, 40); } finally { db.close(); }
}));

test('vectors from another model are embedded again, and the word search answers meanwhile', async () => {
  const f = fixture();
  let server = await engine(f.home);
  try {
    f.lesson('undo', 'Undo only the last commit.');
    assert.equal(f.find('undo it').hits[0].meaning, 1);
    server.stop();
    rmSync(server.socket, { force: true });
    server = await engine(f.home, 0, 2);
    const first = f.find('undo it');
    assert.deepEqual(f.names(first), ['undo']);
    assert.equal(first.hits[0].meaning, undefined);
    assert.equal(f.find('undo it').hits[0].meaning, 1);
    assert.equal(JSON.parse(f.run(['status']).stdout).status, 'healthy');
  } finally { server.stop(); rmSync(f.home, { recursive: true, force: true }); }
});

test('an exact error line comes first, and a proposed lesson is labelled and never takes its place', () => withEngine((f) => {
  f.lesson('undo', 'Revert only the last commit.');
  f.lesson('build', 'Check the build target.', { extra: '\n## Error signature\nerror TS2550: Property findLast does not exist\n' });
  f.lesson('undo-idea', 'Undo needs a second look.', { status: 'proposed' });
  const result = f.find('undo failed with error TS2550: Property findLast does not exist');
  assert.equal(result.hits[0].signature_match, true);
  assert.deepEqual(f.names(result), ['build', 'undo', 'undo-idea']);
  assert.equal(result.hits[2].status, 'proposed');
  assert.match(f.run(['search', 'undo second look']).stdout, /not approved yet/);
  assert.deepEqual(f.names(f.find('Undo needs a second look error TS2550: Property findLast does not exist', ['--limit', '1'])), ['build']);
}));

test('the word search answers when the engine is missing, slow, switched off or badly configured', async () => {
  const cases = [{}, { delay: 400, semantic: { timeout_ms: 100 } }, { semantic: { enabled: false } }, { semantic: { timeout_ms: 'soon' } }];
  for (const [i, options] of cases.entries()) {
    const f = fixture(options);
    const server = i === 0 ? null : await engine(f.home, options.delay);
    try {
      f.lesson('undo', 'Undo only the last commit.');
      const result = f.find('undo the commit');
      assert.deepEqual(f.names(result), ['undo'], `case ${i}`);
      assert.equal(result.hits[0].meaning, undefined, `case ${i}`);
      assert.equal(f.names(f.find('رجّع آخر حاجة')).length, 0, `case ${i}`);
    } finally { server?.stop(); rmSync(f.home, { recursive: true, force: true }); }
  }
});

test('the first message gets approved lessons that match it, once, as whole entries inside the cap', () => withEngine((f) => {
  for (const n of [1, 2, 3]) f.lesson(`undo-${n}`, `Undo case ${n} ${'with great care '.repeat(10)}.`, { what: `It went wrong ${'and so on '.repeat(30)}` });
  f.lesson('undo-idea', 'Undo ideas wait for approval.', { status: 'proposed' });
  f.lesson('undo-old', 'Undo with the old tool.', { front: 'expires: 2020-01-01\n' });
  f.lesson('secrets', 'Never print a secret.');
  const first = f.hook('user-prompt-submit', 'claude', { session_id: 's1', prompt: 'undo it' });
  const text = added(first);
  assert.ok(text.length <= 1500, String(text.length));
  assert.equal(text.match(/\n {2}file: /g).length, 3);
  assert.equal(text.match(/Undo case 1/g).length, 1);
  assert.doesNotMatch(text, /secret|wait for approval|old tool/);
  assert.equal(f.hook('user-prompt-submit', 'claude', { session_id: 's1', prompt: 'undo it' }).stdout, '');
  const log = readFileSync(path.join(f.data, 'state/search.jsonl'), 'utf8');
  assert.doesNotMatch(log, /undo/i); // counts only, never the text
}));

test('a lesson shown at session start is not sent again, and a matching one further down the list is', () => withEngine((f) => {
  for (let n = 0; n < 11; n += 1) f.lesson(`a-undo-${String(n).padStart(2, '0')}`, `Undo step ${n} with care.`);
  f.lesson('z-undo-hidden', 'Undo the hidden way.', { front: 'confidence: 0.1\n' });
  const start = added(f.hook('session-start', 'claude', { session_id: 's2' }));
  assert.match(start, /Undo step 0 with care/);
  assert.match(start, /by name; search for the full text\] z-undo-hidden/);
  const text = added(f.hook('user-prompt-submit', 'claude', { session_id: 's2', prompt: 'undo it' }));
  assert.match(text, /Undo the hidden way/);
  assert.doesNotMatch(text, /Undo step/);
}, { session: { lessons_chars: 4500, lessons_max: 11 } }));

test('the request is read without the app text around it, and a short request still reaches the model', () => withEngine((f) => {
  f.lesson('undo', 'Revert only the last commit.');
  f.lesson('keys', 'Never print a secret.');
  const tabs = Array.from({ length: 40 }, (_, n) => `- SecretTokenPanel${n}.tsx`).join('\n');
  const text = added(f.hook('user-prompt-submit', 'codex', { session_id: 's3', prompt: `# Context from my IDE setup:\n\n## Open tabs:\n${tabs}\n\n## My request:\nundo it` }));
  assert.match(text, /Revert only the last commit/);
  assert.doesNotMatch(text, /Never print a secret/);
  const short = f.find('رجّع دي');
  assert.equal(short.meaning, 'ok');
  assert.deepEqual(f.names(short), ['undo']);
}));

test('every agent gets the same memory in the shape it reads, and unknown names are refused', () => withEngine((f) => {
  f.lesson('undo', 'Revert only the last commit.', { project: 'shop' });
  const text = (agent, event, payload) => f.hook(event, agent, payload).stdout;
  assert.match(JSON.parse(text('claude', 'session-start')).hookSpecificOutput.additionalContext, /project: shop/);
  assert.equal(JSON.parse(text('codex', 'session-start')).hookSpecificOutput.hookEventName, 'SessionStart');
  assert.match(JSON.parse(text('cursor', 'session-start', { workspace_roots: [f.repo], cwd: undefined })).additional_context, /project: shop/);
  assert.match(JSON.parse(text('antigravity', 'first-turn', { conversationId: 'a1', lastUserInput: 'undo it' })).injectSteps[0].systemMessage.systemMessage, /Revert only the last commit/);
  assert.equal(text('antigravity', 'first-turn', { conversationId: 'a2', invocationNum: 3, lastUserInput: 'undo it' }), '');
  for (const agent of ['hermes', 'opencode', 'kilo', 'amp', 'json']) assert.match(JSON.parse(text(agent, 'first-turn', { session_id: agent, prompt: 'undo it' })).context, /Revert only the last commit/, agent);
  for (const agent of ['kimi', 'text']) assert.match(text(agent, 'first-turn', { session_id: agent, prompt: 'undo it' }), /^\[zakera\] project: shop/, agent);
  assert.equal(text('kimi', 'first-turn', { session_id: 'kimi', prompt: 'undo it' }), '');
  for (const [event, agent] of [['session-start', 'nobody'], ['first-turn', 'constructor'], ['constructor', 'claude'], ['stop', 'claude']]) {
    const result = f.hook(event, agent, { session_id: 'x', prompt: 'undo it' });
    assert.equal(result.status, 64, `${event} ${agent}`);
    assert.equal(result.stdout, '');
  }
}));

test('an agent that gives up before the answer gets the memory with its next message', () => withEngine(async (f) => {
  f.lesson('undo', 'Revert only the last commit.');
  const slow = spawn(process.execPath, [BIN, 'hook', 'first-turn', '--runtime=hermes'], { env: f.env, cwd: f.repo, stdio: ['pipe', 'pipe', 'ignore'] });
  slow.stdin.end(JSON.stringify({ session_id: 'gone', cwd: f.repo, prompt: 'undo it' }));
  await new Promise((resolve) => setTimeout(resolve, 150));
  slow.kill('SIGKILL');
  await new Promise((resolve) => slow.once('exit', resolve));
  assert.deepEqual(existsSync(path.join(f.data, 'state/first-turn')) ? readdirSync(path.join(f.data, 'state/first-turn')) : [], []);
}, { delay: 1500, semantic: { timeout_ms: 3000 } }));

test('adaptive turns retry after silence, isolate projects and reset after compaction', () => withEngine(f => {
  const call = (prompt, extra = {}) => f.hook('user-prompt-submit', 'claude', { session_id:'private-token', prompt, ...extra }).stdout;
  const other = path.join(f.home,'other');
  mkdirSync(path.join(other,'.git'), {recursive:true});
  const file = f.lesson('undo','Undo only the last commit.');
  assert.equal(call('أهلًا!'), '');
  assert.equal(call('colour'), '');
  assert.match(call('undo it'), /Undo only/);
  assert.equal(call('رجّع'), '');
  assert.match(call('undo it',{cwd:other}), /Undo only/);
  assert.match(call('undo it',{session_id:null}), /Undo only/);
  assert.match(call('undo it',{session_id:null}), /Undo only/);
  f.hook('session-start','claude',{session_id:'private-token',source:'compact'});
  assert.match(call('undo it'), /Undo only/);
  writeFileSync(file, readFileSync(file,'utf8').replace('Undo only','Undo carefully'));
  assert.match(call('undo it'), /Undo carefully/);
  assert.equal(call('undo it'), '');
  const dir = path.join(f.data,'state/first-turn');
  for (const name of readdirSync(dir)) assert.doesNotMatch(name + readFileSync(path.join(dir,name),'utf8'), /private-token|undo|carefully|shop|رجّع/i);
}, { lookup:{ adaptive:true } }));

test('combined adaptive turns send startup once and retry a timed-out search', async () => {
  const f = fixture({ lookup:{adaptive:true}, semantic:{timeout_ms:100}, session:{lessons_chars:4500,lessons_max:1} });
  const slow = await engine(f.home, 400);
  try {
    f.lesson('a-start','Keep secrets private.');
    f.lesson('z-undo','Revert the latest commit.');
    const turn = prompt => f.hook('first-turn','qwen',{session_id:'single',prompt}).stdout;
    assert.match(turn('hello'), /Keep secrets private/);
    assert.equal(turn('رجّع'), '');
    writeFileSync(path.join(f.data,'config.json'), JSON.stringify({lookup:{adaptive:true},semantic:{timeout_ms:2000}}));
    const reply = turn('رجّع');
    assert.match(reply,/Revert the latest commit/);
    assert.doesNotMatch(reply,/Keep secrets private/);
    assert.equal(turn('undo'), '');
    assert.match(f.run(['recall','undo']).stdout,/Revert the latest commit/);
  } finally { slow.stop(); rmSync(f.home,{recursive:true,force:true}); }
});

test('disabled lookup wins over adaptive and a clipped start does not suppress a full match', () => {
  const f = fixture({ semantic:{enabled:false}, session:{lessons_chars:4500,total_chars:60}, lookup:{adaptive:true} });
  try {
    f.lesson('stock','Verify warehouse inventory.');
    const payload = { session_id:'clip',prompt:'warehouse inventory' };
    assert.ok(added(f.hook('session-start','claude',payload)).length <= 60);
    assert.match(f.hook('user-prompt-submit','claude',payload).stdout,/Verify warehouse/);
    writeFileSync(path.join(f.data,'config.json'),JSON.stringify({ lookup:{first_prompt:false,adaptive:true} }));
    assert.equal(f.hook('user-prompt-submit','claude',{...payload,session_id:'disabled'}).stdout,'');
  } finally { rmSync(f.home,{recursive:true,force:true}); }
});

test('a failed tool call brings the approved lesson whose error line matches, and only that', () => withEngine((f) => {
  f.lesson('build', 'Check the build target.', { extra: '\n## Error signature\nerror TS2550: Property findLast does not exist\n' });
  f.lesson('link', 'Check the linker flags.', { status: 'proposed', extra: '\n## Error signature\nerror LNK2019: unresolved external symbol main\n' });
  const hit = f.hook('tool-failure', 'claude', { error: 'src/a.ts(3,9): error TS2550: Property findLast does not exist on type' });
  assert.equal(JSON.parse(hit.stdout).hookSpecificOutput.hookEventName, 'PostToolUseFailure');
  assert.match(added(hit), /Check the build target/);
  assert.equal(f.hook('tool-failure', 'claude', { error: 'error LNK2019: unresolved external symbol main' }).stdout, '');
  assert.equal(f.hook('tool-failure', 'claude', { error: 'something else broke' }).stdout, '');
}));

test('a lesson reaches agents only after a person approves it', () => withEngine((f) => {
  const added1 = f.run(['lesson', 'add', 'Undo migrations through the rollback script', '--project', 'shop', '--what', 'A manual undo left the schema half changed.']);
  assert.equal(added1.status, 0, added1.stderr);
  const { id } = JSON.parse(added1.stdout).proposed[0];
  const prompt = { prompt: 'undo the migrations through the rollback script' };
  assert.doesNotMatch(f.hook('first-turn', 'opencode', { session_id: 'p1', ...prompt }).stdout, /rollback script/);
  // No terminal here, as in an agent's shell tool: the approval is refused.
  const refused = f.run(['lesson', 'approve', id]);
  assert.equal(refused.status, 77);
  assert.match(f.run(['lesson', 'list']).stdout, new RegExp(id));
  const approve = f.inProcess(`require(${JSON.stringify(path.join(ROOT, 'lib/lesson-cli.cjs'))}).setStatus(process.argv[1], 'approved')`, id);
  assert.equal(approve.status, 0, approve.stderr);
  assert.match(f.hook('first-turn', 'opencode', { session_id: 'p2', ...prompt }).stdout, /rollback script/);
  // Seen again: no second file. Rejected: not proposed again.
  assert.equal(JSON.parse(f.run(['lesson', 'add', 'Undo migrations through the rollback script!', '--project', 'shop']).stdout).renewed.length, 1);
  const file = JSON.parse(added1.stdout).proposed[0].file.replace('~', f.home);
  const before = readFileSync(file, 'utf8');
  assert.equal(f.run(['lesson', 'reject', id]).status, 1);
  assert.equal(readFileSync(file, 'utf8'), before);
  const opposite = 'Never undo migrations through the rollback script';
  const other = JSON.parse(f.run(['lesson', 'add', opposite]).stdout).proposed[0];
  assert.equal(other.similar_to, id);
  assert.equal(f.run(['lesson', 'reject', other.id]).status, 0);
  assert.equal(JSON.parse(f.run(['lesson', 'add', opposite]).stdout).rejected[0].reason, 'previously_rejected');
  assert.match(f.hook('first-turn', 'opencode', { session_id: 'p3', ...prompt }).stdout, /rollback script/);
}, { session: { lessons_chars: 4500 } }));

test('a lesson added outside any project is refused with a way forward, not filed under an odd name', () => {
  const f = fixture();
  try {
    const result = f.run(['lesson', 'add', 'Keep notes short'], '', f.home);
    assert.equal(result.status, 64);
    assert.match(result.stderr, /--project <name> or --global/);
    assert.equal(existsSync(f.lessons), false);
    assert.equal(f.run(['lesson', 'add', 'Keep notes short', '--global'], '', f.home).status, 0);
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('a project with no lessons tells the agent how to propose one, and the line can be switched off', () => {
  const f = fixture();
  try {
    assert.match(f.run(['hook', 'session-start', '--runtime=text'], JSON.stringify({ cwd: f.repo })).stdout, /project: shop .*No approved lessons yet\.\n.*zakera lesson add/);
    assert.equal(f.run(['hook', 'session-start', '--runtime=text'], JSON.stringify({ cwd: f.home })).stdout, ''); // not a project
  } finally { rmSync(f.home, { recursive: true, force: true }); }
  const quiet = fixture({ session: { invite: false } });
  try { assert.equal(quiet.run(['hook', 'session-start', '--runtime=text'], JSON.stringify({ cwd: quiet.repo })).stdout, ''); } finally { rmSync(quiet.home, { recursive: true, force: true }); }
});

test('the demo shows a real lesson for every question and never touches the lessons of the user', () => withEngine((f) => {
  f.lesson('mine', 'A lesson of the user.');
  const result = f.run(['demo']);
  assert.equal(result.stdout.match(/ {2}lesson {2}\S/g).length, 3, result.stdout);
  assert.doesNotMatch(result.stdout, /undefined|none|A lesson of the user/);
  assert.match(result.stdout, /Found by meaning/);
  assert.equal(existsSync(f.index), false);
}));

function decide(f, id, change = '') {
  return f.inProcess(`
    const terminal = require(${JSON.stringify(path.join(ROOT, 'lib/terminal.cjs'))});
    terminal.atTerminal = () => true;
    terminal.confirmed = (question) => { console.log(question); ${change} return true; };
    process.exitCode = require(${JSON.stringify(path.join(ROOT, 'lib/lesson-cli.cjs'))}).main(['approve', process.argv[1]]);
  `, id);
}

test('only a reviewed rule in its scope can renew, even when filenames or ids collide', () => {
  const f = fixture({ session: { lessons_chars: 4500 } });
  try {
    const add = (rule, scope = []) => JSON.parse(f.run(['lesson', 'add', rule, ...scope]).stdout);
    const rule = 'Keep backup records for > 30 days';
    const first = add(rule).proposed[0];
    assert.equal(decide(f, first.id).status, 0);
    assert.equal(add(rule.replace('30', '٣٠')).renewed[0].id, first.id);
    for (const variant of ['Keep backup records for > ٩٠ days', 'Never ' + rule, rule.replace('>', '<'), rule.replace('days', 'hours'), rule + ' on v2.1', rule + ' on v2.2']) {
      const other = add(variant).proposed[0];
      assert.notEqual(other.id, first.id);
      assert.equal(other.similar_to, first.id);
      if (variant.includes('٩٠')) {
        const preview = decide(f, other.id, 'return false;');
        assert.match(preview.stdout, /٩٠ days[\s\S]*Compare with .*30 days/);
        assert.equal(preview.status, 1);
      }
    }
    const global = add('Keep server logs for 30 days', ['--global']).proposed[0];
    const file = global.file.replace('~', f.home);
    const before = readFileSync(file, 'utf8');
    assert.ok(add('Keep server logs for 30 days').proposed.length);
    assert.equal(readFileSync(file, 'utf8'), before);
    const shown = f.hook('session-start', 'claude').stdout;
    assert.match(shown, /30 days/);
    assert.doesNotMatch(shown, /٩٠|Never|hours|server logs/);
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('only one approved revision reaches hooks and search, even with an old index', () => withEngine((f) => {
  const add = (days, ...args) => JSON.parse(f.run(['lesson', 'add', `Undo backups after ${days} days`, ...args]).stdout);
  const old = add(30, '--topic', 'ops/backup').proposed[0];
  assert.equal(decide(f, old.id).status, 0);
  assert.equal(f.find('undo').hits[0].id, old.id);
  const edit = days => add(days, '--supersedes', old.id).proposed[0];
  assert.equal(add(90, '--global', '--supersedes', old.id).rejected[0].reason, 'invalid_predecessor');
  assert.equal(f.run(['lesson','reject',edit(60).id]).status, 0);
  const replacement = edit(90), competing = edit(120);
  const session = () => f.hook('session-start','claude').stdout;
  assert.match(session(), /30 days/);
  assert.doesNotMatch(session(), /90 days|60 days/);
  assert.equal(decide(f, replacement.id).status, 0);
  assert.equal(decide(f, competing.id).status, 1);
  assert.match(session(), /90 days/);
  assert.doesNotMatch(session(), /30 days|120 days/);
  assert.deepEqual(f.find('undo').hits.filter(h=>h.status==='approved').map(h=>h.id), [replacement.id]);
  assert.equal(add(30).rejected[0].id, replacement.id);
  const rows = JSON.parse(f.run(['lesson','list','--status','all','--json']).stdout).lessons;
  assert.equal(rows.find(r=>r.id===old.id).status, 'superseded');
  assert.equal(rows.find(r=>r.id===replacement.id).version, 2);
  writeFileSync(path.join(f.data,'config.json'), '{"semantic":{"enabled":false}}');
  assert.ok(!f.find('undo').hits.some(h=>h.id===old.id));
}, {session:{lessons_chars:4500}}));

test('expiry is opt-in at approval, separate from repeat counts and rejection suppression', t => {
  const f = fixture();
  t.after(() => rmSync(f.home, {recursive:true,force:true}));
  const check = f.inProcess(`
    const assert = require('node:assert/strict');
    const cli = require(${JSON.stringify(path.join(ROOT,'lib/lesson-cli.cjs'))});
    const lib = require(${JSON.stringify(path.join(ROOT,'lib/lessons.cjs'))});
    const fs = require('node:fs');
    const item = {project:'shop',rule:'Keep backups for thirty days'};
    const id = cli.proposeOne(item,'2025-01-01').proposed.id;
    cli.setStatus(id,'approved','2025-01-01');
    const permanent = lib.readLessons()[0].meta;
    assert.equal(permanent.expires,undefined);
    assert.equal(lib.effectiveStatus(permanent,'2025-07-01'),'approved');
    const configure = expiry_days => fs.writeFileSync(process.env.ZAKERA_HOME+'/config.json', JSON.stringify({lesson:{expiry_days}}));
    for (const invalid of [0,-1,1.5,'30']) { configure(invalid); assert.throws(()=>cli.status(),/expiry_days/); }
    configure(7);
    const other = {...item,rule:'Keep receipts for a week'};
    const next = cli.proposeOne(other,'2025-02-01').proposed.id;
    cli.setStatus(next,'approved','2025-02-10');
    cli.proposeOne(other,'2025-02-16');
    const timed = lib.readLessons().find(l=>l.meta.id===next).meta;
    assert.equal(timed.expires,'2025-02-17');
    assert.equal(lib.effectiveStatus(timed,'2025-02-18'),'expired');
    const rejected = {...item,rule:'Reject all claims on Monday'};
    cli.setStatus(cli.proposeOne(rejected,'2025-01-01').proposed.id,'rejected','2025-01-01');
    assert.equal(cli.proposeOne(rejected,'2025-06-30').rejected,'previously_rejected');
    assert.ok(cli.proposeOne(rejected,'2025-07-01').proposed);
  `);
  assert.equal(check.status,0,check.stderr);
});

test('stale decisions fail and approval starts a fresh window for an old proposal', () => {
  const f = fixture({ semantic: { enabled: false }, session: { lessons_chars: 4500 } });
  try {
    const front = 'expires: 2000-01-01\n';
    const file = f.lesson('old', 'Verify inventory before dispatch', { status: 'proposed', front });
    const counts = () => JSON.parse(f.run(['lesson', 'status']).stdout).counts;
    assert.equal(counts().expired, 1);
    assert.match(f.run(['lesson', 'list', '--status', 'expired']).stdout, /L-old/);
    assert.equal(f.find('inventory').hits.length, 0);
    const stale = decide(f, 'L-old', `require('node:fs').appendFileSync(${JSON.stringify(file)}, 'changed');`);
    assert.equal(stale.status, 1, stale.stderr);
    assert.match(stale.stderr, /review it again/);
    const approved = decide(f, 'L-old');
    assert.equal(approved.status, 0, approved.stderr);
    assert.match(approved.stdout, /global.*2000-01-01/);
    assert.equal(counts().approved, 1);
    assert.equal(f.find('inventory').hits[0].status, 'approved');
    assert.match(f.hook('session-start', 'claude').stdout, /inventory/);
    f.lesson('old', 'Verify inventory before dispatch', { front });
    assert.equal(f.run(['lesson', 'add', 'Verify inventory before dispatch', '--global']).status, 0);
    assert.equal(counts().proposed, 1);
    assert.doesNotMatch(f.hook('session-start', 'claude').stdout, /inventory/);
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('manual, stdin and file proposals redact before naming or reporting', () => {
  const f = fixture();
  try {
    const secret = JSON.stringify({ password: 'FakeCanary one "FakeTail" two', token: 'FakeToken' });
    const item = { project: 'shop', rule: 'Rotate credentials ' + secret, source: secret, root_cause: secret,
      what_happened: secret, evidence: secret, error_signature: secret };
    const payload = JSON.stringify({ lessons: [item, { ...item, rule: 'Broken password="FakeCanary' }] });
    const input = path.join(f.home, 'input.json');
    writeFileSync(input, payload);
    const results = [f.run(['lesson', 'add', 'Check credentials ' + secret, '--cause', secret]),
      f.run(['lesson', 'propose', '--stdin'], payload), f.run(['lesson', 'propose', '--file', input])];
    for (const result of results) {
      assert.equal(result.status, 0, result.stderr);
      assert.doesNotMatch(result.stdout + result.stderr, /Fake/i);
    }
    assert.match(results[1].stdout, /remove_unsafe_secret/);
    const dir = path.join(f.lessons, 'shop');
    assert.equal(readdirSync(dir).length, 2);
    for (const name of readdirSync(dir)) {
      const saved = readFileSync(path.join(dir, name), 'utf8');
      assert.doesNotMatch(name + saved, /Fake/i);
      assert.match(saved, /\[REDACTED\]/);
    }
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('Arabic redaction protects synthetic contacts and passwords in proposals and search', () => {
  const f = fixture({ semantic: { enabled: false } });
  try {
    const phones = ['٠١٢٣٤٥٦٧٨٩٠', '+۹۸ ۹۱۲ ۳۴۵ ۶۷۸۹', '01٢٣٤٥٦٧٨٩٠'];
    const details = `هاتف ${phones.join('، هاتف ')}؛ كلمة المرور: "Fake Arabic words \\"quoted\\" tail"; password='Fake English tail'`;
    const controls = 'تواريخ ٢٠٢٦-٠١-٣٠ و ۲۰۲۶-۰۲-۲۸، version ١.٢.٣ و port ٨٠٨٠';
    const items = [
      { project: 'shop', rule: 'Protect synthetic contact information', what_happened: details, evidence: controls },
      { project: 'shop', rule: 'Reject malformed Arabic assignment', what_happened: 'كلمة المرور="Fake unfinished' },
      { project: 'shop', rule: 'Reject missing Arabic assignment', what_happened: 'كلمة المرور=' },
    ];
    const result = f.run(['lesson', 'propose', '--stdin'], JSON.stringify({ lessons: items }));
    assert.equal(result.status, 0, result.stderr);
    assert.equal((result.stdout.match(/remove_unsafe_secret/g) || []).length, 2);
    const dir = path.join(f.lessons, 'shop');
    const files = readdirSync(dir);
    assert.equal(files.length, 1);
    const saved = readFileSync(path.join(dir, files[0]), 'utf8');
    const search = f.run(['search', 'Protect synthetic contact information', '--json']);
    assert.equal(search.status, 0, search.stderr);
    assert.equal(JSON.parse(search.stdout).hits.length, 1);
    for (const output of [result.stdout + result.stderr, saved, search.stdout + search.stderr]) {
      for (const phone of phones) assert.ok(!output.includes(phone));
      assert.doesNotMatch(output, /Fake|quoted|tail/i);
    }
    assert.match(saved, /\[REDACTED\]/);
    assert.ok(saved.includes(controls));
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('reviewing lessons needs a terminal, and says so when nothing waits', () => {
  const f = fixture();
  try {
    assert.match(f.run(['lesson', 'review']).stdout, /No lesson waits/);
    f.lesson('idea', 'Keep notes short.', { status: 'proposed' });
    assert.equal(f.run(['lesson', 'review']).status, 77);
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('nothing that looks like a secret or a contact is stored in a lesson', () => {
  const f = fixture();
  try {
    const result = f.run(['lesson', 'add', 'Rotate the deploy key after a leak', '--global', '--what', 'The value api_key=abcd1234efgh5678 was pasted by someone@example.com']);
    const file = JSON.parse(result.stdout).proposed[0].file.replace('~', f.home);
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /abcd1234|example\.com/);
    assert.match(text, /\[REDACTED\]/);
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('the Arabic word search ignores vowel marks and never matches inside a longer word', () => {
  const f = fixture({ semantic: { enabled: false } });
  try {
    f.lesson('undo-ar', 'رجع آخر commit فقط');
    f.lesson('client', 'تعامل مع الطلبات بهدوء');
    assert.deepEqual(f.names(f.find('رجّع الملف')), ['undo-ar']);
    assert.deepEqual(f.names(f.find('عمل جديد')), []);
    assert.deepEqual(f.names(f.find('للطلبات')), ['client']);
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('a weak bare match needs support, without hiding exact errors or changing the raw exam', () => {
  const f = fixture();
  try {
    f.lesson('audit', 'Keep audit logs for ninety days.', { what: '-', extra: '\n## Error signature\nAudit write failed at commit\n' });
    f.lesson('other', 'Rotate certificates before expiry.', { project: 'other' });
    const check = f.inProcess(`
      const assert = require('node:assert/strict');
      const semantic = require(${JSON.stringify(path.join(ROOT,'lib/semantic.cjs'))});
      const { search } = require(${JSON.stringify(path.join(ROOT,'lib/search.cjs'))});
      let score = 0.48;
      semantic.meaningScores = (_, docs) => ({ state: 'ok', scores: new Map(docs.map(d => [d.file, d.project === 'other' ? 0.9 : score])) });
      const find = (q, options) => search(q, { project: 'shop', ...options }).hits.map(h => h.id);
      const question = 'بنحتفظ بالنسخ الاحتياطية قد إيه؟';
      assert.deepEqual(find(question), []);
      assert.deepEqual(find(question, { minScore: 0 }), ['L-audit']);
      assert.deepEqual(find('audit retention'), ['L-audit']);
      assert.deepEqual(find('Audit write failed at commit'), ['L-audit']);
      score = 0.54;
      assert.deepEqual(find('بنحتفظ بسجلات التدقيق قد إيه؟'), ['L-audit']);
      score = 0.48;
      const fs = require('node:fs');
      const file = process.argv[1];
      fs.writeFileSync(file, fs.readFileSync(file,'utf8').replace('## What happened\\n-', '## What happened\\nOld reports were missing.'));
      assert.deepEqual(find('Where did historic reports go?'), ['L-audit']);
    `, path.join(f.lessons, 'global', 'audit.md'));
    assert.equal(check.status, 0, check.stderr);
  } finally { rmSync(f.home, { recursive:true, force:true }); }
});

test('mixed requests retain negatives, identifiers and exact constraints without changing displayed text', () => {
  const words = require('../lib/words.cjs');
  assert.equal(words.fold('إعدادات رجّع ٣٠'), 'اعدادات رجع 30');
  for (const term of ['مش','بلاش','ما']) assert.ok(words.termsFor(term + ' تعملش rollback').includes(term));
  assert.deepEqual(words.termsFor('عايز أعمل rollback للـmigration').slice(-2), ['rollback','migration']);
  assert.ok(words.termsFor('والملف/pkg-name').includes('والملف/pkg-name'));
  const f = fixture({ semantic: { enabled:false } });
  try {
    f.lesson('right','انتظر 30 ثانية في بيئة الإنتاج', { front:'version: 2\npinned: true\n' });
    f.lesson('wrong','انتظر 90 ثانية في بيئة الإنتاج');
    f.lesson('minutes','انتظر 30 دقيقة في بيئة الإنتاج');
    f.lesson('testing','انتظر 30 ثانية في بيئة الاختبار');
    const result = f.find('انتظر ٣٠ ثانية في بيئة الإنتاج', ['--explain']);
    assert.deepEqual(f.names(result), ['right']);
    assert.match(result.hits[0].snippet, /30 ثانية/);
    assert.equal(result.hits[0].explanation.version, 2);
    assert.equal(result.hits[0].explanation.match, 'words');
    f.lesson('rollback','Run rollback before the migration');
    assert.deepEqual(f.names(f.find('عايز أعمل rollback للـmigration')), ['rollback']);
    assert.deepEqual(f.names(f.find('الـmigration نجحت امبارح')), []);
  } finally { rmSync(f.home, { recursive:true, force:true }); }
});

test('a lesson file with a byte-order mark or Windows line ends is read, and the same rule gets one id', () => {
  const lib = require(path.join(ROOT, 'lib/lessons.cjs'));
  const parsed = lib.parseFrontmatter('\uFEFF---\r\ntype: lesson\r\nstatus: approved\r\n---\r\n# Rule\r\n');
  assert.equal(parsed.meta.status, 'approved');
  assert.equal(lib.ruleOf(parsed.body), 'Rule');
  const note = 'say "hi": now \\ then';
  assert.equal(lib.parseFrontmatter(lib.serializeLesson({ note }, 'x')).meta.note, note);
  assert.equal(lib.lessonId('shop', 'رجّع آخر تعديل فقط'), lib.lessonId('shop', 'رجع آخر تعديل فقط.'));
});

test('a git worktree and a folder with spaces resolve to the name their lessons are stored under', () => {
  const f = fixture();
  try {
    const tree = path.join(f.home, 'repo/shop-fix-1');
    mkdirSync(tree, { recursive: true });
    writeFileSync(path.join(tree, '.git'), `gitdir: ${f.repo}/.git/worktrees/shop-fix-1\n`);
    const spaced = path.join(f.home, 'repo/Find Your Room');
    mkdirSync(path.join(spaced, '.git'), { recursive: true });
    f.lesson('room', 'Rooms need a door.', { project: 'find-your-room' });
    f.lesson('cart', 'Carts need wheels.', { project: 'shop' });
    assert.match(f.run(['hook', 'session-start', '--runtime=text'], JSON.stringify({ cwd: tree })).stdout, /project: shop .*\n.*cart/);
    const start = f.run(['hook', 'session-start', '--runtime=text'], JSON.stringify({ cwd: spaced })).stdout;
    assert.match(start, /by name; search for the full text\] room/);
    assert.match(start, /--project find-your-room/);
  } finally { rmSync(f.home, { recursive: true, force: true }); }
});

test('Arabic projects keep separate lessons across checkouts and a path alias can reconnect a moved project', (t) => {
  const f = fixture({ semantic: { enabled: false } });
  t.after(() => rmSync(f.home, { recursive: true, force: true }));
  const repos = ['one', 'two', 'moved'].map((part) => path.join(f.home, part, 'إدارة المخزون'));
  for (const repo of repos) mkdirSync(path.join(repo, '.git'), { recursive: true });
  const add = (repo) => JSON.parse(f.run(['lesson', 'add', 'Always verify the warehouse address'], '', repo).stdout).proposed[0].project;
  const first = add(repos[0]), second = add(repos[1]);
  assert.equal(first, 'إدارة-المخزون');
  assert.match(second, /^إدارة-المخزون-[a-f0-9]{12}$/);
  f.lesson('stock', 'Check available inventory.', { project: first });
  const search = (repo) => JSON.parse(f.run(['search', 'inventory', '--json'], '', repo).stdout).hits;
  assert.equal(search(repos[1]).length, 0);
  assert.equal(search(repos[0]).length, 1);
  const moved = require('node:fs').realpathSync(repos[2]).normalize('NFC');
  writeFileSync(path.join(f.data, 'config.json'), JSON.stringify({ project_aliases: { [moved]: first } }));
  assert.equal(search(repos[2]).length, 1);
  assert.equal(f.find('inventory', ['--project', 'إدارة المخزون']).hits.length, 1);
});

test('malformed semantic settings are reported while word search stays available', (t) => {
  const f = fixture();
  t.after(() => rmSync(f.home, { recursive: true, force: true }));
  f.lesson('lookup', 'Verify the inventory count.');
  for (const semantic of [null, [], 'false', { model: ' ' }, { refresh_max_lessons: 1.5 }, { query_max_chars: 90.5 }]) {
    writeFileSync(path.join(f.data, 'config.json'), JSON.stringify({ semantic }));
    assert.deepEqual(JSON.parse(f.run(['status']).stdout).reason_codes, ['invalid_config']);
    assert.equal(f.find('inventory').hits.length, 1);
  }
});

test('status tells a switched-off search from a broken setting, and rebuild keeps the index when the engine is away', async () => {
  await withEngine((f) => {
    const off = f.run(['status']);
    assert.equal(off.status, 0);
    assert.deepEqual([JSON.parse(off.stdout).status, JSON.parse(off.stdout).reason_codes], ['off', []]);
  }, { semantic: { enabled: false } });
  await withEngine((f) => {
    const broken = f.run(['status']);
    assert.equal(broken.status, 1);
    assert.deepEqual(JSON.parse(broken.stdout).reason_codes, ['invalid_config']);
  }, { semantic: { timeout_ms: 'soon' } });
  await withEngine((f, server) => {
    assert.equal(JSON.parse(f.run(['status']).stdout).status, 'healthy'); // no lessons yet: the engine is asked directly
    f.lesson('undo', 'Revert only the last commit.');
    f.find('undo it');
    server.stop();
    rmSync(server.socket, { force: true });
    assert.equal(f.run(['rebuild']).status, 1);
    assert.equal(existsSync(f.index), true);
    assert.deepEqual(JSON.parse(f.run(['status']).stdout).reason_codes, ['engine_down']);
  });
});

test('an exam with a missing required group or target cannot pass', () => {
  const f = fixture();
  try {
    const file = path.join(f.home,'sample.json');
    for (const items of [[], [{ set:'questions', lesson:'missing', q:'undo' }]]) {
      writeFileSync(file, JSON.stringify({ pass:{questions:0.9}, items }));
      const run = f.run(['exam',file]);
      assert.equal(run.status,2);
      assert.equal(JSON.parse(run.stdout).status,'invalid_sample');
    }
  } finally { rmSync(f.home, {recursive:true,force:true}); }
});

test('the exam refuses a cut-off that blocks the automatic answers', () => withEngine((f) => {
  const dir = path.join(f.home, 'exam');
  mkdirSync(path.join(dir, 'lessons/global'), { recursive: true });
  writeFileSync(path.join(dir, 'lessons/global/undo.md'), '---\ntype: lesson\nid: L-undo\nproject: global\nkind: mistake\nstatus: approved\n---\n# Revert only the last commit.\n');
  const items = [];
  for (let n = 0; n < 10; n += 1) items.push({ set: 'questions', lesson: 'L-undo', project: '', q: `undo the secret ${n}` }, { set: 'egyptian', lesson: 'L-undo', project: '', q: `رجّع أسرار ${n}` }, { set: 'no-lesson', q: `make page ${n} faster` });
  writeFileSync(path.join(dir, 'exam.json'), JSON.stringify({ lessons_dir: 'lessons', pass: { questions: 0.9, 'no-lesson-max': 0.14, 'questions-automatic': 0.8, 'egyptian-automatic': 0.7 }, items }));
  f.lesson('mine', 'A lesson of the user, which the bundled exam must not see.');
  const run = f.run(['exam', path.join(dir, 'exam.json')]);
  const result = JSON.parse(run.stdout);
  assert.equal(result.counts.questions.right, 10);
  assert.equal(result.counts.questions.right_automatic, 0);
  assert.equal(run.status, 1);
  assert.deepEqual(result.failed.sort(), ['egyptian-automatic', 'questions-automatic']);
  assert.equal(existsSync(f.index), false); // the exam used its own index, not the user's
}, { semantic: { min_score_auto: 0.9 } }));

test('flags may come before the query, and a broken settings file is named instead of guessed around', () => withEngine((f) => {
  f.lesson('undo', 'Revert only the last commit.');
  const result = f.run(['search', '--json', 'undo it']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.names(JSON.parse(result.stdout)), ['undo']);
  writeFileSync(path.join(f.data, 'config.json'), '{ not json');
  const broken = f.run(['search', 'undo it']);
  assert.equal(broken.status, 2);
  assert.match(broken.stderr, /config\.json is not valid JSON/);
  const hook = f.hook('session-start', 'claude');
  assert.equal(hook.status, 0); // a hook never fails the agent's turn
  assert.equal(hook.stdout, '');
}));
