'use strict';
const fs = require('node:fs');
const path = require('node:path');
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

if (require.main === module) {
  try {
    const roots = checkLessons(config.home());
    if (!process.argv[2]) console.log('Lessons: ' + roots.join('\nConfigured lessons: '));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { checkLessons };
