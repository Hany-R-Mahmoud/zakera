'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const config = require('./config.cjs');
const connect = require('./connect.cjs');
const { checkLessons } = require('./install-paths.cjs');

function confirm(question) {
  fs.writeSync(1, question + ' Type yes: ');
  const byte = Buffer.alloc(1);
  let answer = '';
  while (answer.length <= 3 && fs.readSync(0, byte, 0, 1)) {
    if (byte[0] === 10) break;
    answer += byte.toString();
  }
  return answer === 'yes';
}

function inspect() {
  const dir = config.home();
  if (!path.isAbsolute(dir) || fs.lstatSync(dir).isSymbolicLink()) throw Error('Unsafe installation folder');
  const home = fs.realpathSync(dir);
  const userHome = fs.realpathSync(config.HOME);
  if (home === '/' || home === userHome || userHome.startsWith(home + '/')) throw Error('Choose a dedicated installation folder');
  const at = (part) => path.join(home, part);
  for (const part of ['.zakera-install', 'app', 'app/.zakera-app', 'bin', 'bin/zakera', 'config.json', 'backups',
    'engine', 'engine/models', 'engine/run', 'state', 'state/first-turn', 'state/connections.json']) {
    if (fs.lstatSync(at(part), { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Refusing symbolic link: ' + at(part));
  }
  if (!fs.existsSync(at('.zakera-install')) || fs.readFileSync(at('.zakera-install'), 'utf8').replace(/\n$/, '') !== home) {
    throw Error('No matching marker. Back up lessons and upgrade from an authorized clone with sh install.sh first.');
  }
  if (!fs.statSync(at('app/.zakera-app'), { throwIfNoEntry: false })?.isFile()) throw Error('Refusing to remove an unmarked app folder');
  fs.accessSync(at('bin/zakera'), fs.constants.X_OK);
  const roots = checkLessons(home);
  const plist = path.join(config.HOME, 'Library/LaunchAgents/com.zakera.engine.plist');
  const service = fs.existsSync(plist) && fs.readFileSync(plist, 'utf8').includes('<string>' + at('engine/start.sh') + '</string>');
  if (service && fs.lstatSync(plist).isSymbolicLink()) throw Error('Check linked service file: ' + plist);
  return { home, roots, service: service ? plist : null };
}

function stopService(plist) {
  const label = 'gui/' + process.getuid() + '/com.zakera.engine';
  const run = (action) => spawnSync('launchctl', [action, label], { encoding: 'utf8', timeout: 10000 });
  const info = run('print');
  if (info.status === 0) {
    if (!info.stdout.split('\n').some((line) => line.trim() === 'path = ' + plist) || run('bootout').status !== 0) {
      throw Error('Could not verify or stop the managed engine. Check launchctl print ' + label + ' and stop the matching service before retrying.');
    }
  } else if (!info.stderr?.includes('Could not find service')) {
    throw Error('Cannot check the managed engine. Check launchctl print ' + label + ' and retry.');
  }
  fs.unlinkSync(plist);
}

function remove(home, purge) {
  const at = (part) => path.join(home, part);
  for (const dir of [path.join(config.HOME, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin', path.join(config.HOME, 'bin')]) {
    const link = path.join(dir, 'zakera');
    if (fs.lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() && fs.readlinkSync(link) === at('bin/zakera')) fs.unlinkSync(link);
  }
  if (purge) { fs.rmSync(home, { recursive: true }); return; }
  const model = 'engine/models/embeddinggemma-300m-qat-Q8_0.gguf';
  for (const part of [model, model + '.part', 'engine/start.sh', 'engine/bin-path', 'engine/run/engine.err.log',
    'state/index.sqlite', 'state/index.sqlite-wal', 'state/index.sqlite-shm', 'state/index.sqlite-journal']) {
    fs.rmSync(at(part), { force: true });
  }
  const socket = at('engine/run/engine.sock');
  if (fs.lstatSync(socket, { throwIfNoEntry: false })?.isSocket()) fs.unlinkSync(socket);
  const markers = at('state/first-turn');
  if (fs.existsSync(markers)) for (const name of fs.readdirSync(markers)) {
    const file = path.join(markers, name);
    const stat = fs.lstatSync(file);
    if (/-[a-f0-9]{24}$/.test(name) && stat.isFile() && !stat.size) fs.unlinkSync(file);
  }
  fs.rmSync(at('app'), { recursive: true });
  fs.unlinkSync(at('bin/zakera'));
  for (const part of ['bin', 'engine/models', 'engine/run', 'engine', 'state/first-turn', 'state']) {
    try { fs.rmdirSync(at(part)); } catch (error) { if (!['ENOENT', 'ENOTEMPTY'].includes(error.code)) throw error; }
  }
}

function main(args) {
  if (args.some((arg) => !['--help', '-h', '--yes', '--dry-run', '--purge'].includes(arg))) {
    console.error('Unknown option. Run zakera uninstall --help'); return 64;
  }
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: zakera uninstall [--dry-run] [--yes] [--purge]\n--yes skips the first question only. --purge separately confirms deletion of the entire installation folder.');
    return 0;
  }
  const dry = args.includes('--dry-run');
  const purge = args.includes('--purge');
  const plan = inspect();
  const { home, roots, service } = plan;
  console.log('Remove launcher, program, model and index from ' + home);
  console.log(service ? 'Stop managed engine and remove ' + service : 'Linux or --no-service: stop any manually started Zakera engine yourself before removal.');
  console.log(purge ? 'Permanently delete EVERYTHING under ' + home + ', including lessons, config, logs, project aliases, backups and unrelated files.'
    : 'Keep lessons, config, logs, project aliases and backups in ' + home);
  roots.forEach((root, i) => console.log((i ? 'Configured lessons: ' : 'Lessons: ') + root + (purge && root.startsWith(home + '/') ? ' (delete)' : ' (keep)')));
  console.log('Keep external data, Node.js and llama.cpp.');
  function recheck() {
    if (JSON.stringify(inspect()) !== JSON.stringify(plan)) throw Error('Installation changed. Preview again.');
  }
  const status = connect.main('remove', [dry ? '--dry-run' : '--yes'], () => {
    if (dry) return true;
    if ((!args.includes('--yes') && !confirm('Remove Zakera?')) || (purge && !confirm('Permanently delete ' + home + ' and all its contents?'))) {
      console.log('Cancelled. Nothing changed.'); return false;
    }
    recheck();
    if (service) stopService(service);
    plan.service = null;
    return true;
  });
  if (status) { console.error('Launcher kept. Resolve any errors above and retry zakera uninstall.'); return status; }
  if (dry) return 0;
  recheck();
  remove(home, purge);
  console.log(purge ? 'Removed ' + home : 'Removed Zakera. User data kept in ' + home);
  return 0;
}

module.exports = { main };
