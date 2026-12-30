'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const config = require('./config.cjs');
const { launcher } = require('./connect.cjs');
const { replace } = require('./lesson-write.cjs');
const terminal = require('./terminal.cjs');

const intents = ['remember','recall','memory','forget','memory-review','memory-clean'];
const hostIntents = host => host === 'codex' ? [...intents,'memory-ui'] : intents;
const roots = {
  claude: path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(config.HOME,'.claude')),
  codex: path.resolve(config.HOME,'.agents'),
};
const digest = text => createHash('sha256').update(text).digest('hex');
const stat = file => fs.lstatSync(file, { throwIfNoEntry:false });

function request(args) {
  const [intent] = args;
  try {
    const input = JSON.parse(fs.readFileSync(0,'utf8'));
    if (args.length !== 1 || !intents.includes(intent) || !input || typeof input !== 'object'
      || !['here','global'].includes(input.scope)) throw Error();
    const fields = ['scope'];
    const scope = input.scope === 'global' ? ['--global'] : [];
    let command;
    if (intent === 'remember' || intent === 'recall' || (intent === 'forget' && input.text !== undefined)) {
      fields.push('text');
      if (typeof input.text !== 'string' || !input.text.trim() || input.text.startsWith('--')) throw Error();
      command = [intent === 'remember' ? 'remember' : 'recall',input.text];
    } else if (intent === 'memory' || intent === 'forget') {
      fields.push('id');
      if (input.id !== undefined && (typeof input.id !== 'string' || !/^[\w.-]+$/.test(input.id) || input.id.startsWith('--'))) throw Error();
      command = input.id ? ['show',input.id] : ['list'];
    } else command = intent === 'memory-review' ? ['review','--due'] : ['clean','--dry-run'];
    if (Object.keys(input).some(key => !fields.includes(key))) throw Error();
    return require('./manage.cjs').main([...command,...scope,'--json']);
  } catch {
    console.log(JSON.stringify({operation:'skill',status:'refused',next:'Check the intent, scope and JSON fields.'}));
    return 2;
  }
}

function destination(host,intent) {
  if (!Object.hasOwn(roots,host) || !hostIntents(host).includes(intent)) throw Error('Invalid skill registration');
  return path.join(roots[host],'skills','zakera-'+intent,'SKILL.md');
}

function template(intent) {
  const file = path.join(__dirname,'../integrations/skills','zakera-'+intent,'SKILL.md');
  return fs.readFileSync(file,'utf8').replace(/zakera (?=skill |ui --open)/g, () => launcher() + ' ');
}

function registry() {
  const dir = config.stateDir();
  const file = path.join(dir,'skills.json');
  if (linkedDirectory(dir) || stat(file)?.isSymbolicLink()) throw Error('Linked skill registry refused');
  const info = stat(file);
  if (info && (!info.isFile() || info.nlink !== 1 || info.size > 65536)) throw Error('Invalid skill registry file');
  const raw = info ? fs.readFileSync(file,'utf8') : '';
  let entries;
  try { entries = info ? JSON.parse(raw) : []; }
  catch { throw Error('Restore state/skills.json from a trusted backup, or review and remove the listed zakera-* skill folders manually.'); }
  const seen = new Set();
  if (!Array.isArray(entries)) throw Error('Invalid skill registry');
  for (const item of entries) {
    if (!item || item.file !== destination(item.host,item.intent) || !/^[a-f0-9]{64}$/.test(item.sha256)
      || seen.has(item.file)) throw Error('Invalid skill path or fingerprint. Check state/skills.json.');
    seen.add(item.file);
  }
  return {file,entries,revision:raw ? digest(raw) : undefined};
}

function linkedDirectory(dir) {
  const info = stat(dir);
  if (info) {
    if (!info.isDirectory()) return true;
    const actual = fs.realpathSync(dir);
    const relative = path.relative(config.HOME,dir);
    const inHome = relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
    return actual !== dir && !(inHome && actual === path.join(fs.realpathSync(config.HOME),relative));
  }
  const parent = path.dirname(dir);
  return parent !== dir && linkedDirectory(parent);
}

