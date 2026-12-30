'use strict';
// Development measurement only. Never reads a user's lesson store or records environment values.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const digest = file => hash(fs.readFileSync(file));
const git = (...args) => execFileSync('git', args, { cwd:root, encoding:'utf8', timeout:10000 }).trim();
const normalize = text => text.replace(/\s+/g, ' ').trim();
const protocol = {
  version:2, limit:3, timeoutMs:20000, hookTimeoutMs:25000,
  modes:['search-0.40','default-search','zero-search','zero-score-simulation-0.46','hook-stdout'],
  hook:{event:'user-prompt-submit', runtime:'claude', session:'fresh-per-query', host:'not-measured'},
  zero:'Score cutoff disabled; explicit constraint/scope/approval filters still apply. Not raw model ranks.',
};

function filesUnder(dir) {
  return fs.readdirSync(path.join(root,dir), {withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name)).flatMap(entry => {
    const name = dir+'/'+entry.name;
    assert(!entry.isSymbolicLink(), 'Measurement inputs must not be symlinks');
    return entry.isDirectory() ? filesUnder(name) : [name];
  });
}

function contentManifest(names) {
  return Object.fromEntries([...new Set(names)].sort().map(name => [name,digest(path.join(root,name))]));
}

function snapshot() {
  const product = contentManifest(['package.json','install.sh','uninstall.sh',
    ...['lib','bin','engine','integrations'].flatMap(filesUnder)]);
  const evaluator = contentManifest(['exam/benchmark.cjs','exam/check-results.cjs','exam/measurement.cjs',
    'exam/scale.cjs','exam/session-overflow.cjs','exam/benchmarks/v1/recount.cjs']);
  const dataset = contentManifest(['exam/exam.json','exam/holdout.json','exam/contrast-v2.json','exam/benchmarks/v1/manifest.json',
    'sprints/results/00-cases.json',...filesUnder('exam/lessons')]);
  const names = [...Object.keys(product),...Object.keys(evaluator),...Object.keys(dataset)];
  const tracked = new Set(git('ls-files','-z').split('\0'));
  const changed = new Set(git('diff','HEAD','--name-only','-z').split('\0'));
  return {
    revision:git('rev-parse','HEAD'), dirty:Boolean(git('status','--porcelain','--untracked-files=all')),
    // Only fixed, repo-relative input names leave this process; no patches or arbitrary user paths.
    modifiedInputs:names.filter(name=>changed.has(name)).sort(),
    untrackedInputs:names.filter(name=>!tracked.has(name)).sort(),
    product, evaluator, dataset,
  };
}

function executable(name) {
  if (name.includes(path.sep)) return fs.realpathSync(name);
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    const candidate = path.join(dir,name);
    try { fs.accessSync(candidate,fs.constants.X_OK); return fs.realpathSync(candidate); } catch {}
  }
  throw Error('Local engine executable not found; no downloads are performed');
}

function provenance(command) {
  const info = {
    schema:2, snapshot:snapshot(), protocol, command,
    settings:JSON.parse(JSON.stringify(require('../lib/config.cjs').DEFAULTS)),
    node:{version:process.version, sha256:digest(process.execPath)},
    machine:{cpu:os.cpus()[0].model, logicalCpus:os.cpus().length, memoryBytes:os.totalmem(),
      platform:[os.platform(),os.release(),os.arch()]},
    model:null, engine:null,
  };
  if (command === 'model') {
    assert(process.env.ZAKERA_BENCH_MODEL, 'Set ZAKERA_BENCH_MODEL to the existing local model');
    info.model = {name:info.settings.semantic.model, sha256:digest(process.env.ZAKERA_BENCH_MODEL)};
    const bin = executable(process.env.ZAKERA_ENGINE_BIN || 'llama-server');
    const version = spawnSync(bin,['--version'], {encoding:'utf8',timeout:10000,
      env:{PATH:process.env.PATH},maxBuffer:65536});
    assert.equal(version.status,0,'Cannot identify engine version');
    const versionText = (version.stdout || '')+'\n'+(version.stderr || '');
    info.engine = {sha256:digest(bin), versionOutputSHA256:hash(versionText),
      version:(versionText.match(/(?:version:|build:)\s*([\w.+-]+)/i) || [])[1] || 'see-version-output-sha256',
      args:['-m','<model>','--embedding','--host','<socket>','-np','1','--no-webui','-c','2048',
        '-b','2048','-ub','2048','-ngl','99','--log-disable']};
  }
  return info;
}

