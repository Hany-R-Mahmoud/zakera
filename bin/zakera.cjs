#!/usr/bin/env node
// zakera: approved lessons for every coding agent on this machine, found by meaning, all local.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const USAGE = `zakera <command>

  Save approved project lessons and find them across languages.
  Install from an authorized checkout with sh install.sh
  Start in a project: remember "<rule>", review, then recall "<question>"
  Example: recall "العميل اتخصم منه مرتين لما عدنا المحاولة"

Daily use
  remember "<rule>" [--approve]    propose, optionally review in a terminal
  recall "<query>" | list [--status approved] | review
  show|history <id> | edit <id> "<new rule>"
  Use --project <name> or --global for scope, --json for non-interactive output
  demo                             three searches in sample lessons, to see it work

Management
  clean [--dry-run] [--semantic]    preview review candidates without changing files
  review --due | review --candidate <key> [--defer YYYY-MM-DD | --ignore | --merge "<rule>"]
  lesson pin|unpin|archive|restore <id>
  lesson revert <id> --version <n> [--from <source-id>]
  forget <id> | lesson purge <id>  move to trash or permanently erase a trashed version
  export|import <directory>        transfer one scope as proposals
  backup | restore <backup-id>     save or restore all local lessons
  connect [agent ...]              add zakera to the agents found on this machine (asks first)
  connect|disconnect --skills [claude codex] [--dry-run]   manage only optional memory skills
  skill <intent>                   read a skill request as JSON on stdin
  ui [--port N] [--lang ar|en]     open the optional local browser UI (loopback only)
  uninstall [--dry-run] [--yes] [--purge]   remove locally, keep data unless purge is confirmed
  disconnect [agent ...]           take it out again

  lesson add "<rule>"              propose a lesson for the project you are in (--global for all)
    [--topic <key>] [--supersedes <id>]   propose a replacement; the old rule stays until approval
  lesson migrate                   preview dated lessons; --apply <id> or --undo <backup-id> asks first
  lesson review                    approve or reject the lessons that wait for you
  lesson list|approve|reject|propose|expire|status
  search "<query>" [--project p] [--explain]   search approved lessons and labelled proposals

Privacy
  Lessons stay local. Connected agents may send approved context to their provider.
  Uninstall keeps lessons by default.

Diagnostics
  doctor                           check the installation step by step
  integrity [--baseline]           preview legacy trust; explicitly baseline reviewed lessons in terminal
  status                           engine, index and lesson counts (exit 1 when degraded)
  rebuild                          drop the vector index and embed every lesson again
  exam [exam.json]                 judge the search with a fixed set of questions
  hook <event> --runtime=<agent>   what an agent's hook calls (see docs/agents.md)
  version [--build]                version, optionally with source identity
