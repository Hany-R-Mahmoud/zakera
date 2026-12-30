'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const config = require('./config.cjs');

// Resolve existing parents too, including a link whose destination does not exist yet.
function physical(file, depth = 0) {
  if (depth > 40) throw Error('Too many symbolic links');
  const parent = path.dirname(file);
  if (parent === file) return file;
  const current = path.join(physical(parent, depth), path.basename(file));
  if (!fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return current;
  return physical(path.resolve(path.dirname(current), fs.readlinkSync(current)), depth + 1);
}

function checkLessons(home) {
  const configured = config.settings().lessons_dir.replace(/^~(?=\/|$)/, () => config.HOME);
  const active = path.resolve(config.lessonsRoot());
  const roots = new Set([active, ...(configured ? [path.resolve(configured)] : [])]);
  const inside = (file, dir) => file === dir || file.startsWith(dir + path.sep) || dir === '/';
  for (const root of roots) {
    for (const part of ['app', 'bin/zakera', 'engine', 'state', '.zakera-install', 'config.json']) {
      const target = path.join(home, part);
      for (const [a, b] of [[root, target], [physical(root), physical(target)]]) {
        if (inside(a, b) || inside(b, a)) throw Error(`Lessons at ${root} overlap ${target}. Move the lessons and update the path first.`);
      }
    }
  }
  return [...roots];
}

const serviceLabel = 'com.zakera.engine';
const serviceFile = () => path.join(config.HOME, 'Library/LaunchAgents', serviceLabel + '.plist');

function plistProgram(file) {
  if (process.platform === 'darwin') {
    const result = spawnSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '--', file], { encoding: 'utf8' });
    if (result.status !== 0) throw Error('Invalid service plist: ' + file);
    const value = JSON.parse(result.stdout);
    if (value.Label !== serviceLabel || !Array.isArray(value.ProgramArguments) || value.ProgramArguments.length !== 2
      || value.ProgramArguments[0] !== '/bin/sh' || typeof value.ProgramArguments[1] !== 'string') throw Error('Unknown service identity: ' + file);
    return value.ProgramArguments[1];
  }
  // Non-macOS only needs to inspect the narrow XML form written by this installer.
  const xml = fs.readFileSync(file, 'utf8');
  const match = /^\s*<string>\/bin\/sh<\/string>\s*<string>([^<]*)<\/string>\s*$/.exec(
    /<key>ProgramArguments<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(xml)?.[1] || '');
  if (!xml.includes('<key>Label</key><string>' + serviceLabel + '</string>') || !match) throw Error('Invalid service plist: ' + file);
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  return match[1].replace(/&([^;]+);/g, (_, key) => {
    if (Object.hasOwn(entities, key)) return entities[key];
    if (/^#(?:[0-9]+|x[0-9a-f]+)$/i.test(key)) return String.fromCodePoint(key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1)));
    throw Error('Invalid XML entity in service plist');
  });
}

function inspectService(home) {
  const file = serviceFile();
  const parent = path.dirname(file);
  if (physical(parent) !== path.join(fs.realpathSync(config.HOME), 'Library/LaunchAgents')) throw Error('Check linked service directory: ' + parent);
  const info = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!info) return null;
  if (!info.isFile() || info.nlink !== 1) throw Error('Check linked service file: ' + file);
  if (plistProgram(file) !== path.join(physical(home), 'engine/start.sh')) throw Error('Service belongs to another installation: ' + file);
  return file;
}

function checkService(home) {
  const owned = inspectService(home);
  const label = 'gui/' + process.getuid() + '/' + serviceLabel;
  const info = spawnSync('launchctl', ['print', label], { encoding: 'utf8', timeout: 10000 });
  if (info.status === 0) {
    if (!owned || !info.stdout.split('\n').some(line => line.trim() === 'path = ' + owned)) throw Error('Loaded service belongs to another installation. Check launchctl print ' + label);
  } else if (!info.stderr?.includes('Could not find service')) throw Error('Cannot check managed engine. Check launchctl print ' + label);
  return owned;
}

function writeService(home) {
  checkService(home);
  const file = serviceFile();
  const escape = value => {
    if (/[\x00-\x1f\x7f]/.test(value)) throw Error('Control character in service path');
    return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
  };
  const root = escape(physical(home));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${serviceLabel}</string>
<key>ProgramArguments</key><array><string>/bin/sh</string><string>${root}/engine/start.sh</string></array>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>30</integer><key>ProcessType</key><string>Interactive</string>
<key>StandardOutPath</key><string>/dev/null</string>
<key>StandardErrorPath</key><string>${root}/engine/run/engine.err.log</string>
</dict></plist>\n`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Validate a separate file before replacing a service or asking launchctl to stop it.
  const temporary = file + '.' + process.pid;
  let written = false;
  try {
    fs.writeFileSync(temporary, xml, { flag: 'wx', mode: 0o600 });
    written = true;
    if (plistProgram(temporary) !== path.join(physical(home), 'engine/start.sh')) throw Error('Service path did not round-trip');
    checkService(home);
    fs.renameSync(temporary, file);
  } finally { if (written) fs.rmSync(temporary, { force: true }); }
}

if (require.main === module) {
  try {
    if (process.argv[2] === 'package-docs') {
      const root = path.join(__dirname, '..');
      const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
      for (const name of ['README.md', 'CONTRIBUTING.md']) {
        const file = path.join(root, name);
        const text = fs.readFileSync(file, 'utf8').replace(/\]\((sprints\/[^)]+|docs\/images\/build\.cjs)\)/g,
          (_, target) => `](https://github.com/Hany-R-Mahmoud/zakera/blob/v${version}/${target})`);
        fs.writeFileSync(file, text);
      }
    } else if (process.argv[2] === 'service-check') checkService(config.home());
    else if (process.argv[2] === 'service-write') writeService(config.home());
    else {
      const roots = checkLessons(config.home());
      if (!process.argv[2]) console.log('Lessons: ' + roots.join('\nConfigured lessons: '));
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { checkLessons, inspectService, checkService, writeService, plistProgram };