function compare(candidate, baseline) {
  assert.equal(candidate?.schema,2,'Legacy archive: incomplete provenance; not reproducible/comparable to schema 2');
  assert.equal(baseline?.schema,2,'Legacy archive: incomplete provenance; not reproducible/comparable to schema 2');
  for (const key of ['protocol','command','settings','node','machine','model','engine']) {
    assert.deepEqual(candidate[key],baseline[key],'Incomparable '+key);
  }
  for (const key of ['evaluator','dataset']) {
    assert.deepEqual(candidate.snapshot[key],baseline.snapshot[key],'Incomparable '+key+' content');
  }
}

// /tmp is intentionally treated as scratch by the product, even with a .git marker.
function fixtureProject(home, project) {
  const cwd = path.join(home,project);
  if (fs.mkdirSync(path.join(cwd,'.git'),{recursive:true})) {
    const resolved = execFileSync(process.execPath, ['-e',
      'process.stdout.write(require("./lib/lessons.cjs").resolveProject(process.argv[1]).project)', cwd],
      {cwd:root,encoding:'utf8',env:{HOME:home,ZAKERA_HOME:home}});
    assert.equal(resolved,project,'Unexpected fixture scope. Set TMPDIR outside /tmp, e.g. a private directory under your home.');
  }
  return cwd;
}

// The subprocess is the real CLI hook, not a score-filter imitation. Capturing stdout is NOT host receipt.
function hook(home, query, rules, mode, index, project = 'shop') {
  const cwd = fixtureProject(home,project);
  const log = path.join(home,'state/search.jsonl');
  const prior = fs.existsSync(log) ? fs.readFileSync(log,'utf8').trim().split('\n').length : 0;
  const begin = performance.now();
  const proc = spawnSync(process.execPath,[path.join(root,'bin/zakera.cjs'),'hook',protocol.hook.event,'--runtime=claude'], {
    cwd, input:JSON.stringify({cwd,prompt:query,session_id:'synthetic-probe-'+index}), encoding:'utf8',
    timeout:protocol.hookTimeoutMs, maxBuffer:1024*1024,
    env:{PATH:process.env.PATH,HOME:home,ZAKERA_HOME:home,ZAKERA_LESSONS:path.join(home,'lessons'),
      ZAKERA_ENGINE_SOCKET:process.env.ZAKERA_ENGINE_SOCKET},
  });
  const ms = +(performance.now()-begin).toFixed(3);
  // Only the known synthetic store path is replaced; lesson content and the transport envelope are retained.
  const stdout = (proc.stdout || '').split(home).join('<fixture-home>');
  let text = '', valid = true;
  try {
    if (stdout) {
      const output = JSON.parse(stdout);
      assert.equal(output.hookSpecificOutput?.hookEventName,'UserPromptSubmit');
      assert.equal(typeof output.hookSpecificOutput.additionalContext,'string');
      text = output.hookSpecificOutput.additionalContext;
    }
  } catch { valid = false; }
  const lines = fs.existsSync(log) ? fs.readFileSync(log,'utf8').trim().split('\n') : [];
  const meaning = lines.length > prior ? JSON.parse(lines.at(-1)).meaning : null;
  const full = normalize(text);
  const emittedIds = [...rules].map(([id,rule])=>[id,full.indexOf(normalize(rule))])
    .filter(([,position])=>position >= 0).sort((a,b)=>a[1]-b[1]).map(([id])=>id);
  const status = proc.error?.code === 'ETIMEDOUT' ? 'timeout'
    : proc.status !== 0 || proc.stderr || !valid ? 'hook_failure'
    : meaning !== (mode === 'words' ? 'off' : 'ok') ? 'engine_failure' : 'ok';
  return {status,exitCode:proc.status,ms,meaning,stdout,text,chars:text.length,emittedIds,
    stderrSHA256:hash(proc.stderr || ''),hostReceipt:{status:'not-measured',ids:null}};
}

function assertStable(info) {
  assert.deepEqual(snapshot(),info.snapshot,'Inputs or working-tree state changed during measurement; discard this run');
  if (info.model) assert.equal(digest(process.env.ZAKERA_BENCH_MODEL),info.model.sha256,'Model changed during measurement');
  if (info.engine) assert.equal(digest(executable(process.env.ZAKERA_ENGINE_BIN || 'llama-server')),info.engine.sha256,'Engine changed during measurement');
}

module.exports = {protocol,provenance,compare,hook,assertStable,fixtureProject};
