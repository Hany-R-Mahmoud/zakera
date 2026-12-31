[اقرأ بالعربية](https://github.com/Hany-R-Mahmoud/zakera/blob/main/README.ar.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.svg">
  <img alt="zakera: approved lessons for every coding agent, found by meaning, all on your Mac" src="docs/images/hero-light.svg">
</picture>

**Zakera** is local project memory for coding agents, with a focus on Arabic and
English. Propose a lesson in either language, approve it in the terminal, and
find it later with a question in either language. Approved lessons live in
local Markdown files. Delivery depends on the agent integration. [Agent integrations](docs/agents.md)

> العميل اتخصم منه مرتين لما عدنا المحاولة

That Egyptian Arabic question can retrieve the English lesson “Make retried
writes idempotent with a request key.” A lesson written in Arabic can also be
found from an English question.

## Why keep building Zakera?

We considered adopting Engram or AgentMemory. We kept investing in Zakera
because retrieving an approved lesson across Arabic and English worked well
enough in our first local comparison to justify improving it. The same tests
showed where it needed work. It often returned a lesson for a similar question
that had no applicable answer, and sometimes returned the right lesson alongside
one for the wrong context.

### December 2026 retrieval baseline

On the same synthetic queries, a hit means the expected English lesson appeared
in the first three results. The last two columns count queries with no
applicable lesson where the search returned a result.

| Tested version and search mode | English queries | Egyptian Arabic queries | Unrelated queries with a result | Similar queries with a result |
| --- | ---: | ---: | ---: | ---: |
| Zakera 0.1.1 baseline, local model | 24/24 | 23/24 | 9/24 | 9/9 |
| Engram, default search | 23/24 | 0/24 | 13/24 | 2/9 |
| AgentMemory 0.9.41, word index | 24/24 | 0/24 | 8/24 | 2/9 |
| AgentMemory 0.9.41, local hybrid search | 24/24 | 3/24 | 24/24 | 9/9 |

These figures describe the pinned versions and search modes on this small
dataset. The tools used different models or search methods. We ran
AgentMemory's search modules directly because its full service did not run in
the test environment. The comparison measured retrieval, without evaluating
what a live agent received or how it answered. [Baseline, revisions, and method](sprints/results/00-baseline.md)

In the latest tested Zakera candidate, default search kept **23/24** Egyptian
Arabic hits. It returned results for **3/24** unrelated queries and **3/9**
similar queries with no applicable lesson. On a separate six-case Egyptian
Arabic contrast set, the default search went from returning an unwanted
alternative in one case to returning none. The labels still await independent
human review. Windows verification and live integration checks are also
pending. [Candidate results and open checks](sprints/remediation/p04-acceptance.md)

## Get started

For a first trial, the examples below use **word search only** and leave agent
settings alone. Have Node.js 22.5+ and Git installed first. No model is downloaded
and no engine service is installed by these commands. If the installer prints an
`export PATH=...` instruction, run it before continuing. Use a fresh installation
folder, not an existing memory store; see the warning below before trying both versions.

### Published v0.1.1 (stable snapshot)

This is the published snapshot, not the current development candidate. The snapshot
does not implement `install.sh --dry-run` or the newer `zakera remember` alias.
Use the commands supported by this exact release:

```sh
git clone --branch v0.1.1 https://github.com/Hany-R-Mahmoud/zakera.git zakera-stable
cd zakera-stable
git rev-parse HEAD   # db22672ba7f352cfc305e18b703c3a68c9c29bc1 (published tag)
sh install.sh --yes --no-engine --no-connect
zakera version
mkdir ../zakera-stable-example
git -C ../zakera-stable-example init
cd ../zakera-stable-example
zakera lesson add "Make retried writes idempotent with a request key"
zakera lesson review
zakera search "idempotent"
zakera search "العميل اتخصم منه مرتين لما عدنا المحاولة"
zakera lesson list --status approved
sh ../zakera-stable/install.sh --yes --no-engine --no-connect  # reinstall, keep lessons
sh ../zakera-stable/uninstall.sh      # keeps lessons, settings and backups
```

### Development candidate (main or an explicitly reviewed commit)

This checkout includes newer commands; it has not replaced the published release.
For reproducibility, check `zakera version --build` after installing or updating.

```sh
git clone https://github.com/Hany-R-Mahmoud/zakera.git zakera-candidate
cd zakera-candidate
git rev-parse HEAD
sh install.sh --dry-run --no-engine --no-connect
sh install.sh --yes --no-engine --no-connect
zakera version
zakera version --build
mkdir ../zakera-candidate-example
git -C ../zakera-candidate-example init
cd ../zakera-candidate-example
zakera remember "Make retried writes idempotent with a request key"
zakera review
zakera recall "idempotent"
zakera recall "العميل اتخصم منه مرتين لما عدنا المحاولة"
zakera list
sh ../zakera-candidate/install.sh --yes --no-engine --no-connect  # reinstall, keep lessons
zakera ui             # optional foreground UI; stop with Ctrl-C before continuing
zakera uninstall --dry-run
zakera uninstall      # review the paths, then type yes; keeps lessons
```

The English query should find the approved rule. The Arabic query can return no
match in word-only mode; it does not prove cross-language retrieval. For search by
meaning, follow [Install](#install) to set up the engine and model, then explicitly
set `semantic.enabled` to `true` in your installation's `config.json`: rerunning
the installer without `--no-engine` preserves the earlier `false` setting.
Review requires a terminal and your typed approval. The stable `lesson list`
defaults to proposals, so the example selects approved lessons explicitly.

The examples create separate test projects outside the program checkout. Updating uses the installer from the
release or candidate checkout you intend to install, not both in succession.
Back up the lessons first and preserve the correct version's uninstall instructions.
The two installers share the default local install location; do not mix snapshots
or test against an existing real memory store without a reviewed backup.

Use `zakera uninstall` on the candidate to remove the program and preserve lessons.
The candidate version string can match the published release. `zakera version --build`
prints JSON with `version`, `commit` and `dirty` (`clean`, `dirty`, or `unknown`).
An installed copy records the source state at install time; release archives report
the commit and an unknown dirty state. Missing Git or metadata reports unknown; a
dirty checkout has changes beyond the commit and cannot be reproduced from its SHA alone.
Plain `zakera version` remains the version number. [Manage memory](#manage-memory) · [Removal](#uninstall) ·
[Privacy](#privacy-and-limits) · [Validation results](sprints/results/10-readiness.md) · [Contributing](CONTRIBUTING.md) · [Security](https://github.com/Hany-R-Mahmoud/zakera/security/policy)

The installer targets macOS and Linux. Windows verification is pending.
[What the installer does](#install) ·
[Undo it](#uninstall)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/install-dark.svg">
  <img alt="Terminal: one install command, one question, the agents are connected, and the demo finds English lessons from Arabic questions" src="docs/images/install-light.svg">
</picture>

## Found by meaning

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/meaning-dark.svg">
  <img alt="Default search found 24 of 24 English targets and 23 of 24 Egyptian Arabic targets. Word search found 20 and zero respectively." src="docs/images/meaning-light.svg">
</picture>

A small embedding model on your Mac compares what you ask with what the lessons say. When the model is asleep,
slow or switched off, the same commands answer by matching words. An agent waits about three seconds at most.

With the default search threshold of 0.43, the model found
23 of 24 Egyptian Arabic targets and 24 of 24 English targets among the first three. It returned a lesson
for 3 of 24 unrelated requests and 3 of 9 close distractors. [Measured results](sprints/results/10-summary.md)
include the word-only fallback and threshold simulation.

Use `zakera search "rollback" --explain --json` for the scope, version, match type, rank reason and ID.
Pinning affects session order. Search prioritizes exact errors, then meaning, then words. Explicitly
conflicting numbers, time units, environments and branch names can exclude a result. With a positive threshold,
semantic matches more than 0.10 below the leading ordinary semantic match are omitted.
At the default threshold, if the strongest semantic match scores below 0.53 and the lesson has
no description of what happened, it needs a matching search term. Otherwise Zakera withholds
the semantic results. This can hide a useful short rule phrased in a different language.

## When an agent gets a lesson

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/moments-dark.svg">
  <img alt="When a session starts: the lessons of this project, then the ones for all projects. With your first message: the lessons that match it by meaning. When a tool call fails: the lesson that recorded that exact error line." src="docs/images/moments-light.svg">
</picture>

The default budgets are 6,000 characters at startup and 1,500 for up to three matches per request.
By default Zakera searches on the first message. To search again when the topic changes, set
`lookup.adaptive` to `true` in your config. A greeting can then be followed by a real question.
Only newly matched rules are added, including a new version approved during the session.
Set it back to `false` for first-message lookup. Setting `lookup.first_prompt` to `false` disables both.
Use `zakera recall "topic"` for an explicit lookup or `zakera show ID` for details.
Cursor and Command Code get the first moment only, and the third is for Claude Code
([details per agent](docs/agents.md)).

## Nothing counts until you say yes

Agents may propose lessons. Approval requires a typed answer in a terminal. Review shows the scope,
expiry date and lesson text. If the file changes, review it again. Only proposals can be rejected.
**New approvals stay active by default.** Set `lesson.expiry_days` to a positive integer to count days
from approval, or omit it or use `null` for no deadline. A repeat increases `seen_count` without extending
an existing deadline. Repeating an expired rule sends it back for review. Rejection blocks repeats for
180 days independently of expiry. An overdue proposal stays in review with its date, outside retrieval.
Repeating it cannot clear its expiry or silently accept changes to the original lesson.
A different number, unit, comparison or instruction stays separate. Equivalent Arabic and Western digits
count as the same number within a project.

```bash
zakera lesson add "Prices are stored as whole piastres, never as floating-point pounds" \
  --what "A cart total was off by one piastre."     # you, or an agent, inside the project's folder
zakera lesson review                                # you: yes, no, or later
```

Each lesson is a Markdown file. Older files with explicit dates still work unchanged:

```markdown
---
type: lesson
id: L-price
project: shop
kind: mistake
status: approved
expires: 2027-06-22
---

# Prices are stored as whole piastres, never as floating-point pounds

## What happened
A cart total was off by one piastre.
```

- A lesson belongs to the git repository you are in. `--global` makes it count everywhere.
- `--error "<exact error line>"` brings the lesson back when a tool call fails with that line.
- Secrets and email addresses are replaced with `[REDACTED]` before anything is written.

### Correct a lesson without losing its history

Use `zakera lesson add "Store all prices as integer piastres, including refunds" --project shop --topic billing/prices --supersedes L-price`.
The JSON input to `lesson propose` accepts `topic_key` and `supersedes` too. A topic belongs to one project.
Only an explicit replacement can take over a current topic. A proposal is visible in manual search with a label;
the old decision stays active until you approve the new one. A shortened example after approval:

```markdown
---
type: lesson
id: L-price-v2
project: shop
kind: mistake
status: approved
approved_at: 2026-12-29
topic_key: billing/prices
version: 2
supersedes: L-price
---
# Store all prices as integer piastres, including refunds
```

Use `zakera lesson list --status all --json` for history. Keep the files together. The candidate records newly approved replacement edges in a local integrity ledger so removing or moving an enrolled successor does not revive its predecessor. Older approved records need an explicit trust baseline before this historical guarantee applies.
If the original changes during review, check it and propose the correction again against the current ID.
`pinned` and `review_after` never grant approval or expire a rule.

### Check trust before relying on legacy memory

`zakera integrity` previews legacy records without writing or exposing the rule text: IDs, scope, status, revision and hash only. Existing pre-ledger approved files remain compatible but are labelled legacy_unverified in the preview; do not interpret that as verified integrity. Only after inspecting and agreeing with the owner, use `zakera integrity --baseline` in a terminal and explicitly confirm each record. This is not an install or hook migration. The current ledger uses schema 2; the unreleased experimental schema 1 lacks reliable lifecycle authority and fails closed. Preserve it and inspect recovery manually, rather than deleting or automatically converting it.

New approvals record a fingerprint of the emitted rule, explicit event context and error signature, scope and replacement identity; adding unrelated notes does not alter the approval fingerprint. Changed enrolled content returns to proposed (automatic recall excludes it); a forgotten or archived rule, retired ID, expired approval with a removed/extended deadline, or predecessor suppressed by a recorded replacement cannot silently return from an old ordinary lesson backup. Restored authority changes require explicit re-review; stricter deadlines remain effective. Re-review changed content deliberately; if a replacement edge or scope changed, create a fresh proposal against the current history rather than attempting to inherit authority. The ledger is a consistency mechanism, not an access-control boundary against programs with the same filesystem permissions. Deleting or replacing the entire store and ledger can defeat it.

Approvals, explicit baselines and lifecycle writes now also record an optional schema-2 `location_hash`: a SHA-256 digest of scope and store-relative filename, never the absolute path or plaintext filename. The original binding survives later lifecycle changes and permanent retirement. Changing both the ID and text **in place** is reported as `identity_changed`, not accepted as legacy; its raw replacement links cannot suppress other lessons. Review, baseline and archive/restore cannot grant this changed identity authority. `zakera integrity` reports affected IDs and recovery guidance without printing their rules. Restore the original ID and reviewed contents from a trusted copy. For a fresh proposal instead, first move the suspect file **outside the lesson store** and keep it for inspection, then use `zakera remember` and review normally. Identical wording while the suspect file remains in the store is treated as a duplicate, not a fresh proposal. Merely renaming it inside the store is not recovery. Keep the ledger and its bindings; do not delete entries or bypass protections to remove the warning. Proposal allocation skips filenames already bound to another identity, including missing or retired files.

There is no automatic or bulk enrollment. Existing unbound schema-2 entries and genuine pre-ledger files remain compatible; an explicit approval/baseline or lifecycle write adds a binding to the record it touches. Unbound records cannot detect an in-place ID change retroactively. A rename retaining the ID still uses the existing ID/content checks, but does not move its original filename binding. Renaming a file and changing its ID (including a later ID change at the new filename) can look like an unrelated legacy file and is **not** covered. Keep enrolled filenames stable. The digest avoids storing filenames verbatim, but is not encryption or a guarantee against guessing filenames; keep the ledger private. Older readers do not enforce these optional bindings.

Backup files preserve lessons but not a replacement of the current integrity ledger. Keep the private ledger together with the store in a separate off-disk recovery copy if desired; check its age, integrity, and compatibility before restoration. Never publish the ledger, real lessons or raw agent contexts. Previously delivered host context cannot be retracted.

### Keep or remove old deadlines

`zakera lesson migrate` previews eligible files and separates expired lessons for review. Nothing changes
on install or in a hook. In a terminal, `zakera lesson migrate --apply <id>` asks before removing one active
lesson's deadline, including in an external store. Save the returned `backup_id`. `zakera lesson migrate --undo <backup_id>`
restores the original bytes only if the file still matches. Backups under `~/.zakera/backups/lesson-migration/`
include the original text and path. Keep them private; uninstall with `--purge` removes them even for external lessons.

**Recovery:** Writes use a short exclusive lock in the lessons folder. After a crash, verify that the PID in
`.zakera-write.lock` is no longer writing and stop all writers before removing a stale lock. Unpublished `.tmp`
files are ignored. Back up the entire store before using versions. Older readers do not understand replacement
links: restore a compatible snapshot before downgrading, then run `zakera rebuild`.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/how-it-works-dark.svg">
  <img alt="You approve lessons. Lessons are Markdown files. zakera reads them and answers the hooks of your agents. Behind it are a vector index, a local engine and word search. Agents can propose lessons, which come back to you." src="docs/images/how-it-works-light.svg">
</picture>

| Part | What it is | Where |
| --- | --- | --- |
| Lessons | Markdown files, the source of truth | `~/.zakera/lessons/<project>/` |
| zakera | A Node program with no dependencies | `~/.zakera/app` |
| Engine | `llama-server` with EmbeddingGemma 300M, on a private Unix socket | `~/.zakera/engine` |
| Index | One SQLite file. A cache: it fills itself again after a delete, damage or a new model | `~/.zakera/state` |
| Hooks | One line per event in each agent's own settings | [docs/agents.md](docs/agents.md) |

## Agents

| Agent | Session start | First message | Failed tool call | Tried in |
| --- | :-: | :-: | :-: | --- |
| Claude Code | ● | ● | ● | Daily work |
| Codex | ● | ● | | Daily work |
| Antigravity, Kimi Code, Qwen Code, Hermes, OpenCode, Kilo Code, Amp | ● | ● | | Automated tests |
| Cursor, Command Code | ● | | | Automated tests |
| Grok | on request | on request | | Automated tests |

"Automated tests" means the output shape is tested and the setup comes from a working machine, but not every
agent was tried in long real conversations. If one misbehaves, please open an issue with its version. For any
other agent that can run a command: `zakera connect other`. Report suspected security or privacy vulnerabilities privately via [SECURITY.md](https://github.com/Hany-R-Mahmoud/zakera/security/policy), not as public issues.

## Install

Use the clone above. Preview with
`sh install.sh --dry-run`. Use `sh install.sh --help` for options. The installer shows its plan and asks once.
On macOS it:

1. puts the program in `~/.zakera` and the `zakera` command on your `PATH`;
2. installs what is missing with [Homebrew](https://brew.sh): Node.js 22.5 or newer, and `llama.cpp`. It uses what
   you already have first, including the `llama-server` inside Homebrew's Ollama;
3. downloads the model, 313 MB, and checks its SHA-256. EmbeddingGemma is Google's, under the
   [Gemma Terms of Use](https://ai.google.dev/gemma/terms), which you accept with your answer;
4. starts the engine, now and at every login;
5. connects the agents it finds. Each settings file is copied to `~/.zakera/backups` first, your other hooks stay, and
   a file it cannot read with certainty is left alone.

Two agents then want a word from you: in **Codex** type `/hooks` and trust the zakera hooks; **Hermes** asks the next
time you run `hermes chat`.

Run `sh install.sh` again from the updated clone to upgrade. Keep your lessons outside managed program,
engine and state paths. For a custom location, set `ZAKERA_HOME` to a dedicated absolute path.
OpenCode, Kilo and Amp use the installed launcher even without that variable. An explicit `ZAKERA_BIN`
in the agent environment overrides it. Run `zakera doctor` to check registration and launcher response.
Start a real session in each agent to verify integration and trust settings.

On Linux, install Node.js 22.5 or newer and put `llama-server` on your path first. Use `sh install.sh --yes --no-engine`
for word search only. With the model installed, start the engine with `sh ~/.zakera/engine/start.sh`. The Linux
installer leaves automatic startup to you.

On Windows, run `node bin/zakera.cjs` from the checkout. Set `"semantic": { "enabled": false }` in
`%USERPROFILE%\.zakera\config.json` to use word search. The Windows check covers the CLI and lesson formats.
Engine setup and agent installation still require work on Windows.

| Option | |
| --- | --- |
| `--yes` | Do not ask. Also accepts the Gemma terms |
| `--model <file.gguf>` | Use a model file you already have |
| `--no-connect` | Leave the agents' settings alone |
| `--no-service` | Do not start the engine at login |
| `--no-engine` | Word search only: no model, no engine |

Use `sh install.sh --skills` to opt in to memory skills.

You need about 350 MB of disk.

## Commands

| Command | |
| --- | --- |
| `zakera demo` | Three searches in sample lessons, to see it work |
| `zakera lesson add "<rule>"` | Propose a lesson |
| `zakera lesson review` | Approve or reject what waits for you |
| `zakera lesson list` | See the lessons (`--status all`) |
| `zakera search "<query>"` | Search current approved lessons and labelled proposals. Only current approved lessons reach agents automatically. |
| `zakera connect`, `zakera disconnect` | Add zakera to your agents, or take it out (`--dry-run` shows the changes) |
| `zakera doctor` | Check the installation step by step |
| `zakera exam` | Judge the search with 72 fixed questions |

`zakera help` lists the rest.

### Manage memory

Use the current project, `--project shop` for one project or `--global` for shared lessons. By default, `list` and `review` include shared lessons. For an individual shared lesson, pass `--global`. Search with `recall` includes approved shared lessons even with an explicit project. The older `lesson list` still defaults to proposals.

```sh
zakera remember "Store prices in cents" --project shop --approve
zakera review --project shop
zakera recall "prices" --project shop
zakera list --project shop --status approved --json
zakera show ID --project shop
zakera edit ID "Store prices in whole cents" --project shop
zakera history ID --project shop
zakera lesson revert CURRENT_ID --version 1 --project shop
```

Replace ID with the exact ID from the list. The short commands `show`, `edit` and `history` also work after `lesson`. Edits and reversions propose a new version. Only approval replaces the active one. Without a terminal, `--approve` leaves a new rule pending. Review the redacted preview before typing yes. Approved lessons can reach your agent provider in context.

Use `lesson pin ID` or `lesson unpin ID` to change session priority within a scope. Hide a lesson with `lesson archive ID`. After confirmation, `forget ID` moves an active or archived lesson to trash. Use `list --status deleted` to see trash. One confirmed `lesson restore ID` returns a trashed lesson to the archive. A separate confirmation restores an eligible archived lesson to active use. A competing active topic or past deadline blocks activation.

Only `lesson purge ID` permanently removes a trashed version after confirmation. Earlier versions stay inactive. The derived index is discarded. Exports, backups and context already sent to agents can still contain the rule.

### Review and clean

`zakera clean` and `zakera clean --dry-run` show the same read-only preview. Choose the current
project, `--project shop` or `--global`. Each run examines one scope. The byte count covers the
examined Markdown files outside trash. The preview lists proposals, pending merges, overdue review
dates, missing fields, duplicates, similar wording and possible conflicts. Superseded versions count
as history. Age and proposal frequency never trigger archiving.

```sh
zakera clean --project shop --json
zakera review --due --project shop
zakera review --candidate KEY --project shop
zakera review --candidate KEY --project shop --defer 2030-01-01
zakera review --candidate KEY --project shop --ignore
zakera review --candidate KEY --project shop --merge "Keep audit logs for 45 days."
```

Use the key and one of the choices from the latest preview. Pick a future UTC date to defer.
Ignore hides that candidate until its sources change. Decisions under `state/review` contain only
a date or an ignore marker, keyed by a fingerprint. For an optional weekly preview, run
`zakera clean --project shop --json` from your own scheduler. Keep the output private because it includes rules.

Add `--semantic` to both preview and review for optional comparisons in memory using the local engine.
Semantic similarity alone only supports inspection, deferral or dismissal. When the engine is unavailable,
wording, numbers, negation and topic checks still run. No review scan runs in a conversation hook.

Merging creates a proposal. Review its new key in a terminal to approve or reject it. Both originals
remain active until approval checks every source ID, scope and revision under the store lock. A conflict
requires a fresh preview. The proposed character change estimates active rule text. History stays on disk,
so no disk space is reclaimed. To propose an earlier rule when two originals share a version, use
`zakera lesson revert CURRENT_ID --version 1 --from SOURCE_ID` in the same scope.

### Optional memory skills

Preview and install skills separately from hooks. The installer also accepts `--skills` to opt in.

```sh
zakera connect --skills claude codex --dry-run
zakera connect --skills claude codex
zakera disconnect --skills claude codex
```

The six shared skill names start with `zakera-`. Codex also offers `$zakera-memory-ui` on an explicit skills install.
In Claude Code, invoke skills with `/`, for example
`/zakera-recall`. In Codex, mention them with `$`, for example `$zakera-recall`. The skills use
the same terminal commands as manual memory management. Approval and forgetting still require a
person in a terminal. See the [host paths, scope examples and CLI commands](docs/agents.md#optional-memory-skills).

### Local web UI (optional)

Start a temporary loopback-only UI in Arabic (RTL) or English (LTR) with no external assets or background daemon:

```sh
zakera ui
zakera ui --lang en --project shop --no-open
```

It prints a private `http://127.0.0.1:<port>/#token=...` URL valid until you stop the server. Keep it out of screenshots and logs. Approvals, rejections, forgetting, restoring,
purging, imports, and connection changes stay in the terminal and appear as pending steps until confirmed.
Press `Ctrl+C` or click Close UI to stop only the UI server; the memory engine keeps running.
See [design, security model and rollback](docs/ui.md).

### Transfer and recovery

Use `zakera export ./rules --project shop` with a new directory. Each Markdown file carries the redacted rule, kind, ID and version information. Rejected and trashed lessons, evidence, settings and logs stay behind. Check the rules for private details before sharing. Run `zakera import ./rules --project shop` to preview counts and confirm. Use a flat directory of exported Markdown files. Links are refused. Imported rules become independent proposals with origin information. Duplicate rules are skipped and approval flags from files are ignored.

Check row numbers and reasons in the import preview. A rejected row does not prevent other valid proposals. A write failure stops the batch: check the saved IDs and remaining rows, then retry. Saved proposals are skipped. If an export fails, inspect any leftover directory; never share it or remove its `.pending` marker to force an import.

`zakera backup` saves all lesson files across scopes, including history and trash, under `$ZAKERA_HOME/backups/memory` (default `~/.zakera/backups/memory`). Keep the private directory and its signing key together. Only restore your own backups. Uninstall with `--purge` removes backups inside the installation directory. External lesson stores and exports outside it survive.

`zakera restore BACKUP_ID` replaces all scopes after confirmation. If the store is busy or changed while you were deciding, review the latest lessons and retry. Otherwise Zakera saves a recovery backup before replacing lessons. Keep the printed recovery ID to undo a successful restore. SQLite is rebuilt locally when the engine is available.

If a write fails after lessons changed, Zakera tries to undo each change and reports whether rollback was complete. If rollback was incomplete or the process stopped unexpectedly, preserve the current files and check the backup contents before restoring again. A restore replaces later edits too. Don't choose a backup by its timestamp alone.

### Management JSON

Add `--json` for one non-interactive response. Read `status` for the operation and `lesson_status` for the lesson. Responses include `operation`, `next` and, when available, `scope`, `id` and `version`. Read the status even on exit 0. Examples below show selected fields.

| Example | Exit | Meaning |
|---|---|---|
| `{"status":"success","lesson_status":"approved"}` | 0 | Completed |
| `{"status":"pending","lesson_status":"proposed"}` | 0 | Review needed |
| `{"status":"cancelled"}` | 1 | Person declined at a terminal |
| `{"status":"refused"}` | 2 | Invalid request, missing confirmation or file error |
| `{"status":"conflict"}` | 3 | Target changed or ID ambiguous |
| `{"status":"not_found"}` | 4 | Target missing in this scope |

## Settings

`~/.zakera/config.json`. A missing key means the default, and a change counts from the next call.

```json
{
  "lessons_dir": "~/notes/lessons",
  "project_aliases": { "shop-frontend": "shop" },
  "session": { "total_chars": 6000, "invite": true },
  "lookup": { "first_prompt": true, "adaptive": false, "tool_failure": true, "max_hits": 3, "chars": 1500 },
  "semantic": { "enabled": true, "min_score_auto": 0.46 }
}
```

- `lessons_dir`: keep the lessons elsewhere, for example in a notes vault or a private git repository.
- `project_aliases`: map an absolute project path or a lower-case folder name to a lesson folder. Paths take priority.
  Git worktrees share their main checkout's lessons. Arabic names are preserved.
  The first checkout to use a name keeps the original lesson folder. Another checkout with the same name gets a
  suffix. Zakera stores path hashes in `~/.zakera/projects/`. Keep these records when restoring a backup.
  If two projects already shared a name, set path aliases before opening either one. For example,
  `"project_aliases": { "/Users/me/work/shop": "shop", "/Users/me/demo/shop": "demo-shop" }`.
  Review any mixed lessons manually. To reconnect a moved project or a name that previously lost Arabic letters,
  map its new absolute path to its old lesson folder. Zakera does not move or rewrite existing lessons.
- `session.invite`: the line that tells an agent how to propose a lesson.
- `semantic.min_score_auto`: how sure the model must be before a lesson is added unasked. Raise it if agents get
  lessons that do not fit. Run `zakera exam` after a change.
- `semantic.enabled`: set it to `false` to go back to word search. To stop the engine as well:
  `launchctl bootout gui/$(id -u)/com.zakera.engine`

## Privacy and limits

- zakera sends nothing anywhere. A lesson that an agent receives becomes part of its conversation, so it reaches that
  agent's model provider like the rest of your chat.
- The engine has no network port, only a socket in a folder that only you can open, and it runs with logging off.
  zakera's own logs hold counts and times, never your words.
- A terminal prompt cannot verify identity. You and programs running as you can edit the Markdown files directly.
  Zakera masks common secrets before saving proposals. It can miss secrets and does not clean earlier files
  or direct edits. Remove sensitive text before adding or approving a lesson.
- After 15 idle minutes the model sleeps and needs a second or two to wake, so the first answer after a long pause
  may come from word search.
- The bundled exam found 24 of 24 Egyptian Arabic targets at zero threshold. Simulating the automatic
  threshold of 0.46 kept 20 of 24 targets and returned a lesson for 1 of 24 unrelated requests.
  Session budgets and previously shown lessons also affect what reaches an agent.
- Agents with a single hook get the memory once per session. If such an agent compacts its conversation, the memory
  may be gone until the next session.

## Upgrading from 0.1.0

Run the installer again before using the new uninstaller. It recognises the old launcher, keeps the old program
under `backups/`, and records the installation location in `.zakera-install`. Use a dedicated empty folder for
a new installation. Updates replace the managed `app/` directory, so keep your own files outside it.

For a custom engine socket, install with `--no-service` and set `ZAKERA_ENGINE_SOCKET` to the same absolute path
for both the manual engine and the client. Use a private directory and a free socket name.

## Uninstall

```bash
zakera uninstall --dry-run
zakera uninstall
```

Removal works offline. The installed `sh "$HOME/.zakera/app/uninstall.sh"` uses the same command.
For a custom installation use its launcher or set `ZAKERA_HOME` when running the script. A script piped
to `sh` reads confirmation from the terminal. Stop a manual engine yourself on Linux or with `--no-service`.

Review the paths, then type `yes` or cancel with Enter. Removal disconnects agents and removes the managed
service, program, model and index. Lessons, settings, logs, project aliases and backups stay. External lessons,
Node.js and `llama.cpp` stay too. `--yes` skips the first question. `--purge` always asks separately before
deleting **everything** inside the displayed installation folder, including unrelated files and backups.

Zakera records agent names, settings paths and launcher identity in `state/connections.json` so a change to
`CODEX_HOME` or `CLAUDE_CONFIG_DIR` does not strand hooks. If removal stops, repair the listed file or
restore its matching copy from `backups/`, then repeat the preview. For an older installation without a
record, set the original agent directories first and inspect remaining integrations manually. Never create a marker by hand.
Use `zakera rebuild` for the index. Do not delete `state/`: it also contains review decisions and the connection and skill ownership records. If ownership is uncertain, preserve personal edits and check the reported files before retrying removal.

## Development

Zakera is a standalone distribution of the lesson and search features from the local memory system.
For fixes that affect both, fix and test the local source first, then port the change to Zakera. The installer
and uninstaller belong to Zakera. Publish code and sample lessons only. Local lessons and runtime state stay
on the machine. Use patch releases for fixes that preserve the existing commands and data format.

Development scripts and benchmark archives require a source checkout. `npm test` runs the tests with a small fake engine, so they need no model and no network. `zakera exam` is the check
with the real model. Run `zakera exam exam/holdout.json` for extra phrasings and unrelated shop requests.
`node exam/scale.cjs` adds 1,024 synthetic lessons outside the target project and measures the full exam,
including the cold index. These fixtures are public samples.

The checks workflow runs the full suite on macOS and Linux and a CLI smoke test on Windows. A release tag
matching the package and installer versions publishes the archive and checksum after the checks pass.

The pictures come from [docs/images/build.cjs](docs/images/build.cjs).

## Licence and credits

[MIT](LICENSE). zakera talks to, but does not include, [llama.cpp](https://github.com/ggml-org/llama.cpp) (MIT) and
[EmbeddingGemma](https://ai.google.dev/gemma/docs/embeddinggemma) by Google
([Gemma Terms of Use](https://ai.google.dev/gemma/terms)). The pictures embed letters from IBM Plex Sans Arabic and
JetBrains Mono, both under the [SIL Open Font License](https://openfontlicense.org).
