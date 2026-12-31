const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-install-')));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const bin = path.join(home, '.local/bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  const data = path.join(home, "ذاكرة & Zakera's files");
  const env = { HOME: home, ZAKERA_HOME: data, PATH: bin + ':/usr/bin:/bin' };
  const run = (script, ...args) => spawnSync('/bin/sh', [path.join(__dirname, '..', script), ...args],
    { env, encoding: 'utf8', input: '', timeout: 15000 });
  const cli = (args, input = '', extra = {}) => spawnSync(path.join(bin, 'zakera'), args,
    { env: { HOME: home, PATH: env.PATH, ...extra }, encoding: 'utf8', input, timeout: 15000 });
  return { home, bin, data, env, run, cli, install: () => run('install.sh', '--yes', '--no-connect', '--no-engine') };
}

test('build identity survives installation and never comes from the caller repository', t => {
  const f = fixture(t);
  const repo = path.join(__dirname, '..');
  const run = (root, env = f.env) => spawnSync(process.execPath, [path.join(root, 'bin/zakera.cjs'), 'version', '--build'],
    { cwd: f.home, env, encoding: 'utf8' });
  const source = run(repo);
  assert.equal(source.status, 0, source.stderr);
  const expected = JSON.parse(source.stdout);
  assert.equal(expected.version, require('../package.json').version);
  assert.match(expected.commit, /^(?:[0-9a-f]{40,64}|unknown)$/);
  if (fs.existsSync(path.join(repo, '.git'))) {
    assert.deepEqual(JSON.parse(run(repo, { ...f.env, PATH: f.bin }).stdout),
      { version: expected.version, commit: 'unknown', dirty: 'unknown' });
  }
  assert.equal(f.install().status, 0);
  assert.deepEqual(JSON.parse(f.cli(['version', '--build']).stdout), expected);
  assert.equal(f.cli(['version']).stdout, expected.version + '\n');

  const copy = path.join(f.home, 'copy');
  fs.mkdirSync(path.join(copy, 'bin'), { recursive: true });
  fs.mkdirSync(path.join(copy, 'lib'));
  for (const name of ['bin/zakera.cjs', 'lib/build.cjs', 'package.json']) {
    fs.copyFileSync(path.join(repo, name), path.join(copy, name));
  }
  fs.writeFileSync(path.join(copy, 'lib/build-commit.txt'), '$Format:%H$\n');
  const caller = spawnSync('git', ['init', '-q', f.home], { env: f.env, encoding: 'utf8' });
  assert.equal(caller.status, 0, caller.stderr);
  const unknown = { version: expected.version, commit: 'unknown', dirty: 'unknown' };
  assert.deepEqual(JSON.parse(run(copy, { ...f.env, GIT_DIR: path.join(repo, '.git') }).stdout), unknown);
  const sha = 'a'.repeat(40);
  fs.writeFileSync(path.join(copy, 'lib/build-commit.txt'), sha + '\n');
  assert.deepEqual(JSON.parse(run(copy, { ...f.env, PATH: f.bin }).stdout), { ...unknown, commit: sha });
  fs.writeFileSync(path.join(copy, 'lib/build-info.json'), JSON.stringify({ version: 'wrong', commit: 'b'.repeat(40), dirty: 'clean' }));
  assert.deepEqual(JSON.parse(run(copy).stdout), { ...unknown, commit: sha });
  fs.writeFileSync(path.join(copy, 'lib/build-info.json'), '{');
  fs.unlinkSync(path.join(copy, 'lib/build-commit.txt'));
  assert.deepEqual(JSON.parse(run(copy).stdout), unknown);
});

