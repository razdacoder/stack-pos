# Review, feat/shared-types-ts-rust, 2026-12-21

**Reviewed by**: Claude Sonnet 5.5 (author: Claude Opus 5.5)
**Scope**: 157 files, branch feat/shared-types-ts-rust vs 0da5984 (feature 3 commits only, spec 0002)
**Verdict**: Approve with nits

## Summary
The change makes Zod the one source for every type that crosses between TypeScript and Rust. A script turns the Zod contracts into JSON Schema, a typify based tool turns that into Rust, and shared JSON fixtures keep the hand written value objects (Money, IDs, Timestamp, codes) in step on both sides. I ran `cargo test --workspace`, `cargo clippy --all-targets -D warnings`, `cargo fmt --check`, Prettier, the core and till Vitest suites, the node script tests and `pnpm check:contracts`. All pass. I found no blockers and no majors. The headline issues are small: worker error messages echo caller input with no limit, the worker has no JSON fallback for unmatched routes, and a few checks (compat gate, oxlint ban, codegen self tests) are weaker than the spec describes.

## Minor
### 🟡 Worker error messages echo caller input with no length limit, `crates/worker/src/job_header.rs:64` (also `:59`, `:70`, `crates/pos-types/src/value_error.rs:8`)
**Problem**: `parse_header` formats the serde error straight into the message. The value object errors (`InvalidId`, `InvalidCode`, `InvalidTimestamp`) carry the whole bad string, and the mismatch message prints the header `jobType`. A header whose `jobType` or `jobId` is close to 1 MiB comes back as a response of about the same size. The path `job_type` is echoed too (`lib.rs:46`).
**Why it matters**: Nest will log or store these messages, so one bad job can write a megabyte per retry. It is the same issue /check verify already found, and it is reachable through three separate messages, not one.
**Suggested fix**: Cut the echoed value to a small cap (for example 64 characters with an ellipsis) in one place, either in `ValueError` formatting or in `ApiError::new`. Add a test with an oversized `jobType` and assert the response stays small.

### 🟡 Unmatched routes and wrong methods return a non JSON body, `crates/worker/src/lib.rs:92`
**Problem**: The router has no `.fallback` or `.method_not_allowed_fallback`. A request to an unknown path, or `GET /v1/run/x`, gets axum's empty default response, not the generated `ErrorResponse`. The shed layer error is covered, these two are not.
**Why it matters**: AC-11 says every error body is built from `ErrorResponse`, and AGENTS.md asks for one JSON error shape per service. Nest's client cannot parse these.
**Suggested fix**: Add both fallbacks returning an `ApiError` (404 `not_found`, 405 `method_not_allowed`) and a test for each. This is older behaviour, but the feature now claims the rule.

### 🟡 No timeout while waiting for the header line, `crates/worker/src/job_header.rs:30`
**Problem**: `read_first_line` waits on `body.frame()` forever. A client that opens a request and never sends a newline holds a concurrency permit.
**Why it matters**: The worker is capped by `max_concurrency`, so a few stuck requests block real jobs. Only an authenticated caller can do it, so the risk is low, but it is new code on a path that was a stub before.
**Suggested fix**: Wrap the header read in `tokio::time::timeout` (a few seconds) and return a 408 or 400 in the shared error shape.

### 🟡 Compat gate can pass silently when git fails, `scripts/check-contract-compat.mjs:23`
**Problem**: `readAt` returns `{}` for any git failure, not only for a file that is missing at the baseline. A shallow clone, a bad ref or a git error therefore compares against an empty document and reports "no breaking changes". The tag search at `:37` has the same effect when the newest tag predates the contracts file: its version reads as 0, it is chosen, and nothing is compared.
**Why it matters**: The gate exists to stop breaking a till one version behind. A false green is worse than a failure.
**Suggested fix**: Separate "path does not exist at that ref" (`git cat-file -e`) from other errors, and exit 1 on the latter. When a tag has no contracts file, skip to the next tag or print a clear notice.

### 🟡 oxlint ban on `invoke` is easy to step around, `.oxlintrc.json:95`
**Problem**: The rule lists only the named import `invoke` from `@tauri-apps/api/core`. `import * as core from '@tauri-apps/api/core'`, `import { invoke } from '@tauri-apps/api'` and `window.__TAURI_INTERNALS__.invoke` are not caught.
**Why it matters**: AC-12 promises the webview calls commands only through `callCommand`. Today it holds by convention.
**Suggested fix**: Ban the whole module (`patterns` with `@tauri-apps/api/core` and `@tauri-apps/api`) outside `commands.ts`, and add a `no-restricted-globals` or syntax rule for `__TAURI`.

### 🟡 Codegen self tests only match strings, `crates/pos-types-codegen/tests/generate.rs:36`
**Problem**: The spec says the self test compiles and round trips the generated output for an inline schema with an open enum, a tagged union and a replacement. The test only checks `contains(...)` on the text, with `||` fallbacks for typify's spacing. The real contracts have no open enum, so the generated `open_enum!` calls and the open enum dispatch arm are never compiled in production code.
**Why it matters**: A change in typify output, or an open enum variant that collides with `Other` or with another variant after `pascal()`, would first fail when feature 9 registers a real open enum.
**Suggested fix**: Write the generated text to a temp crate (or a `trybuild` style test) and compile and round trip it. At minimum, add a codegen test that rejects colliding variant names after PascalCase.

