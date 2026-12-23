# zakera

**Zakera** (ذاكرة, "memory") gives every coding agent on your Mac the same short list of lessons you approved,
and finds the right one by meaning, in Arabic and in English. Everything runs on your machine.

You write a lesson once, for example *"Prices are stored as whole piastres, never as floating-point pounds"*.
From then on Claude Code, Codex, Cursor and the others see it when they start work in that project, and get it
again when a request is about that subject, even if the request says "مجموع السلة بيطلع غلط بقرش" and shares
no word with the lesson.

- **Lessons are Markdown files.** You can read, edit, move and version them. Nothing is hidden in a database.
- **Nothing reaches an agent until you approve it.** Agents may propose lessons; only a person at a terminal
  approves them.
- **Search by meaning, local.** A small embedding model (EmbeddingGemma 300M, 313 MB) runs through
  `llama-server` on a private Unix socket. No network port, no cloud, no API key.
- **Word search is always there.** If the model is asleep, slow, switched off or missing, the same commands
  answer by word search. An agent's turn is never blocked or failed by zakera.
- **One command for every agent.** `zakera hook <event> --runtime=<agent>` prints the memory in the shape
  that agent reads.

> Status: first public version. macOS only. Used daily with Claude Code and Codex; see
> [what was tested](#what-was-tested) for the other agents.

## How it works

```text
 you ──approve──▶  ~/.zakera/lessons/<project>/*.md      (the source of truth)
                          │
                          ▼
                   zakera (Node, no dependencies)
                     ├─ session start: the project's lessons, then the global ones
                     ├─ first message: lessons that match it by meaning
                     └─ failed tool call: the lesson with that exact error line
                          │                         ▲
                          ▼                         │ vectors
        agent hooks (Claude Code, Codex, …)   llama-server + EmbeddingGemma
                                              on ~/.zakera/engine/run/engine.sock
```

The vector index is a cache (`~/.zakera/state/index.sqlite`). It is filled as lessons change and rebuilt on
its own if it is damaged or the model changes. Deleting it loses nothing.

## Requirements

- macOS (the engine is a launchd service; Linux and Windows are not supported yet)
- Node.js 22.5 or newer (zakera uses the built-in `node:sqlite`; there is nothing to `npm install`)
- `llama-server` from [llama.cpp](https://github.com/ggml-org/llama.cpp): `brew install llama.cpp`
- about 350 MB of disk and about 400 MB of memory while the model is awake (it sleeps after 15 idle minutes)

## Install

1. Clone this repository and enter its folder.
2. Run the installer:

   ```bash
   ./install.sh
   ```

   It asks before it installs `llama.cpp` and before it downloads the model. The model is Google's
   EmbeddingGemma under the [Gemma Terms of Use](https://ai.google.dev/gemma/terms); the installer downloads
   it from Hugging Face (`ggml-org/embeddinggemma-300m-qat-q8_0-GGUF`) and checks its SHA-256.
3. Put the command on your `PATH` (add the line to `~/.zshrc`):

   ```bash
   export PATH="$HOME/.zakera/bin:$PATH"
   ```

4. Check it:

   ```bash
   zakera doctor
   ```

Installer options: `--model <file.gguf>` uses a model file you already have, `--accept-gemma-terms` downloads
without asking, `--no-service` skips launchd, `--no-engine` installs word search only.
Run `./install.sh` again to update; your lessons and settings are kept.

## Your first lesson

```bash
cd ~/code/shop
zakera lesson add "Prices are stored as whole piastres, never as floating-point pounds" \
  --what "A cart total was off by one piastre after three items were added." --kind decision
zakera lesson approve L-xxxxxxxx      # the id printed by the line above; asks you to type yes
zakera search "مجموع السلة بيطلع غلط بقرش"
```

- The project is the name of the git repository you are in. `--global` makes a lesson for every project.
- `--error "<exact error line>"` records an error signature: when a tool call fails with that line, the
  lesson is shown right away.
- `zakera lesson list` shows what waits for approval; `zakera lesson reject <id>` turns one down, and the same
  rule is not proposed again.
- Lessons expire after 180 days unless they are seen again (`zakera lesson expire` marks them).
- Secrets and email addresses are replaced with `[REDACTED]` before a lesson is written.

A lesson is a plain file such as `~/.zakera/lessons/shop/2026-12-23-prices-are-stored-as-whole-piastres-1a2b.md`:

```markdown
---
type: lesson
id: L-1a2b3c4d
project: shop
kind: decision
status: approved
confidence: 0.8
created: 2026-12-23
updated: 2026-12-23
expires: 2027-06-21
approved_at: 2026-12-23
seen_count: 1
source: manual
---

# Prices are stored as whole piastres, never as floating-point pounds

## What happened
A cart total was off by one piastre after three items were added.
```

## Connect your agents

```bash
zakera connect claude
```

prints the lines to add to that agent's settings, with your paths filled in. Supported names: `claude`,
`codex`, `cursor`, `antigravity`, `kimi`, `qwen`, `hermes`, `commandcode`, `opencode`, `kilo`, `amp`, `grok`,
and `other` for any agent that can run a command. The full guide is [docs/agents.md](docs/agents.md).

zakera never edits an agent's settings for you: those files are yours, and several agents ask you to trust a
new hook.

### What was tested

| Agent | State |
| --- | --- |
| Claude Code, Codex | Used daily in real sessions |
| Cursor, Antigravity, Kimi, Qwen, Hermes, Command Code, OpenCode, Kilo, Amp, Grok | Output shape covered by tests; hook lines taken from a working setup; not all tried in long real conversations |

If an agent misbehaves, please open an issue with its version and what it printed.

## Commands

| Command | What it does |
| --- | --- |
| `zakera search "<query>" [--project p] [--limit 4] [--json]` | Search approved lessons by meaning (word search when the engine is away) |
| `zakera lesson add\|propose\|list\|approve\|reject\|expire\|status` | Manage lessons |
| `zakera hook <event> --runtime=<agent>` | What the agent hooks call |
| `zakera connect <agent>` | Print the hook lines for one agent |
| `zakera status` | Engine, index and lesson counts as JSON; exit 1 when degraded |
| `zakera doctor` | Check the installation step by step |
| `zakera rebuild` | Drop the vector index and embed every lesson again |
| `zakera exam [exam.json]` | Judge the search with a fixed set of questions |

## Settings

`~/.zakera/config.json`. A missing key means the default.

```json
{
  "lessons_dir": "",
  "project_aliases": { "shop-frontend": "shop" },
  "session": { "total_chars": 6000, "lessons_chars": 4500, "lessons_max": 25 },
  "lookup": { "first_prompt": true, "tool_failure": true, "max_hits": 3, "chars": 1500 },
  "semantic": { "enabled": true, "min_score_auto": 0.45, "min_score_search": 0.4, "timeout_ms": 1500 }
}
```

- `lessons_dir`: keep the lessons somewhere else, for example inside a notes vault or a private git repository.
- `project_aliases`: when a folder is not named like its project. Git worktrees are resolved to their main
  repository on their own.
- `session.*` and `lookup.*`: how much text an agent gets. The defaults cost about 1,500 tokens at session
  start and at most about 400 for the first message.
- `semantic.min_score_auto`: how sure the model must be before a lesson is injected without being asked for.
  Raise it if agents get lessons that do not fit; lower it if they miss lessons. Run `zakera exam` after a change.

Environment variables: `ZAKERA_HOME` (default `~/.zakera`), `ZAKERA_LESSONS`, `ZAKERA_ENGINE_SOCKET`,
`ZAKERA_ENGINE_BIN` (another `llama-server`).

### Switch back to word search

Set this in `~/.zakera/config.json`; it takes effect on the next call, with nothing to restart:

```json
{ "semantic": { "enabled": false } }
```

To stop the engine as well:

```bash
launchctl bootout gui/$(id -u)/com.zakera.engine
```

## The exam

`zakera exam` asks 72 fixed questions about 24 sample lessons (in `exam/`): each lesson once in English and
once in Egyptian Arabic, in other words than the lesson uses, plus 24 requests that should find nothing. It
uses your model and your cut-offs on the sample lessons, never your own lessons. Run it after you change the
model, the prompts or a cut-off: a result under the pass marks means the search got worse.

With EmbeddingGemma 300M (QAT Q8) the bundled exam gives: English 24 of 24, Egyptian Arabic 24 of 24 by manual
search and 20 of 24 injected automatically, and 3 of 24 unrelated requests that still get a lesson.

## Privacy

- No request leaves your machine. The engine listens on a Unix socket inside a folder only your user can open.
- The logs in `~/.zakera/state` hold counts, times and reason codes. They never hold your prompts or lesson text.
- The engine is started with logging off.
- Lessons are stored as you wrote them, after secrets and email addresses are redacted. They are yours to back
  up, sync or keep in a private repository; zakera does not upload them anywhere.

## Limits you should know

- After 15 idle minutes the model sleeps and needs a second or two to wake. A hook waits at most 1.5 seconds,
  so the first lookup after a long pause may be answered by word search.
- The approval gate stops an agent from approving its own proposal through its shell tool (no terminal, no
  approval). It is not a security boundary: any program running as you can edit the lesson files directly.
- Cursor and Command Code get the session block only; their hooks cannot add text for a single message.
- Agents with one hook (`first-turn`) get the memory once per session. After such an agent compacts its own
  conversation, the memory may be gone until the next session.

## Uninstall

```bash
./uninstall.sh
```

removes the engine service, the program, the model and the index, and keeps your lessons and settings.
`./uninstall.sh --purge` removes the lessons too, after asking. Then remove the zakera lines from your
agents' settings.

## Development

```bash
npm test
```

runs the tests with a small fake engine, so they need no model and no network. `zakera exam` is the check
that needs the real model.

## Licence and credits

zakera is under the [MIT licence](LICENSE). It has no runtime dependencies beyond Node.js.

It talks to, but does not include:

- [llama.cpp](https://github.com/ggml-org/llama.cpp) (`llama-server`), MIT licence
- [EmbeddingGemma](https://ai.google.dev/gemma/docs/embeddinggemma), by Google, under the
  [Gemma Terms of Use](https://ai.google.dev/gemma/terms). The model file is downloaded by the installer after
  you accept those terms; it is not part of this repository.
