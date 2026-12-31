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
    if (error.code === 'EEXIST') throw Object.assign(Error('Lesson store busy. Retry after the writer finishes; see recovery in the README.'), { code: 'STORE_BUSY' });
    throw error;
  }
  try {
    fs.writeFileSync(fd, String(process.pid));
    return fn();
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

function checkedBytes({ file, revision }) {
  const bytes = fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() && fs.readFileSync(file);
  if (!bytes || createHash('sha256').update(bytes).digest('hex') !== revision)
    throw Object.assign(Error('Lesson changed, review it again'), { code: 'LESSON_CHANGED' });
  return bytes;
}

function replace(lesson, text) {
  const tmp = path.join(path.dirname(lesson.file), `.zakera-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx', flush: true });
    if (!lesson.revision) return fs.linkSync(tmp, lesson.file); // Create without overwriting even a racing external editor.
    checkedBytes(lesson);
    fs.renameSync(tmp, lesson.file);
  } finally { fs.rmSync(tmp, { force: true }); }
}

function isConflict(error) {
  return error.code === 'STORE_BUSY' || error.code === 'LESSON_CHANGED' || error.code === 'IDENTITY_CHANGED' || error.message === 'conflict';
}

function conflictHint(error) {
  if (error.code === 'IDENTITY_CHANGED') return require('./integrity.cjs').identityRecovery;
  return error.code === 'STORE_BUSY' ? 'Wait for the current writer to finish and retry.' : 'Check the latest version and retry.';
}

module.exports = { locked, replace, checkedBytes, isConflict, conflictHint };
