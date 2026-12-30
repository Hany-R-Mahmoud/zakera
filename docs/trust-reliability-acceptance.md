# Trust & reliability — candidate acceptance checklist

This records gates, not a completed release or actual user data migration. Baseline main: e527f4c8f7767e479780c6765b399d4f90a55098. Published tag remains v0.1.1 at db22672ba7f352cfc305e18b703c3a68c9c29bc1. Record exact candidate head and artifact digest during verification.

| Gate | Evidence required |
| --- | --- |
| T01 | In an isolated home, run every documented stable and candidate command for its exact source version. Use an isolated test project, no existing user settings/lessons. Verify uninstall leaves lessons, explicit purge not run. |
| T02 | Complete rule or nothing: 230/750/1500 budgets, multilingual and negative qualifier tails, no seen/use counts for omitted rules. |
| T03 | Concurrent process union, bounded timeout, stale lock recovery, reset, crash/kill and actual Windows atomic replacement where available. Delivery is not host receipt. |
| T04 | Newly approved integrity fingerprints, altered rule and scope suppression, durable predecessor edge, retired ID, stale backup restore/import; migration preview only on real data until owner decides. Missing ledger or complete same-user store replacement is not a security boundary. |
| T05 | Frozen independent bilingual holdout, human-reviewed labels, no reusing development examples; metrics below. |
| T06 | Codex actual host first; T3 only if authorized and available, static Claude-compatible evidence only. See docs/agents.md. No real host claims from fixtures. |
| T07 | Doctor shows mode and latency/index health; legacy trust and backup location/age, no automated remediation, optional off-disk recovery copy. Benchmark cold/warm CPU, RSS, disk, token estimates on synthetic profiles; label unmeasured quantities. |
| T08 | Exact head baseline and new tests, package fixture, manifest digest, Linux, macOS, Windows boundaries, independent review and review of merged code. No tag movement or release without a later approval. |

## T05 independent retrieval evaluation

Use `exam/exam.json`, `exam/holdout.json`, existing P04 acceptance and baseline results as recorded historical development evidence, not an independent fresh holdout. Existing English 24/24 and Egyptian Arabic 23/24 manual hit@3, and the prior hook baseline of at least 20/24 (where comparable), remain comparison points. Current 3/24 unrelated and 3/9 near false-positive candidates are historical results. Do not lower Arabic recall to achieve a better near-case statistic.

Before running a new candidate comparison, an independent bilingual reviewer must select and label fresh examples that were not used during tuning, including Egyptian/English, equivalent cross-language, related distractors and unrelated prompts, bare rules, current/superseded examples and explicit negative qualifiers. Record accepted target IDs, no-target cases, reviewer, dataset revision and SHA-256. Freeze the holdout and thresholds before evaluating exact baseline and candidate with matching configuration, model/index state, synthetic store and query timing; never tune using the held-out labels.

Report hit@3, exact false-positive counts, abstentions, and missing targets separately for each language and category; report manual and automatic hook separately. Require no regression of comparable baseline recall and document confidence bounds / sample sizes. A near false-positive target such as <=1/9 is an evaluation goal, not permission to sacrifice recall. Avoid counting dev contrast queries as independent. If labels, model, host, or comparable dataset are unavailable, mark this gate unverified rather than claiming improvement. No search threshold or model changes are proposed by this gate alone.

## Execution boundaries

No live user memory, active workspace, raw agent prompt, account or model session is modified. GitHub Actions checks may not execute when a connector creates a commit; only actual job logs or independently run commands qualify as evidence. Existing checks cover npm test on Linux/macOS and portable-only tests on Windows; actual host delivery, installation/service recovery, and Windows marker behavior require independent proof. A draft PR may contain unverified code but must not be represented as accepted or merged until independent review and agreed gates are resolved.

Backup manifest existence or recency is not proof of backup authenticity or restoration. The optional off-disk copy is explicit user-controlled; no default path change. A restored old ordinary snapshot must not bring back an enrolled suppressed or retired rule. Test rollback against synthetic stores only.
