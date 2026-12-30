# Sprint 00 archive, v1

From the repository root run `node exam/benchmarks/v1/recount.cjs`. No model, installation, network or personal
store is used. Keep the [original inputs and runner](../../../sprints/results/00-baseline.md) alongside the
tracked exam files at the reference in [manifest.json](manifest.json). Use a checkout with LF line endings.
The manifest pins the scoring script and inputs, including the compact results. Never overwrite it to pass a check.

`base-N` and `holdout-N` refer to one-based item numbers. `pairs-N` expands each case in order (question,
then contrast or distractor). `scope-N` follows shop then other, seven prompts each. `hooks-N` uses a start
and the last five prompts per project. The archived tuples contain ranked IDs then milliseconds, with an extra
size for hooks. Input hashes bind each position to a query. The original tuples contain no query identifiers,
so their order comes from the pinned runner. Scope checks **only** count out-of-scope hits; hook targets
describe relevant context, not a request to repeat lessons. Holdout is mapped but not scored.

The six rows correspond to Zakera model/words, AgentMemory text/hybrid and Engram default/all. `questions`,
`egyptian`, `msa`, `en` (English to Arabic), `mixed` and `contrast` count top-three hits; `first` and
`conflicting` count the correct first and any conflicting result in the six contrast questions. `near` and
`no-lesson` count any return on negative queries. See [B2](../../../sprints/benchmark.md) for denominators.
The 0.46 simulation is reported separately in Sprint 00; the archive cannot reconstruct it or model answers.