`;

// Each check prints one line; the exit code says whether all passed.
function doctor() {
  const config = require('../lib/config.cjs');
  const semantic = require('../lib/semantic.cjs');
  let failed = 0;
  const check = (ok, good, bad) => { if (!ok) failed += 1; process.stdout.write(`${ok ? 'ok  ' : 'FAIL'}  ${ok ? good : bad}\n`); };
  const [major, minor] = process.versions.node.split('.').map(Number);
  check(major > 22 || (major === 22 && minor >= 5), `Node ${process.versions.node}`, `Node ${process.versions.node}: 22.5 or newer is needed (node:sqlite)`);
  let cfg = null;
  try { cfg = config.settings(); check(true, `settings ${config.short(config.configFile())}`); } catch (error) { check(false, '', String(error.message)); }
  check(fs.existsSync(config.lessonsRoot()), `lessons folder ${config.short(config.lessonsRoot())}`, `lessons folder missing: ${config.short(config.lessonsRoot())}`);
  try {
    const known = require('../lib/lessons.cjs').readLessons();
    const counts = known.reduce((r,l)=>(r[l.meta.integrity || 'recorded_or_not_applicable']=(r[l.meta.integrity || 'recorded_or_not_applicable']||0)+1,r),{});
    process.stdout.write(`note  integrity counts: ${JSON.stringify(counts)}; run zakera integrity to preview legacy trust.\n`);
    require('../lib/integrity.cjs').load();
  } catch (error) { check(false,'',String(error.message)); }
  const backups = path.join(config.home(),'backups','memory');
  try {
    const files=fs.readdirSync(backups,{withFileTypes:true}).filter(e=>e.isFile() && e.name.endsWith('.json'));
    const newest=files.map(e=>fs.statSync(path.join(backups,e.name)).mtimeMs).sort((a,b)=>b-a)[0];
    process.stdout.write(`note  memory backups: ${files.length} manifest(s), newest ${newest?new Date(newest).toISOString():'none'}; ${config.short(backups)}. Off-disk copy and restore not verified.\n`);
  } catch (error) {
    const missing=error.code==='ENOENT';
    process.stdout.write(`note  memory backups: ${missing?'0 manifest(s), newest none':'manifest count unavailable, newest unavailable'}; ${config.short(backups)}. Off-disk copy and restore not verified; consider zakera backup before changes.\n`);
  }
  const agents = require('../lib/connect.cjs').states();
  // Not a failure: some people want zakera in one agent only.
  for (const agent of agents) {
    if (!agent.connected) process.stdout.write(`note  ${agent.title}: not registered or changed (zakera connect --dry-run)\n`);
    else check(agent.responds, `${agent.title}: registered, launcher responds, real session untested`, `${agent.title}: registered, launcher failed, real session untested`);
  }
  if (cfg && cfg.semantic.enabled === false) { process.stdout.write('ok    search by meaning is switched off; word search answers\n'); return failed ? 1 : 0; }
  const model = path.join(config.engineDir(), 'models', `${cfg?.semantic.model}.gguf`);
  check(fs.existsSync(model), `model file ${config.short(model)}`, `model file missing: ${config.short(model)} (run install.sh again)`);
  check(fs.existsSync(config.socketFile()), `engine socket ${config.short(config.socketFile())}`, `engine socket missing: the engine is not running (launchctl print gui/$(id -u)/com.zakera.engine, or start it: sh ${config.short(path.join(config.engineDir(), 'start.sh'))})`);
  const state = semantic.status();
  check(state.status === 'healthy', `engine answers in ${state.counts.engine_ms} ms; ${state.counts.indexed} of ${state.counts.lessons} approved lessons indexed`, `search by meaning: ${state.status} (${state.reason_codes.join(', ')}); word search answers meanwhile`);
  return failed ? 1 : 0;
}

function status() {
  const semantic = require('../lib/semantic.cjs');
  const lessons = require('../lib/lesson-cli.cjs');
  let result;
  try { result = { ...semantic.status(), lessons: lessons.status() }; } catch (error) { result = { operation: 'status', status: 'degraded', reason_codes: [String(error?.message || error).slice(0, 120)] }; }
  process.stdout.write(`${JSON.stringify(result)}\n`);
  return result.status === 'degraded' ? 1 : 0;
}

function main(argv) {
  const [command, ...rest] = argv;
  switch (command) {
    case 'remember': case 'recall': case 'list': case 'review': case 'clean':
    case 'show': case 'history': case 'edit': case 'forget':
    case 'export': case 'import': case 'backup': case 'restore':
      return require('../lib/manage.cjs').main(argv);
    case 'hook': return require('../lib/agents.cjs').main(rest);
    case 'search': return require('../lib/search.cjs').main(rest);
    case 'lesson': return require('../lib/lesson-cli.cjs').main(rest);
    case 'exam': return require('../lib/exam.cjs').main(rest);
    case 'integrity': return require('../lib/integrity-cli.cjs').main(rest);
    case 'status': return status();
    case 'doctor': return doctor();
    case 'skill': return require('../lib/skills.cjs').request(rest);
    case 'ui': return require('../lib/ui.cjs').main(rest);
    case 'connect': return require('../lib/connect.cjs').main('add', rest);
    case 'uninstall': return require('../lib/uninstall.cjs').main(rest);
    case 'disconnect': return require('../lib/connect.cjs').main('remove', rest);
    case 'demo': return require('../lib/exam.cjs').demo();
    case 'rebuild': { const result = require('../lib/semantic.cjs').rebuild(); process.stdout.write(`${JSON.stringify(result)}\n`); return result.status === 'degraded' ? 1 : 0; }
    case 'version': {
      const version = require('../package.json').version;
      process.stdout.write(rest.length === 1 && rest[0] === '--build'
        ? `${JSON.stringify(require('../lib/build.cjs')(version))}\n` : `${version}\n`);
      return 0;
    }
    default: process.stdout.write(USAGE); return command && command !== 'help' && command !== '--help' ? 64 : 0;
  }
}

// A downstream preview consumer may close its pipe early. Only read-only diagnostics
// may ignore that expected EPIPE; mutating commands and delivery callbacks retain their own semantics.
if (process.argv[2]==='doctor' || (process.argv[2]==='integrity' && process.argv.length===3)) {
  process.stdout.on('error',error=>{if(error.code!=='EPIPE') throw error;});
}

// node:sqlite needs Node 22.5; an older Node would fail later with a confusing message.
if (Number(process.versions.node.split('.')[0]) < 22) { process.stderr.write(`zakera needs Node 22.5 or newer (this is ${process.versions.node})\n`); process.exitCode = 69; }
else {
  try { process.exitCode = main(process.argv.slice(2)); } catch (error) {
    process.stderr.write(`zakera: ${String(error?.message || error).slice(0, 300)}\n`);
    // A hook must never fail the agent's turn.
    process.exitCode = process.argv[2] === 'hook' ? 0 : 2;
  }
}