test('optional skills survive upgrades safely and uninstall preserves edits and personal files', t => {
  const f = fixture(t);
  const ok = result => assert.equal(result.status,0,result.stdout + result.stderr);
  const personal = path.join(f.home,'.claude/skills/zakera-memory/SKILL.md');
  const edited = path.join(f.home,'.claude/skills/zakera-remember/SKILL.md');
  const owned = path.join(f.home,'.agents/skills/zakera-recall/SKILL.md');
  const settings = path.join(f.home,'.claude/settings.json');
  fs.mkdirSync(path.dirname(personal),{recursive:true});
  fs.mkdirSync(path.join(f.home,'.codex'));
  fs.writeFileSync(personal,'Personal instructions');
  fs.writeFileSync(settings,'{}');
  ok(f.install());
  ok(f.cli(['connect','claude','--yes']));
  const registry = path.join(f.data,'state/connections.json');
  const hooks = fs.readFileSync(registry,'utf8');
  const preview = f.cli(['connect','--skills','--dry-run']);
  ok(preview);
  assert.match(preview.stdout,/keep personal/);
  assert.equal(fs.existsSync(owned),false);
  ok(f.run('install.sh','--yes','--no-engine','--no-connect','--skills'));
  assert.match(fs.readFileSync(owned,'utf8'),/name: zakera-recall/);
  const skillRegistry = path.join(f.data,'state/skills.json');
  const original = fs.readFileSync(skillRegistry,'utf8');
  assert.equal(JSON.parse(original).length,12);
  assert.match(fs.readFileSync(path.join(f.home,'.agents/skills/zakera-memory-ui/SKILL.md'),'utf8'),/ui --open/);
  ok(f.cli(['connect','--skills','--yes']));
  assert.equal(fs.readFileSync(skillRegistry,'utf8'),original);
  fs.appendFileSync(edited,'\nMy changes');
  const rows = JSON.parse(original);
  const old = rows.find(row=>row.file===owned);
  const previous = fs.readFileSync(owned,'utf8') + '\nOld release';
  fs.writeFileSync(owned,previous);
  old.sha256 = require('node:crypto').createHash('sha256').update(previous).digest('hex');
  fs.writeFileSync(skillRegistry,JSON.stringify(rows));
  assert.match(f.install().stdout,/keep edited/);
  assert.doesNotMatch(fs.readFileSync(owned,'utf8'),/Old release/);
  assert.equal(fs.readFileSync(registry,'utf8'),hooks);
  ok(f.cli(['disconnect','--skills','codex','--yes']));
  assert.equal(fs.existsSync(owned),false);
  ok(f.cli(['connect','--skills','codex','--yes']));
  const retained = f.run('uninstall.sh','--yes');
  assert.equal(retained.status,1,retained.stdout + retained.stderr);
  assert.match(retained.stdout,/keep edited/);
  assert.match(retained.stderr,/manually.*retry/);
  assert.ok(fs.existsSync(path.join(f.data,'bin/zakera')));
  assert.ok(fs.existsSync(owned));
  assert.equal(fs.readFileSync(registry,'utf8'),hooks);
  // The user moves the edited integration aside before explicitly retrying removal.
  fs.renameSync(path.dirname(edited),path.join(f.home,'retained-skill'));
  ok(f.run('uninstall.sh','--yes'));
  assert.equal(fs.existsSync(owned),false);
  assert.match(fs.readFileSync(path.join(f.home,'retained-skill/SKILL.md'),'utf8'),/My changes/);
  assert.equal(fs.readFileSync(personal,'utf8'),'Personal instructions');
});

test('shared or linked installation folders stay untouched', (t) => {
  const f = fixture(t);
  fs.mkdirSync(path.join(f.data, 'app'), { recursive: true });
  const keep = path.join(f.data, 'app/keep');
  fs.writeFileSync(keep, 'untouched');
  assert.match(f.install().stderr, /empty folder/);
  assert.match(f.run('uninstall.sh').stderr, /marker/);
  f.env.ZAKERA_HOME = path.join(f.home, 'link');
  fs.symlinkSync(f.data, f.env.ZAKERA_HOME);
  assert.notEqual(f.install().status, 0);
  assert.notEqual(f.run('uninstall.sh').status, 0);
  assert.equal(fs.readFileSync(keep, 'utf8'), 'untouched');
});

