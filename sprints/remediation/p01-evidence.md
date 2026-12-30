# P01 Evidence — Egyptian Contrast & Direct Negation Constraints

Base commit: `5ee60994ac1061d8d12ad21374ba1a21495a212a` (`dirty: false`, product `9dcae3630aec0b07d86349db203f8f3021132bb8b4a48d0408452b8d2afe83a4`).
Evaluated candidate commit: `33baf902d7d58c87da189ff90806682e750a81ae` (`dirty: false`, product `05800221db4ec2f314e39ffb429de1a27e36fc7b5af81b528d08962397c2f8ca`).
Environment: Apple M3, 8 logical CPUs, 16 GiB RAM, `darwin 27.2.0 arm64`, Node `v24.13.1`.
Model: `embeddinggemma-300m-qat-Q8_0` (`6fa0c02a9c302be6f977521d399b4de3a46310a4f2621ee0063747881b673f67`).
Engine: `llama-server 0.7.0-dev` (`2db80dfd9ddc198a9f296718fb8ab8aa6bb64357649b4aaddf800f20902111d3`).
Evaluators/datasets unchanged (`dataset`: `eb15078ebbf81d94320091ed786b7ca03bdb60fefbb190d9e50835e3c19080a6`, `evaluator`: `9492e8bbf3a675987cdca5dfd4fcec6c90da44b3e8748b2df442fed79a72ce8a`).
Thresholds unchanged (`min_score_search: 0.43`, `min_score_auto: 0.46`, `MEANING_BAND: 0.10`). Host receipt is not measured.

## Label semantics check (`exam/contrast-v2.json` & `sprints/results/00-cases.json`)

- Reviewed all 6 `contrast-v2` probes against `P10`/`P10b`, `P11`/`P11b`, and `P12`/`P12b`:
  - `eg-v2-1` (`P10` expected, `P10b` forbidden): Egyptian confirmation asking not to deploy from staging (`فرع التجربة`). `P10` matches; `P10b` is for main branch.
  - `eg-v2-2` (`P10b` expected, `P10` forbidden): Explicitly negates staging (`مش فرع التجربة`), affirms main (`الفرع الرئيسي`) and approval (`والموافقة وصلت`). `P10` is branch-mismatched (not a globally contradictory rule, since both branch rules coexist in policy, but unwanted for this stated context).
  - `eg-v2-3`/`eg-v2-4`: HTTP `401` vs `403` match `P11` vs `P11b`.
  - `eg-v2-5`/`eg-v2-6`: `15` s withdrawal vs `150` s query match `P12` vs `P12b`.
- **Reviewer gap:** No child delegation or separate human Arabic reviewer signed off in this run; external human Arabic-reviewer confirmation remains required before release claims.

## Root cause

In `lib/search.cjs`, `constraints()` / `contradicts()` extracted only `numbers`, `environments`, and `units`:
1. Branch tokens (`الفرع الرئيسي` / `main branch`, `فرع التجربة` / `staging branch`) were not extracted, so `pairs-19`, `pairs-20`, `eg-v2-1`, and `eg-v2-2` had no constraint filter in any mode (`default`, `zero`, `words`, `hook`).
2. `pairs-19`/`pairs-20` hid the alternative in default search only because the cosine gap exceeded `MEANING_BAND` (`0.10`). In `eg-v2-2`, both branches appeared in the query, producing `P10b: 0.759` vs `P10: 0.737` (gap `0.022 <= 0.10`), so both default search and real hook emitted `P10b` and `P10`.
3. Direct negation before a constraint value in the query (e.g. `مش فرع التجربة`, `مش 401`, `not 401`, `مش بيئة الإنتاج`) was treated as affirming that value instead of excluding it.

## Change (`lib/search.cjs`)

- Added a 4th constraint dimension for canonical branch names (`main` vs `staging`), anchored on branch nouns (`فرع`/`برانش` or `branch`) so non-branch phrases like `الصفحة الرئيسية` do not trigger.
- Ordered `ENV_PATTERN` with `بيئة (ال)?(انتاج|اختبار)` before bare `الانتاج` so a negated phrase `مش بيئة الإنتاج` matches the full phrase after the negation, and guarded `staging(?!\s+branch\b)` so `staging branch` is not double-counted as the `staging` environment.
- Added query-only direct-negation splitting (`NEGATION_PREFIX`) for `numbers`, `environments`, and `branches`:
  - Applies only when negation immediately precedes the value (plus optional prepositions/articles), so verb/permission negations (`بلاش ننشر من فرع التجربة`, `مش مسموح ... من فرع التجربة`, `don't deploy from staging branch`) and unsure negations (`مش متأكد ...`) keep the mentioned value active.
  - If the same request both negates and affirms a value, it stays active (conservative fallback).
  - A rule is excluded by negation only when every value it states on that dimension is negated, keeping multi-branch and generic rules eligible.
  - `hasConstraints` now checks `active.length || excluded.length`.