### 🟡 Generated structs lack `PartialEq`, `crates/pos-types-codegen/src/lib.rs:80`
**Problem**: `with_replacement(id, path, std::iter::empty())` tells typify the hand written types implement nothing, so every struct that holds one (`ErrorBody`, `JobHeader`, `SyncEnvelope`, `ErrorResponse`) gets only `Clone, Debug`. The spec asked for `PartialEq` on every type. All the value objects do implement `PartialEq`, `Eq` and `Hash`.
**Why it matters**: Tests and later features cannot compare these types, which pushes people to compare fields or JSON. I judge the reported deviation as avoidable, not a real limit.
**Suggested fix**: Pass the impls the value objects really have (`TypeSpaceImpl::PartialEq`, `Eq`, `Hash`, `Ord`, `Display` where true) as the third argument. Then add a compile check so a value object that loses a derive fails the build.

### 🟡 Rust accepts integers that TypeScript rejects, `packages/core/src/contracts/emit.ts:156` (rule 9) and `crates/pos-types/src/generated.rs:97`
**Problem**: Rule 9 allows integers bounded only by `>= 0` or `>= 1`. Rust turns them into `u64` or `NonZeroU64`, so it accepts up to 2^64 − 1, while Zod stops at 2^53 − 1. A Rust sender can write a number JavaScript cannot read exactly.
**Why it matters**: Harmless for `protocolVersion` today. Feature 9 will add counters and sequence numbers, and a lossy read there would not fail loudly. I accept the deviation for now, but the guard is only a note.
**Suggested fix**: Make rule 9 fail on any generated integer field that is not a hand written value object, or add a small `SafeUint` value object now and use it in `SyncEnvelope`. At least write the limit into the spec.

### 🟡 Emit step depends on a private Zod field, `packages/core/src/contracts/emit.ts:69`
**Problem**: `registry._idmap` is an internal of Zod 4 and is also read by `fixtures.spec.ts`.
**Why it matters**: Zod is pinned, so it works today, but a patch upgrade can break the emit step and the fixture test with no clear message.
**Suggested fix**: Keep your own `Map<string, ZodType>` inside `contract()` and `openEnum()` and iterate that, or wrap the access in one helper with a test that fails loudly.

## Nits
- ⚪ `apps/pos-desktop/src/lib/commands.ts:25`, `as CommandError` skips the `ErrorCode` brand check. Parse the literal codes with `errorCodeSchema` instead.
- ⚪ `packages/core/src/values/money.ts:30`, new `no-unsafe-type-assertion` oxlint warnings (also `ids.ts:11`, `open-enum.ts:14`, `emit.ts:74`). They are intended brand casts, so add a one line disable comment saying why.
- ⚪ `crates/pos-types/tests`, no Rust test shows that `1.0` and `1e3` are rejected for `Money`, although AC-4 names that divergence. One small test would pin it.
- ⚪ `docs/specs/0002-shared-types-ts-rust/index.md`, update the dispatch path (`tests/support/`), the formatting step and the derive list so the spec matches the accepted deviations.
- ⚪ `scripts/check-contract-compat.mjs:55`, oxlint flags an unnecessary `String(...)` conversion.

## Judgement on the deviations the author reported
- Dispatch file at `tests/support/`: good. A file directly under `tests/` would be built as its own test crate.
- Codegen runs rustfmt itself: acceptable. `cargo fmt --all --check` passes, so both formatters agree today. Keep the CI drift check, which will catch any split.
- Open enums as `open_enum!` calls: acceptable and simpler than spec, but see the self test finding.
- No `PartialEq` on structs with value objects: not acceptable as a limit, easy to fix (see above).
- Compat tests on `node:test`: fine, they are plain scripts outside any package.
- `$ref` description siblings dropped: fine, the spec already says to register a new contract instead.
- 2^53 − 1 cap not enforced in Rust for bounded integers: acceptable for now, see the finding above.

## Strengths
- The contract rules in `emit.ts` are thorough and tested one by one, and `checkRules` lists every violation with its contract id and JSON path instead of stopping at the first.
- Value objects validate on construction in both languages (private fields, `try_from` at the serde edge, `from_static` checked at compile time). A `compile_fail,E0308` doctest and a typed `@ts-expect-error` test prove the ID kinds cannot be mixed.
- Shared fixtures run in both Vitest and `cargo test`, with a test that fails when the fixture folders and the generated dispatch disagree. That is a real two way check, not mocks.
- The worker header reader handles the hard cases correctly: BOM, CRLF, a newline arriving in the same frame as the byte that crosses the cap, and a header exactly at the cap. Both edges have tests.
- CI, lefthook and turbo wiring is coherent: regenerate on commit, drift check, no new unpinned actions, and `fetch-depth: 0` for the compat gate.

## Test coverage
Strong overall. Core has 121 Vitest tests covering the value objects, emit rules, envelope and fixtures. The till wrapper has 9 tests, `pos-types` has unit, constants and fixture tests, the worker has 12 HTTP tests including the cap edges, and the compat rules have 11 `node:test` cases. Gaps: no test for oversized echoed messages or for unmatched routes in the worker, the codegen self test does not compile its output, the `1.0` and `1e3` Rust divergence has no test, and the compat CLI (git handling, baseline choice) is untested because only the pure comparison functions are covered.
