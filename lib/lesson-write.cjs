'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const config = require('./config.cjs');

// The lock belongs to the store, even when two installations share an external folder.
function locked(fn) {
  const root = config.lessonsRoot();
  fs.mkdirSync(root, { recursive: true });
  const lock = path.join(root, '.zakera-write.lock');
  let fd;
  try { fd = fs.openSync(lock, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw Error('Lesson store busy. Retry after the writer finishes; see recovery in the README.');
    throw error;
  }
  try {
    fs.writeFileSync(fd, String(process.pid));
    return fn();
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

function replace(lesson, text) {
  const tmp = path.join(path.dirname(lesson.file), `.zakera-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx', flush: true });
    if (!lesson.revision) return fs.linkSync(tmp, lesson.file); // Create without overwriting even a racing external editor.
    if (!fs.lstatSync(lesson.file).isFile() || createHash('sha256').update(fs.readFileSync(lesson.file)).digest('hex') !== lesson.revision)
      throw Error('Lesson changed, review it again');
    fs.renameSync(tmp, lesson.file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

module.exports = { locked, replace };