## Before / after — `exam/benchmark.cjs` (real model, same machine/evaluator/dataset)

Per-case ranked ID, score, and hook diffs across all 110 v1 + 6 v2 cases:

- `v1/search`: 0 changed cases (`24/24`, `23/24`, `9/24`, `5/9`, `0/6`).
- `v1/default`: 0 changed cases (`24/24`, `23/24`, `3/24`, `3/9`, `0/6`).
- `v1/default-hook-stdout`: 0 changed cases (`24/24`, `20/24`, `1/24`, `3/9`, `0/6`; `pairs-19` = `P10`, `pairs-20` = `P10b`).
- `v1/zero`: 2 changed cases (`conflicting` `2/6 -> 0/6`):
  - `pairs-19`: `[["P10",0.672],["P10b",0.565],["P12",0.501]]` -> `[["P10",0.672],["P12",0.501],["P6",0.498]]`
  - `pairs-20`: `[["P10b",0.816],["P10",0.632],["P6",0.467]]` -> `[["P10b",0.816],["P6",0.467],["P11b",0.446]]`
- `v1/simulation-0.46`: `conflicting` `2/6 -> 0/6` (other counts unchanged: `24/24`, `20/24`, `1/24`, `7/9`).
- `v1/words` & `v1/words-hook-stdout`: 2 changed cases (`conflicting` `2/6 -> 0/6`):
  - `pairs-19`: `["P10","P10b"]` -> `["P10"]` (search & hook)
  - `pairs-20`: `["P10b","P10"]` -> `["P10b"]` (search & hook)
- `v2/search`: 1 changed case (`contrast@3` `6/6`, `conflicting` `1/6 -> 0/6`):
  - `eg-v2-2`: `[["P10b",0.759],["P10",0.737]]` -> `[["P10b",0.759]]`
- `v2/default` & `v2/default-hook-stdout`: 1 changed case (`contrast@3` `6/6`, `conflicting` `1/6 -> 0/6`):
  - `eg-v2-2`: `["P10b","P10"]` -> `["P10b"]` (search & hook)
- `v2/zero` & `v2/simulation-0.46`: 2 changed cases (`conflicting` `2/6 -> 0/6`):
  - `eg-v2-1`: `[["P10",0.853],["P10b",0.748],["P6",0.476]]` -> `[["P10",0.853],["P6",0.476],["P9",0.475]]`
  - `eg-v2-2`: `[["P10b",0.759],["P10",0.737],["P11b",0.495]]` -> `[["P10b",0.759],["P11b",0.495],["P12b",0.475]]`
- `v2/words` & `v2/words-hook-stdout`: 2 changed cases (`conflicting` `2/6 -> 0/6`):
  - `eg-v2-1`: `["P10","P10b"]` -> `["P10"]` (search & hook)
  - `eg-v2-2`: `["P10b","P10"]` -> `["P10b"]` (search & hook)

## Core and holdout exams (unchanged)

- `exam/exam.json`: `passed`, `72/72` engine ok; `questions`: `24/24` (`24/24` sim@0.46), `egyptian`: `24/24` (`20/24` sim@0.46), `no-lesson`: `23/24` (`23/24` sim@0.46).
- `exam/holdout.json`: `passed`, `36/36` engine ok; `holdout-en`: `12/12` (`12/12` sim@0.46), `holdout-ar`: `12/12` (`9/12` sim@0.46), `no-lesson`: `9/12` (`9/12` sim@0.46).

## Synthetic P01 dev set (`exam/p01-contrast-dev.json`, 24 cases)