test('install, upgrade and uninstall preserve lessons, backups and unrelated files', (t) => {
  const f = fixture(t);
  const ok = (result) => assert.equal(result.status, 0, result.stderr || result.error?.message);
  ok(f.install());
  const { ZAKERA_HOME, ...launcherEnv } = f.env;
  const doctor = spawnSync(path.join(f.bin, 'zakera'), ['doctor'], { env: launcherEnv, encoding: 'utf8' });
  ok(doctor);
  assert.match(doctor.stdout, /Zakera's files\/config\.json/);
  const appMarker = path.join(f.data, 'app/.zakera-app');
  fs.unlinkSync(appMarker);
  assert.match(f.install().stderr, /unmarked app/);
  assert.match(f.run('uninstall.sh').stderr, /unmarked app/);
  fs.writeFileSync(appMarker, '');
  const files = ['lessons/global/keep.md', 'bin/other', 'state/other', 'engine/other', 'app.new/keep', 'state/first-turn/keep', 'state/first-turn/zakera-v1-' + 'a'.repeat(64) + '.json'];
  for (const file of files) {
    fs.mkdirSync(path.dirname(path.join(f.data, file)), { recursive: true });
    fs.writeFileSync(path.join(f.data, file), 'keep');
  }
  ok(f.install());
  fs.unlinkSync(path.join(f.data, '.zakera-install'));
  fs.writeFileSync(path.join(f.data, 'bin/zakera'), '#!/bin/sh\nexec "$node" "' + f.data + '/app/bin/zakera.cjs" "$@"\n');
  ok(f.install());
  assert.equal(fs.readdirSync(path.join(f.data, 'backups')).length, 1);
  ok(f.cli(['hook','session-start','--runtime=claude'], JSON.stringify({ session_id:'install-test', cwd:f.home })));
  assert.equal(fs.readdirSync(path.join(f.data,'state/first-turn')).length, 3);
  ok(f.run('uninstall.sh', '--yes'));
  assert.equal(fs.readdirSync(path.join(f.data,'state/first-turn')).length, 2);
  assert.equal(fs.existsSync(path.join(f.data, 'app')), false);
  for (const file of files) assert.equal(fs.readFileSync(path.join(f.data, file), 'utf8'), 'keep');
});

test('manual engine respects its socket override and never removes regular files', (t) => {
  const f = fixture(t);
  const engine = path.join(f.home, 'engine');
  fs.mkdirSync(path.join(engine, 'models'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../engine/start.sh'), path.join(engine, 'start.sh'));
  fs.writeFileSync(path.join(engine, 'models/fake.gguf'), '');
  const socket = path.join(f.home, 'custom.sock');
  Object.assign(f.env, { ZAKERA_ENGINE_BIN: '/bin/echo', ZAKERA_MODEL: 'fake', ZAKERA_ENGINE_SOCKET: socket });
  const start = () => spawnSync('/bin/sh', [path.join(engine, 'start.sh')], { env: f.env, encoding: 'utf8' });
  assert.ok(start().stdout.includes('--host ' + socket + ' '));
  fs.writeFileSync(socket, 'keep');
  assert.notEqual(start().status, 0);
  assert.equal(fs.readFileSync(socket, 'utf8'), 'keep');
});

test('failed managed stop keeps the service, launcher and hooks for retry', (t) => {
  const f = fixture(t);
  assert.equal(f.install().status, 0);
  assert.equal(f.cli(['connect', 'claude', '--yes']).status, 0);
  const settings = path.join(f.home, '.claude/settings.json');
  const before = fs.readFileSync(settings, 'utf8');
  const plist = path.join(f.home, 'Library/LaunchAgents/com.zakera.engine.plist');
  const fake = path.join(f.bin, 'launchctl');
  fs.writeFileSync(fake, '#!/bin/sh\necho "Could not find service" >&2\nexit 1\n', { mode: 0o700 });
  const write = spawnSync(process.execPath,[path.join(__dirname,'../lib/install-paths.cjs'),'service-write'], {env:f.env,encoding:'utf8'});
  assert.equal(write.status,0,write.stderr);
  const xml = fs.readFileSync(plist,'utf8');
  assert.match(xml,/ذاكرة &amp; Zakera&apos;s files/);
  const read = spawnSync(process.execPath,['-e','console.log(require(process.argv[1]).plistProgram(process.argv[2]))',path.join(__dirname,'../lib/install-paths.cjs'),plist], {env:f.env,encoding:'utf8'});
  assert.equal(read.status,0,read.stderr);
  assert.equal(read.stdout.trim(),path.join(f.data,'engine/start.sh'));
  if (process.platform === 'darwin') {
    const lint = spawnSync('/usr/bin/plutil',['-lint','--',plist],{encoding:'utf8'});
    assert.equal(lint.status,0,lint.stderr);
  }
  fs.writeFileSync(fake, '#!/bin/sh\n[ "$1" = print ] || exit 1\necho "path = $HOME/Library/LaunchAgents/com.zakera.engine.plist"\n', { mode: 0o700 });
  const result = f.cli(['uninstall', '--yes']);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /stop the managed engine/);
  assert.equal(fs.readFileSync(settings, 'utf8'), before);
  assert.ok(fs.existsSync(plist));
  fs.writeFileSync(fake, '#!/bin/sh\necho "path = $HOME/Library/LaunchAgents/com.zakera.engine.plist"\n');
  assert.equal(f.cli(['uninstall', '--yes']).status, 0);
  assert.ok(!fs.existsSync(plist));
});

test('offline removal preflights old and new settings and leaves a retryable launcher', (t) => {
  const f = fixture(t);
  const ok = (r) => assert.equal(r.status, 0, r.stdout + r.stderr);
  ok(f.run('install.sh', '--help'));
  ok(f.run('uninstall.sh', '--help'));
  ok(f.run('install.sh', '--dry-run', '--no-engine'));
  assert.notEqual(f.run('install.sh', '--yes', '--no-engine', '--model', 'bad').status, 0);
  assert.ok(!fs.existsSync(f.data));
  ok(f.install());
  const env = { CODEX_HOME: path.join(f.home, 'old codex'), CLAUDE_CONFIG_DIR: path.join(f.home, 'old claude') };
  const settings = path.join(env.CLAUDE_CONFIG_DIR, 'settings.json');
  fs.mkdirSync(env.CLAUDE_CONFIG_DIR);
  fs.writeFileSync(settings, '{"model":"private-value"}');
  const args = ['connect', 'claude', 'codex', 'amp', 'kilo', 'opencode', '--yes'];
  ok(f.cli(args, '', env));
  assert.match(f.cli(args, '', env).stdout, /already connected/);
  assert.doesNotMatch(fs.readFileSync(path.join(f.data, 'state/connections.json'), 'utf8'), /private-value/);
  const hooks = path.join(env.CODEX_HOME, 'hooks.json');
  const before = fs.readFileSync(hooks, 'utf8');
  const local = path.join(f.data, 'app/uninstall.sh');
  const script = fs.readFileSync(local, 'utf8');
  ok(spawnSync('/bin/sh', [local, '--dry-run'], { env: { HOME: f.home, PATH: f.env.PATH }, encoding: 'utf8' }));
  const piped = spawnSync('/bin/sh', ['-s'], { input: script + 'yes\n', env: f.env, encoding: 'utf8', timeout: 3000, detached: true });
  assert.equal(piped.status, 1, piped.stderr);
  ok(f.cli(['uninstall', '--help']));
  assert.notEqual(f.cli(['uninstall', '--yes', '--bad']).status, 0);
  ok(f.cli(['uninstall', '--dry-run', '--purge']));
  assert.equal(fs.readFileSync(hooks, 'utf8'), before);
  for (const name of ['amp/plugins', 'kilo/plugin', 'opencode/plugins']) {
    const source = fs.readFileSync(path.join(f.home, '.config', name, 'zakera.ts'), 'utf8');
    assert.ok(source.includes('process.env.ZAKERA_BIN || ' + JSON.stringify(path.join(f.data, 'bin/zakera'))));
  }
  assert.match(f.cli(['doctor']).stdout, /Amp: registered, launcher responds, real session untested/);
  assert.notEqual(f.cli(['doctor'], '', { ZAKERA_BIN: path.join(f.home, 'missing') }).status, 0);
  const saved = fs.readFileSync(settings, 'utf8');
  fs.writeFileSync(settings, '{');
  assert.notEqual(f.cli(['uninstall', '--yes']).status, 0);
  fs.writeFileSync(settings, saved);
  fs.chmodSync(settings, 0o400);
  assert.notEqual(f.cli(['uninstall', '--yes']).status, 0);
  fs.chmodSync(settings, 0o600);
  assert.equal(fs.readFileSync(hooks, 'utf8'), before);
  const log = path.join(f.data, 'state/search.jsonl');
  fs.writeFileSync(log, 'keep');
  ok(f.cli(['uninstall', '--yes']));
  assert.equal(fs.readFileSync(log, 'utf8'), 'keep');
  assert.deepEqual(JSON.parse(fs.readFileSync(settings)), { model: 'private-value' });
  assert.deepEqual(JSON.parse(fs.readFileSync(hooks)), {});
  assert.ok(!fs.existsSync(local));
});

test('purge needs separate consent and never follows an external lesson path', (t) => {
  for (const answer of ['no', 'yes']) {
    const f = fixture(t);
    assert.equal(f.install().status, 0);
    const root = path.join(f.home, 'external lessons');
    fs.mkdirSync(root);
    fs.writeFileSync(path.join(root, 'keep.md'), 'keep');
    const file = path.join(f.data, 'config.json');
    fs.writeFileSync(file, JSON.stringify({ lessons_dir: root }));
    const preview = f.cli(['uninstall', '--purge', '--dry-run'], '', { ZAKERA_LESSONS: path.join(f.home, 'override') });
    assert.ok(preview.stdout.includes(root) && preview.stdout.includes('override'));
    const result = f.cli(['uninstall', '--purge'], 'yes\n' + answer + '\n');
    assert.equal(result.status === 0, answer === 'yes', result.stderr);
    assert.equal(fs.existsSync(file), answer === 'no');
    assert.equal(fs.readFileSync(path.join(root, 'keep.md'), 'utf8'), 'keep');
  }
});

test('upgrade and removal refuse lessons inside the managed program even through an alias', (t) => {
  const f = fixture(t);
  assert.equal(f.install().status, 0);
  const alias = path.join(f.home, 'alias');
  fs.symlinkSync(path.join(f.data, 'app'), alias);
  fs.writeFileSync(path.join(f.data, 'config.json'), JSON.stringify({ lessons_dir: path.join(alias, 'notes') }));
  f.env.ZAKERA_LESSONS = path.join(f.home, 'override');
  assert.match(f.install().stderr, /overlap/);
  assert.match(f.run('uninstall.sh', '--yes').stderr, /overlap/);
  assert.ok(fs.existsSync(path.join(f.data, 'bin/zakera')));
});

test('skill ownership missing, corrupt or redirected blocks removal without changing any skill', t => {
  const f = fixture(t);
  assert.equal(f.install().status,0);
  assert.equal(f.cli(['connect','--skills','claude','--yes']).status,0);
  const file = path.join(f.data,'state/skills.json');
  const original = fs.readFileSync(file,'utf8');
  const entries = JSON.parse(original);
  const snapshots = entries.map(row=>[row.file,fs.readFileSync(row.file)]);
  for (const value of [null,'{',JSON.stringify([{...entries[0],file:path.join(f.home,'personal/SKILL.md')}]),'[]']) {
    if (value === null) fs.unlinkSync(file);
    else fs.writeFileSync(file,value);
    const result = f.cli(['uninstall','--yes']);
    assert.notEqual(result.status,0,result.stdout + result.stderr);
    assert.match(result.stderr,/ownership|trusted backup|skill path/);
    assert.ok(fs.existsSync(path.join(f.data,'bin/zakera')));
    for (const [name,bytes] of snapshots) assert.deepEqual(fs.readFileSync(name),bytes);
  }
  fs.writeFileSync(file,original);
  assert.equal(f.cli(['uninstall','--yes']).status,0);
});

test('unrelated personal skills do not require an ownership registry', t => {
  const f = fixture(t);
  const personal = path.join(f.home,'.claude/skills/zakera-memory/SKILL.md');
  fs.mkdirSync(path.dirname(personal),{recursive:true});
  fs.writeFileSync(personal,'My unrelated personal instructions');
  assert.equal(f.install().status,0);
  assert.ok(!fs.existsSync(path.join(f.data,'state/skills.json')));
  const result = f.cli(['uninstall','--yes']);
  assert.equal(result.status,0,result.stdout + result.stderr);
  assert.match(result.stdout,/keep personal/);
  assert.equal(fs.readFileSync(personal,'utf8'),'My unrelated personal instructions');
});

test('service replacement rejects invalid, linked and foreign identities and accepts a valid legacy plist', t => {
  const f = fixture(t);
  const plist = path.join(f.home,'Library/LaunchAgents/com.zakera.engine.plist');
  const fake = path.join(f.bin,'launchctl');
  const log = path.join(f.home,'launchctl.log');
  fs.writeFileSync(fake,'#!/bin/sh\necho "$1" >> "$HOME/launchctl.log"\necho "Could not find service" >&2\nexit 1\n',{mode:0o700});
  const run = () => spawnSync(process.execPath,[path.join(__dirname,'../lib/install-paths.cjs'),'service-write'],{env:f.env,encoding:'utf8'});
  assert.equal(run().status,0);
  const original = fs.readFileSync(plist,'utf8');
  for (const xml of ['<string>not a plist</string>',original.replaceAll('engine/start.sh','another/start.sh')]) {
    fs.writeFileSync(plist,xml);
    assert.notEqual(run().status,0);
    assert.equal(fs.readFileSync(plist,'utf8'),xml);
  }
  fs.writeFileSync(plist,original);
  const target = path.join(f.home,'personal.plist');
  fs.renameSync(plist,target);
  fs.symlinkSync(target,plist);
  assert.notEqual(run().status,0);
  assert.equal(fs.readFileSync(target,'utf8'),original);
  fs.unlinkSync(plist);
  fs.writeFileSync(plist,original.replace('<dict>','\n<dict>\n  ').replace('</array>','</array>\n'));
  assert.equal(run().status,0);
  fs.writeFileSync(fake,'#!/bin/sh\necho "$1" >> "$HOME/launchctl.log"\necho "path = /another/service.plist"\n');
  assert.notEqual(run().status,0);
  assert.equal(fs.readFileSync(plist,'utf8'),original);
  assert.ok(fs.readFileSync(log,'utf8').trim().split('\n').every(action=>action === 'print'));
});

test('workflow release payload runs outside the checkout and preserves user data across reinstall', t => {
  const f = fixture(t);
  const repo = path.join(__dirname,'..');
  const workflow = fs.readFileSync(path.join(repo,'.github/workflows/checks.yml'),'utf8');
  assert.match(workflow,/if: runner.os == 'Linux'\n\s+run: node exam\/check-results.cjs/);
  const manifest = /git archive --format=tar HEAD (.+) \| tar -xf/.exec(workflow)[1];
  const files = manifest.match(/'[^']+'|\S+/g).flatMap(word=>word === "'docs/images/*.svg'"
    ? fs.readdirSync(path.join(repo,'docs/images')).filter(name=>name.endsWith('.svg')).map(name=>'docs/images/'+name)
    : [word]);
  const archive = path.join(f.home,'release.tar');
  const release = path.join(f.home,'release');
  fs.mkdirSync(release);
  const ok = result => assert.equal(result.status,0,result.stdout + result.stderr);
  ok(spawnSync('tar',['-cf',archive,...files],{cwd:repo,env:f.env,encoding:'utf8'}));
  ok(spawnSync('tar',['-xf',archive,'-C',release],{env:f.env,encoding:'utf8'}));
  const node = (root,args) => spawnSync(process.execPath,[path.join(root,'bin/zakera.cjs'),...args],{cwd:f.home,env:f.env,encoding:'utf8',timeout:15000});
  const archiveCommit = 'c'.repeat(40);
  fs.writeFileSync(path.join(release,'lib/build-commit.txt'),archiveCommit + '\n');
  ok(spawnSync(process.execPath,[path.join(release,'lib/install-paths.cjs'),'package-docs'],{env:f.env,encoding:'utf8'}));
  const install = () => spawnSync('/bin/sh',[path.join(release,'install.sh'),'--yes','--no-engine','--no-connect'],{cwd:f.home,env:f.env,encoding:'utf8',timeout:15000});
  ok(install());
  for (const root of [release,path.join(f.data,'app')]) {
    assert.deepEqual(JSON.parse(node(root,['version','--build']).stdout), {version:require('../package.json').version,commit:archiveCommit,dirty:'unknown'});
  }
  const external = path.join(f.home,'external/lesson.md');
  const keep = [path.join(f.data,'lessons/global/keep.md'),external,path.join(f.data,'backups/keep'),path.join(f.data,'state/review/keep'),path.join(f.data,'bin/personal')];
  for (const file of keep) {
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,'User bytes: '+file+'\n');
  }
  const settings = path.join(f.data,'config.json');
  fs.writeFileSync(settings,JSON.stringify({semantic:{enabled:false},lessons_dir:path.dirname(external)})+'\n');
  keep.push(settings);
  const hash = file => require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const snapshots = keep.map(file=>[file,hash(file)]);
  const unchanged = () => snapshots.forEach(([file,digest])=>assert.equal(hash(file),digest,file));
  for (const root of [release,path.join(f.data,'app')]) {
    for (const missing of ['sprints','exam/benchmark.cjs','exam/measurement.cjs','exam/check-results.cjs']) assert.ok(!fs.existsSync(path.join(root,missing)),missing);
    for (const name of ['README.md','CONTRIBUTING.md','docs/agents.md','docs/ui.md']) {
      const text = fs.readFileSync(path.join(root,name),'utf8');
      for (const [,target] of text.matchAll(/\]\(([^)]+)\)/g)) {
        if (!/^(?:https?:|#)/.test(target)) assert.ok(fs.existsSync(path.resolve(root,path.dirname(name),target.split('#')[0])),name+': '+target);
      }
    }
    ok(node(root,['--help']));
    ok(node(root,['connect','claude','--print']));
    ok(node(root,['ui','--help']));
    for (const asset of ['index.html','app.js','styles.css']) assert.ok(fs.statSync(path.join(root,'ui',asset)).size > 0);
    for (const exam of ['exam.json','holdout.json']) {
      const result = node(root,['exam',path.join(root,'exam',exam)]);
      assert.equal(result.status,2,result.stdout + result.stderr);
      const report = JSON.parse(result.stdout);
      assert.equal(report.status,'engine_not_answering');
      assert.deepEqual(Object.values(report.counts).map(row=>row.asked),exam === 'exam.json' ? [24,24,24] : [12,12,12]);
    }
  }
  ok(f.cli(['uninstall','--dry-run']));
  unchanged();
  ok(install());
  unchanged();
  ok(f.cli(['uninstall','--yes']));
  unchanged();
  ok(install());
  unchanged();
});
