// Run the real exam with a larger synthetic index. Never reads the user's lesson folders.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const count = Number(process.argv[2] || 1024);
if (!Number.isInteger(count) || count < 1 || count > 5000) throw Error('Choose 1 to 5000 extra lessons');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'zakera-scale-'));
try {
  fs.cpSync(path.join(__dirname, 'lessons'), path.join(root, 'lessons'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'exam.json'), path.join(root, 'exam.json'));
  const topics = ['accessibility', 'inventory', 'logging', 'backups', 'delivery', 'accounts', 'taxes', 'returns'];
  for (let i = 0; i < count; i += 1) {
    const project = 'fixture-' + (i % 16);
    const folder = path.join(root, 'lessons', project);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, i + '.md'), `---\ntype: lesson\nid: L-scale-${i}\nproject: ${project}\nstatus: approved\n---\n# Check ${topics[i % topics.length]} before releasing component ${i}.\n`);
  }
  const start = performance.now();
  const result = spawnSync(process.execPath, [path.join(__dirname, '../bin/zakera.cjs'), 'exam', path.join(root, 'exam.json')], {
    timeout: 180_000, encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.stderr) process.stderr.write(result.stderr);
  console.log(JSON.stringify({ extra_lessons: count, elapsed_ms: Math.round(performance.now() - start), ...JSON.parse(result.stdout) }));
  process.exitCode = result.status;
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