function plan(action, hosts) {
  const store = registry();
  const changes = [];
  for (const host of hosts) for (const intent of hostIntents(host)) {
    const file = destination(host,intent);
    const entry = store.entries.find(item => item.file === file);
    if (!entry && action !== 'add' && !stat(path.dirname(file))) continue;
    const folder = path.dirname(file);
    const blocked = [roots[host],path.dirname(folder),folder].some(linkedDirectory);
    const info = blocked ? null : stat(file);
    let operation;
    let before;
    if (blocked || (info && (!info.isFile() || info.nlink !== 1)) || (!entry && stat(folder))) {
      operation = 'keep personal or linked';
    } else if (info) {
      before = fs.readFileSync(file);
      if (digest(before) !== entry.sha256) operation = 'keep edited';
      else if (action === 'remove') operation = 'remove';
      else if (entry.sha256 !== digest(template(intent))) operation = 'update';
      else operation = 'unchanged';
    } else if (action !== 'add') operation = 'unregister';
    else operation = 'install';
    // Recognition only blocks removal; it never establishes ownership for deletion.
    const uncertain = operation.startsWith('keep ') && (Boolean(entry) || blocked
      || (info && (!info.isFile() || info.nlink !== 1))
      || (info && /(?:zakera|zakera\.cjs)["']? (?:skill |ui --open)/.test(fs.readFileSync(file,'utf8'))));
    changes.push({ host,intent,file,operation,entry,before,uncertain });
  }
  return {store,changes};
}

function apply(action, hosts, preview) {
  const dir = config.stateDir();
  if (linkedDirectory(dir)) throw Error('Linked skill registry directory refused');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const lock = path.join(dir,'skills.lock');
  const fd = fs.openSync(lock,'wx',0o600);
  try {
    const current = plan(action,hosts);
    if (JSON.stringify(current) !== JSON.stringify(preview)) throw Error('Skill files changed. Preview again.');
    const {store,changes} = current;
    for (const item of changes) {
      const {host,intent,file,operation,entry,before} = item;
      if (!['install','update','remove','unregister'].includes(operation)) continue;
      const folder = path.dirname(file);
      const removing = operation === 'remove' || operation === 'unregister';
      const after = removing ? null : template(intent);
      if (after !== null) {
        if (linkedDirectory(folder)) throw Error('Linked skill folder refused');
        if (!entry) {
          fs.mkdirSync(path.dirname(folder),{recursive:true,mode:0o700});
          fs.mkdirSync(folder,{mode:0o700});
        } else fs.mkdirSync(folder,{recursive:true,mode:0o700});
        replace({file,revision:before && entry.sha256},after);
      } else if (before) {
        if (!stat(file)?.isFile() || stat(file).nlink !== 1 || digest(fs.readFileSync(file)) !== entry.sha256) throw Error('Skill changed during removal');
        fs.unlinkSync(file);
      }
      store.entries = store.entries.filter(row=>row.file !== file);
      if (!removing) store.entries.push({host,intent,file,sha256:digest(after)});
      const text = JSON.stringify(store.entries,null,2)+'\n';
      try {
        replace(store,text);
        store.revision = digest(text);
      } catch (error) {
        if (before) replace({file,revision:removing ? undefined : digest(after)},before);
        else if (after && digest(fs.readFileSync(file)) === digest(after)) fs.unlinkSync(file);
        throw error;
      }
      if (removing && before) {
        try { fs.rmdirSync(folder); } catch (error) { if (error.code !== 'ENOTEMPTY') throw error; }
      }
    }
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

function main(action, args) {
  const options = ['--skills','--dry-run','--yes'];
  const names = args.filter(arg=>!options.includes(arg));
  if (names.some(name=>!Object.hasOwn(roots,name))) {
    console.error('Use connect or disconnect --skills [claude codex] [--dry-run] [--yes]');
    return 64;
  }
  const hosts = names.length ? [...new Set(names)] : Object.keys(roots).filter(host =>
    action !== 'add' || fs.existsSync(host === 'codex' ? process.env.CODEX_HOME || path.join(config.HOME,'.codex') : roots.claude));
  const preview = plan(action,hosts);
  for (const row of preview.changes) console.log(row.operation + ' ' + config.short(row.file));
  if (!preview.changes.length && action === 'add') console.log('No skill hosts found. Choose claude or codex explicitly.');
  if (action === 'remove' && preview.changes.some(row => row.uncertain)) {
    console.error('Skill ownership is missing or files were edited. Restore a trusted state/skills.json backup, or review and remove the listed skill folders manually, then retry. No skills changed.');
    return 1;
  }
  if (args.includes('--dry-run') || !preview.changes.some(row=>['install','update','remove','unregister'].includes(row.operation))) return 0;
  if (!args.includes('--yes')) {
    if (!terminal.atTerminal()) return 77;
    if (!terminal.confirmed('Apply these skill changes? Type yes: ')) return 1;
  }
  apply(action,hosts,preview);
  return 0;
}

// Read-only view for the local UI: inspects registered optional skills without modifying files.
function inspect() {
  let store;
  try { store = registry(); } catch (error) { return { error: String(error?.message || error).slice(0, 160), hosts: {} }; }
  const hosts = {};
  for (const host of Object.keys(roots)) {
    const items = [];
    for (const intent of hostIntents(host)) {
      const file = destination(host, intent);
      const entry = store.entries.find((row) => row.file === file);
      const folder = path.dirname(file);
      const blocked = [roots[host], path.dirname(folder), folder].some(linkedDirectory);
      const info = blocked ? null : stat(file);
      let state = 'not_installed';
      if (blocked) state = 'linked';
      else if (info && (!info.isFile() || info.nlink !== 1)) state = 'personal';
      else if (info && entry) {
        try { state = digest(fs.readFileSync(file)) === entry.sha256 ? 'installed' : 'edited'; }
        catch { state = 'unreadable'; }
      } else if (info && !entry) state = 'personal';
      else if (!info && entry) state = 'missing';
      else if (stat(folder)) state = 'personal';
      items.push({ intent, skill: 'zakera-' + intent, state });
    }
    hosts[host] = items;
  }
  return { error: '', hosts };
}

module.exports = { main, request, inspect };

if (require.main === module) {
  process.exitCode = main(process.argv[2] === '1' ? 'add' : 'refresh', process.argv.slice(3));
}
