# Zakera Local UI (`zakera ui`)

Optional loopback-only web interface for browsing and reviewing local Zakera lessons in Arabic (RTL) and English (LTR).

## Architecture decision

No new runtime framework, bundler, or npm dependency is introduced. The UI uses Node's built-in `node:http` module (`lib/ui.cjs`) and static assets (`ui/index.html`, `ui/styles.css`, `ui/app.js`) using system fonts only.

- Zero external network requests, CDNs, fonts, or analytics.
- Zero build step: files in `ui/` are copied directly by `install.sh` and included in release archives.
- Zero change to CLI requirements or hook behavior.

## Navigation and layout

Five sections, opening directly on **Library** (no stats dashboard first):

1. **Library (`مكتبة الدروس`)**: scope picker (`project` / `global`), include-global toggle, Arabic/English search, status/kind/pinned filters, empty state ("Add your first lesson" with a clear local synthetic example), manual add form with live redaction preview, and lesson details pane (source, match reason, evidence, dates, explicit language only, version history, version diff, edit/revert/pin/archive proposals).
2. **Review Inbox (`صندوق المراجعة`)**: read-only S07 candidates (`proposal`, `merge`, `due`, `duplicate`, `conflict`, `similar`, `incomplete`, plus opt-in `semantic` scan button). Supports defer, ignore, draft merge proposals (preserving drafts on version conflict), and Terminal confirmation steps for approve/reject.
3. **Memory Health (`صحة الذاكرة`)**: read-only config/model/socket/index checks (`state/index.sqlite` opened `readOnly`), explicit ping button for the local engine (never writes the index), lesson status counts, and S07 issues for the active scope.
4. **Connected Tools (`الأدوات المتصلة`)** shows hook registration and optional skill ownership separately. Codex can discover the optional `$zakera-memory-ui` launcher. Keep the printed session URL private.
5. **Settings & Data (`الإعدادات والبيانات`)**: read-only effective config summary (`~`-shortened paths), local backup listing, safe new backup creation, export/import/restore previews with Terminal commands, and local privacy note.

## Security model

- The printed URL remains usable until shutdown. Terminal scrollback and the browser opener may expose it. Use `--no-open` to skip the opener; reopen the original private link if the browser fails to start or a reload loses authentication.
- Unsafe or ambiguous lesson IDs cannot produce copyable commands. Review the Markdown ID and scope manually. A busy store returns HTTP 409; retry after the other writer finishes. Drafts stay in the open page, not on disk.
- The inbox shows overdue proposals without reactivating them. Its rejection command opens `zakera review --candidate KEY` for that revision. Type `no` to reject or press Enter to cancel. The legacy CLI `zakera lesson reject ID` still works without a terminal for compatibility. It does not have this preview or confirmation. Rejection blocks repeats for 180 days.
- **On-demand loopback only**: binds strictly to `127.0.0.1` on an ephemeral port (`0`) by default. Closing the server (`Ctrl+C`, `SIGTERM`, or UI close button) stops only the UI server, never the embedding engine.
- **Session authentication**: generates a random 32-byte token per run and prints `http://127.0.0.1:<port>/#token=<token>`. The fragment is never sent over HTTP or `Referer`. The client strips it from the address bar via `history.replaceState` and sends `X-Zakera-Token` on every `/api/*` request (verified with `crypto.timingSafeEqual`).
- **Host, Origin, and Fetch guards**: rejects mismatched `Host` headers on all routes (DNS rebinding protection), checks `Sec-Fetch-Site` when sent, and requires exact `Origin` match on `POST` requests.
- **Strict CSP and untrusted text**: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`. All lesson content is rendered via DOM text nodes (`textContent`), never `innerHTML`.
- **No free-form file paths**: APIs accept only validated scopes, lesson IDs, candidate keys, and backup UUIDs.
- **Human confirmation stays in Terminal**: no HTTP endpoint exists for `approve`, `reject`, `forget`, `restore`, `purge`, `import`, `restore backup`, or agent `connect`/`disconnect`. Those actions display scope, impact, exact Terminal command, and a `Pending confirmation` entry that re-reads engine state and version on return (handling confirmed, still pending/cancelled, rejected, conflict, and offline states without retrying writes).

## Rollback

Remove the `ui` command entry in `bin/zakera.cjs`, remove `lib/ui.cjs` and `ui/`, and drop `ui` from `install.sh` and `.github/workflows/checks.yml`. Existing lesson files, backups, settings, and CLI commands are unaffected.
