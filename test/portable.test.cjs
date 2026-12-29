const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const test = require('node:test');

test('CLI lists and finds a UTF-8 lesson with Windows line endings without the engine', (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-portable-'));
  t.after(() => fs.rmSync(data, { recursive: true, force: true }));
  const folder = path.join(data, 'lessons', 'إدارة');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(data, 'config.json'), '{"semantic":{"enabled":false}}');
  fs.writeFileSync(path.join(folder, 'backup.md'), '\uFEFF---\r\ntype: lesson\r\nid: L-backup\r\nstatus: approved\r\n---\r\n# تحقق من النسخة الاحتياطية\r\n');
  const env = { ...process.env, ZAKERA_HOME: data, ZAKERA_LESSONS: path.join(data, 'lessons') };
  const bin = path.join(__dirname, '../bin/zakera.cjs');
  const result = spawnSync(process.execPath, [bin, 'search', 'النسخة الاحتياطية', '--project', 'إدارة', '--json'], { env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).hits[0]?.id, 'L-backup');
});