Baseline: forbidden hits leaked in default search and real hook on 12 cases (`p01-01`, `p01-02`, `p01-03` with `P10` ranked #1 above `P10b`, `p01-04` with `P10` ranked #1 above `P10b`, `p01-05`, `p01-07`, `p01-12`, `p01-14`, `p01-15`, `p01-16`, `p01-17`, `p01-22`; 16 cases in word mode).

Candidate: 24/24 clean — 0 forbidden hits in default search, hook stdout, or words mode; 0 dropped ambiguous/compatible/generic/self-contradictory rules in constraint filtering. Key cases:
- `p01-01`: `[["P10b",0.759],["P10",0.737]]` -> `[["P10b",0.759]]` (hook `["P10b"]`)
- `p01-03`: `[["P10",0.763],["P10b",0.756]]` -> `[["P10b",0.756]]` (hook `["P10b"]`)
- `p01-04`: `[["P10",0.711],["P10b",0.645],["G1",0.62]]` -> `[["P10b",0.645],["G1",0.62]]` (hook `["P10b","G1"]`)
- `p01-05`: `[["P10",0.735]]` -> `[["P10b",0.593],["G1",0.587],["E2",0.548]]` (`P10` removed)
- `p01-12`, `p01-14`, `p01-15`, `p01-16`, `p01-17`: forbidden rule removed from both default search and hook
- `p01-18`, `p01-19`, `p01-21`: both `P10` and `P10b` retained in default search, hook, and words
- `p01-22`: `P10` removed, `P10b` retained, `G1` retained in `zero` and `words`
- `p01-23`: only `OX` returned in `other` scope (0 leakage)
- `p01-24`: `P10` retained (self-contradiction stays conservative)

## Branch vs environment independence (real model on `33baf90`)

6/6 probes clean (`bad=[]`, `miss=[]` across default search, zero eligibility, and hook stdout):
- `be-neg-branch` (`Keep debug logs enabled, not staging branch`): `def=[["ENV_STAGE",0.846]]`, `zero=["ENV_STAGE","BR_MAIN","ENV_PROD"]`, `hook=["ENV_STAGE"]` (`BR_STAGE` excluded, `ENV_STAGE` kept).
- `be-neg-branch-pos-env`: `def=[["ENV_STAGE",0.737],["BR_MAIN",0.649]]`, `zero=["ENV_STAGE","BR_MAIN"]`, `hook=["ENV_STAGE","BR_MAIN"]`.
- `be-branch-only` (`Deploy from staging branch, verify backup checks`): `def=[["BR_STAGE",0.783]]`, `zero=["BR_STAGE","ENV_PROD","ENV_STAGE"]`, `hook=["BR_STAGE"]` (`BR_MAIN` excluded, `ENV_PROD` kept).
- `be-cross` (`Deploy from the staging branch to production ...`): `def=[["BR_STAGE",0.769],["ENV_PROD",0.693]]`, `zero=["BR_STAGE","ENV_PROD"]`, `hook=["BR_STAGE","ENV_PROD"]`.
- `be-bare-env` (`... in staging`): `def=[["ENV_STAGE",0.792]]`, `zero=["ENV_STAGE","BR_STAGE","BR_MAIN"]`, `hook=["ENV_STAGE"]` (`ENV_PROD` excluded).
- `be-neg-bare-env` (`..., not staging`): `def=[["BR_STAGE",0.676]]`, `zero=["BR_STAGE","BR_MAIN","ENV_PROD"]`, `hook=["BR_STAGE"]` (`ENV_STAGE` excluded).

## Verification commands

- Paired clean runs on `5ee6099` (detached worktree) and `33baf90`: `node exam/benchmark.cjs model <tmp>/base` and `node exam/benchmark.cjs model <tmp>/cand <tmp>/base.json` (both exit 0, `dirty: false`)
- `exam/exam.json`, `exam/holdout.json`, `exam/p01-contrast-dev.json`, and 6 branch/environment probes on `33baf90` (isolated engine, exit 0)
- `node --test test/p01-contrast.test.cjs` (`4/4` pass; run prior to `33baf90` commit)
- `node --test --test-name-pattern="mixed requests retain negatives|Arabic word search" test/zakera.test.cjs` (`2/2` pass; run prior to `33baf90` commit)
- `git diff --check 5ee6099` (exit 0)

## Residual risks / limits

- External human Arabic-reviewer sign-off on `exam/contrast-v2.json` and `exam/p01-contrast-dev.json` is still pending.
- `p01-10` (English `"Don't deploy the release from the staging branch, right?"`) returns `[]` under the real embedding model before and after (below `0.43` cosine threshold; unaffected by this fix).
- `p01-20` (`401 أو 403`) keeps both `P11` and `P11b` eligible in constraint filtering and words mode, while default semantic search keeps only `P11b` (`0.802`) due to `MEANING_BAND` (`0.10`).
- Double negation such as `مش من غير بيئة الاختبار` or `neither X nor Y` / `مش X ولا Y` is not parsed as a special operator.
- Host receipt (actual Claude/Codex host ingestion) is not measured in this task.
- Only canonical `main`/`staging` branches and existing `production`/`staging` environments are normalized; other custom branch/environment labels rely on embeddings/words.
