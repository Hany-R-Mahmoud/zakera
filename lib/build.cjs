'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

module.exports = version => {
  const root = path.resolve(__dirname, '..');
  const valid = value => typeof value === 'string' && /^[0-9a-f]{40,64}$/.test(value);
  const result = { version, commit: 'unknown', dirty: 'unknown' };
  if (fs.existsSync(path.join(root, '.git'))) {
    try {
      const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
      const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (fs.realpathSync(git('rev-parse', '--show-toplevel')) === fs.realpathSync(root)) {
        const commit = git('rev-parse', 'HEAD');
        if (valid(commit)) result.commit = commit;
        result.dirty = git('status', '--porcelain', '--untracked-files=normal') ? 'dirty' : 'clean';
      }
    } catch (_) { /* Git may not be installed or the checkout may be incomplete. */ }
    return result;
  }
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(__dirname, 'build-info.json'), 'utf8'));
    if (saved.version === version && valid(saved.commit) && ['clean', 'dirty', 'unknown'].includes(saved.dirty)) {
      return { version, commit: saved.commit, dirty: saved.dirty };
    }
  } catch (_) { /* A source archive need not have staged metadata. */ }
  try {
    const commit = fs.readFileSync(path.join(__dirname, 'build-commit.txt'), 'utf8').trim();
    if (valid(commit)) result.commit = commit;
  } catch (_) { /* Metadata is optional. */ }
  return result;
};
