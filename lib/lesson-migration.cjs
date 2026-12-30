'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const config = require('./config.cjs');
const { readLessons, effectiveStatus, parseFrontmatter } = require('./lessons.cjs');
const { locked, replace } = require('./lesson-write.cjs');
const terminal = require('./terminal.cjs');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

function directory(dir, create = false) {
  if (create) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (stat && !stat.isDirectory()) throw Error('Expected a directory, not a link or file: ' + dir);
  return stat;
}

function regular(file) {
  const stat = fs.lstatSync(file);
  return stat.isFile() && stat.nlink === 1;
}

// Leave every other byte alone, including the BOM, mixed line endings and body examples.
function permanent(text) {
  const end = text.indexOf('\n---');
  const head = text.slice(0, end + 1);
  const field = /(?<=\n)expires:[^\n]*\n/g;
  if (head.match(field)?.length !== 1) throw Error('Expected exactly one expires field');
  return head.replace(field, '') + text.slice(end + 1);
}

function backupFile(key, create) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Invalid backup id');
  const home = config.home();
  const backups = path.join(home, 'backups');
  const dir = path.join(backups, 'lesson-migration');
  directory(home, create);
  directory(backups, create);
  const stat = directory(dir, create);
  if (!stat || (stat.mode & 0o077)) throw Error('Expected a private migration backup directory');
  return path.join(dir, key + '.json');
}

// The id covers the original bytes as well as the affected path and both revisions.
function save(lesson, before, after) {
  const data = JSON.stringify({ id: lesson.meta.id, file: fs.realpathSync(lesson.file), before,
    revision: lesson.revision, after_revision: digest(after), created: new Date().toISOString() });
  const key = digest(data);
  fs.writeFileSync(backupFile(key, true), data, { flag: 'wx', mode: 0o600, flush: true });
  return key;
}

function load(key) {
  const file = backupFile(key, false);
  if (!regular(file) || (fs.lstatSync(file).mode & 0o077)) throw Error('Unsafe backup file');
  const data = fs.readFileSync(file);
  if (digest(data) !== key) throw Error('Backup changed');
  const backup = JSON.parse(data);
  if (digest(backup.before) !== backup.revision || digest(permanent(backup.before)) !== backup.after_revision ||
      parseFrontmatter(backup.before).meta.id !== backup.id) throw Error('Invalid migration backup');
  return backup;
}

function selected(id) {
  const matches = readLessons().filter(({ meta }) => meta.id === id);
  if (matches.length !== 1) throw Error('Expected one lesson with this id');
  const lesson = matches[0];
  if (!regular(lesson.file)) throw Error('Linked lessons cannot be migrated');
  return lesson;
}

function describe({ meta, file }) {
  return { id: meta.id, file: config.short(fs.realpathSync(file)), expires: meta.expires };
}

function preview() {
  const eligible = [], expired = [];
  for (const lesson of readLessons()) {
    if (!lesson.meta.expires || !regular(lesson.file)) continue;
    const status = effectiveStatus(lesson.meta);
    if (status === 'approved') eligible.push(describe(lesson));
    if (status === 'expired') expired.push(describe(lesson));
  }
  return { action: 'preview', eligible, expired };
}

function change(undo, key) {
  const backup = undo ? load(key) : null;
  const id = undo ? backup.id : key;
  const shown = selected(id);
  const file = fs.realpathSync(shown.file);
  const item = describe(shown);
  if (undo && backup.file !== file) throw Error('Lesson path changed');
  if (undo && shown.revision === backup.revision) return { action: 'unchanged', ...item };
  if (effectiveStatus(shown.meta) !== 'approved') throw Error('Only active approved lessons can be migrated');
  if (!undo && !Object.hasOwn(shown.meta, 'expires')) return { action: 'unchanged', ...item };
  if (undo && shown.revision !== backup.after_revision) throw Error('Lesson changed since migration');

  const bytes = fs.readFileSync(file);
  if (digest(bytes) !== shown.revision) throw Error('Lesson changed or is not valid UTF-8');
  const before = bytes.toString('utf8');
  const after = undo ? backup.before : permanent(before);
  const expires = undo ? parseFrontmatter(after).meta.expires : item.expires;
  if (typeof expires !== 'string' || !expires) throw Error('Invalid expires field');
  const question = undo ? 'Restore expiry (this may hide the lesson)' : 'Remove expiry permanently';
  if (!terminal.confirmed(`${question}: ${JSON.stringify({ ...item, expires })}\nType yes: `)) throw Error('Nothing changed');

  // Do not create a lock in a different store if the configuration changed at the prompt.
  const root = config.lessonsRoot();
  if (!directory(root) || fs.realpathSync(root) !== path.dirname(path.dirname(file))) throw Error('Lesson store changed');
  return locked(() => {
    const current = selected(id);
    if (fs.realpathSync(current.file) !== file || current.revision !== shown.revision || effectiveStatus(current.meta) !== 'approved')
      throw Error('Lesson changed, review it again');
    const backup_id = undo ? key : save(current, before, after);
    require('./integrity.cjs').lifecycle(current,{expires:undo?expires:undefined});
    replace(current, undo ? load(key).before : after);
    return { action: undo ? 'undo' : 'apply', id, file: item.file, backup_id };
  });
}

function main(argv) {
  const [, flag, key] = argv;
  if (argv[0] !== 'migrate' || (argv.length !== 1 && (argv.length !== 3 || !['--apply', '--undo'].includes(flag) || !key))) {
    console.error('usage: zakera lesson migrate [--apply <id> | --undo <backup-id>]');
    return 64;
  }
  if (flag && !terminal.atTerminal()) {
    console.error('zakera lesson migrate: run this command yourself in a terminal');
    return 77;
  }
  try {
    directory(config.lessonsRoot());
    const result = flag ? change(flag === '--undo', key) : preview();
    console.log(JSON.stringify({ operation: 'lesson-migrate', ...result }));
    return 0;
  } catch (error) {
    console.error('zakera lesson migrate: ' + error.message);
    return 1;
  }
}

module.exports = { main };
