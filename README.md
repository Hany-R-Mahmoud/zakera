<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.svg">
  <img alt="zakera: approved lessons for every coding agent, found by meaning, all on your Mac" src="docs/images/hero-light.svg">
</picture>

Your coding agent makes a mistake, you correct it, and next week another agent makes it again. **Zakera**
(ذاكرة, "memory") keeps the lesson. You approve it once, and Claude Code, Codex, Cursor and nine other agents get
it when it matters, even when the question is in Arabic and the lesson is in English.

```bash
curl -fsSL https://raw.githubusercontent.com/Hany-R-Mahmoud/zakera/v0.1.1/install.sh | sh
```

The release installer supports macOS and Linux. Windows can run the command-line word search from a checkout.
[What the installer does](#install) ·
[Undo it](#uninstall)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/install-dark.svg">
  <img alt="Terminal: one install command, one question, the agents are connected, and the demo finds English lessons from Arabic questions" src="docs/images/install-light.svg">
</picture>

## Found by meaning

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/meaning-dark.svg">
  <img alt="A question in Egyptian Arabic finds a lesson written in English. Matching words finds the right lesson for 20 of 24 English questions and 0 of 24 Egyptian Arabic ones; search by meaning finds 24 of 24 in both." src="docs/images/meaning-light.svg">
</picture>

A small embedding model on your Mac compares what you ask with what the lessons say. When the model is asleep,
slow or switched off, the same commands answer by matching words. An agent waits about three seconds at most.

## When an agent gets a lesson

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/moments-dark.svg">
  <img alt="When a session starts: the lessons of this project, then the ones for all projects. With your first message: the lessons that match it by meaning. When a tool call fails: the lesson that recorded that exact error line." src="docs/images/moments-light.svg">
</picture>

It costs little: about 1,500 tokens at the start of a session at most, and about 400 for the first message.
Cursor and Command Code get the first moment only, and the third is for Claude Code
([details per agent](docs/agents.md)).

## Nothing counts until you say yes

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/lesson-dark.svg">
  <img alt="A lesson is proposed by you or an agent. If you say yes it is approved and used in every agent for 180 days, and 180 days more each time it is learned again. If you say no it is rejected and not proposed again." src="docs/images/lesson-light.svg">
</picture>

Agents may propose lessons. They cannot approve them: approval asks for a typed answer in a terminal.

```bash
zakera lesson add "Prices are stored as whole piastres, never as floating-point pounds" \
  --what "A cart total was off by one piastre."     # you, or an agent, inside the project's folder
zakera lesson review                                # you: yes, no, or later
```

Each lesson is a Markdown file you can read, edit, move and keep in git:

```markdown
---
type: lesson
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
other agent that can run a command: `zakera connect other`.

## Install

The command at the top is for a published release. It downloads the matching archive and checks its SHA-256
before extracting it. The installer shows its whole plan and asks once. On macOS it:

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

Prefer to read before you run? Clone the repository and run `./install.sh`; it is the same script. Run it again to
update. Your lessons and settings are never overwritten.

On Linux, install Node.js 22.5 or newer and put `llama-server` on your path first. Use `./install.sh --yes --no-engine`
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

With the one-line command, options go after `sh -s --`, for example `… | sh -s -- --no-engine`.

You need about 350 MB of disk.

## Commands

| Command | |
| --- | --- |
| `zakera demo` | Three searches in sample lessons, to see it work |
| `zakera lesson add "<rule>"` | Propose a lesson |
| `zakera lesson review` | Approve or reject what waits for you |
| `zakera lesson list` | See the lessons (`--status all`) |
| `zakera search "<query>"` | Search the approved lessons |
| `zakera connect`, `zakera disconnect` | Add zakera to your agents, or take it out (`--dry-run` shows the changes) |
| `zakera doctor` | Check the installation step by step |
| `zakera exam` | Judge the search with 72 fixed questions |

`zakera help` lists the rest.

## Settings

`~/.zakera/config.json`. A missing key means the default, and a change counts from the next call.

```json
{
  "lessons_dir": "~/notes/lessons",
  "project_aliases": { "shop-frontend": "shop" },
  "session": { "total_chars": 6000, "invite": true },
  "lookup": { "first_prompt": true, "tool_failure": true, "max_hits": 3 },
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
- The approval question keeps an agent from approving its own proposal. It is not a security boundary: any program
  that runs as you can edit the files.
- After 15 idle minutes the model sleeps and needs a second or two to wake, so the first answer after a long pause
  may come from word search.
- In the bundled exam, 1 of 24 unrelated requests still gets a lesson, and 20 of the 24 Egyptian Arabic questions pass the
  stricter cut-off for lessons added unasked. The 24 are for a search you run yourself.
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
curl -fsSL https://raw.githubusercontent.com/Hany-R-Mahmoud/zakera/v0.1.1/uninstall.sh | sh
```

This takes zakera out of your agents' settings and removes the engine, the program, the model and the index. Your
lessons, settings and backups stay in `~/.zakera`. From a clone, `./uninstall.sh --purge` deletes those too, after
asking. Node.js and `llama.cpp` stay installed.

## Development

Zakera is a standalone distribution of the lesson and search features from the local memory system.
For fixes that affect both, fix and test the local source first, then port the change to Zakera. The installer
and uninstaller belong to Zakera. Publish code and sample lessons only. Local lessons and runtime state stay
on the machine. Use patch releases for fixes that preserve the existing commands and data format.

`npm test` runs the tests with a small fake engine, so they need no model and no network. `zakera exam` is the check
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
