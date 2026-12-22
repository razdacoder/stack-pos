# 0002. Shared types across TypeScript and Rust

**Date**: 2026-12-21
**Status**: Accepted
**Updated**: 2026-12-23, emit path: spec 0004 moved the emit entry out of core into `packages/contracts-schema` (core may not import modules, and module contracts must be emitted too), so the schema now lives at `packages/contracts-schema/generated/contracts.schema.json`. The rules, `buildSchema` and `checkRules` stay in core. Earlier: 2026-12-21, after verify and review: the compat gate baseline is now the newest release, the deviations accepted during the build are folded in (dispatch path, rustfmt in the codegen, `open_enum!`, rules 9 to 11, worker routing errors), `PartialEq` gets a build task with a per type trait table, the gate's verdicts are spelled out (release tags only, reachable from HEAD, a bump of exactly one), and the integer cap gap is recorded. Updated again the same day: `PartialEq` now comes from a per type `with_patch`, because typify 0.11's replacement setting cannot carry the trait table.

## Summary

Every type that crosses between TypeScript and Rust is written once, as a Zod schema in `packages/core`. A script turns those schemas into JSON Schema (a plain description of the data shape), and a small Rust tool turns that into Rust types in a new `crates/pos-types` crate. Money, IDs and timestamps are hand written value objects on both sides, kept in step by shared test files. CI fails if the two sides drift apart, and once a release exists it also fails if a change would break a till that is one version behind.

## Rationale

Reasoning, options weighed, and the current state sample: see [rationale.md](rationale.md).

## Requirements

**User stories**:
- As a developer, I want to change a payload shape in one place so that the server, the worker and the till can never disagree about it.
- As a developer, I want a mismatched field to fail the build, not a sale at a shop counter.
- As the business owner, I want money handled as whole kobo everywhere so that no rounding error ever reaches a receipt or a report.
- As the operator of a deployment, I want a till that has not updated yet to keep syncing after the server updates.

**Acceptance criteria**:
- **AC-1**: Every schema registered in the contracts registry (`packages/core/src/contracts/`) is emitted to `packages/contracts-schema/generated/contracts.schema.json` (with every module's contracts, spec 0004) as one JSON Schema draft 07 document with sorted `definitions` (refs are `#/definitions/<Id>`), with no `allOf` left anywhere. Two runs in a row produce byte identical files.
- **AC-2**: `pnpm types:gen` writes `crates/pos-types/src/generated.rs` from that file. The output is rustfmt clean, passes `clippy -D warnings`, and is byte identical across runs.
- **AC-3**: Renaming, removing or retyping a contract field in Zod without regenerating fails the CI drift check. After regenerating, any Rust code that still uses the old field fails `cargo build`.
- **AC-4**: `Money` accepts integers from −(2^53 − 1) to 2^53 − 1 on both sides and rejects fractions, out of range values and strings. Rust `checked_add`, `checked_sub` and `checked_neg` return an error past that range. `NonNegativeMoney` rejects negatives on both sides. Rust's `i64` rejects `1.0` and `1e3`, while JavaScript reads them as integers. That is a known divergence where Rust is stricter, and it is kept out of valid fixtures. The emit step fails if any contract contains a non integer number (`type: number`), so no float can reach money or anything else on the wire.
- **AC-5**: Every ID kind accepts only a lowercase, hyphenated UUIDv7 (version nibble 7, RFC 4122 variant) on both sides. It rejects v4, uppercase, unhyphenated, braced and `urn:` forms. Passing a `TillId` where a `JobId` is expected is a compile error in both languages, proven by a typechecked `@ts-expect-error` test and a Rust `compile_fail,E0308` doctest.
- **AC-6**: `Timestamp` accepts exactly `YYYY-MM-DDTHH:MM:SS.sssZ` on both sides and rejects an offset other than `Z`, a missing millisecond part, more than three fraction digits, a leap second (`:60`), impossible dates (Feb 30) and year `0000`. A Rust round trip gives back the identical string.
- **AC-7**: Every registered contract has at least one valid fixture. The core test fails when one is missing, and the Rust test fails when the fixture folders and the generated contract dispatch disagree. Vitest and `cargo test` both run every fixture. Valid fixtures parse on both sides, and the Rust round trip equals the input JSON. Invalid fixtures are rejected on both sides. Tolerated fixtures (with an unknown field) parse on both sides.
- **AC-8**: Both readers ignore unknown object fields. The generated Rust contains no `deny_unknown_fields`, and the emit step fails if a contract uses `z.strictObject` or `z.looseObject`.
- **AC-9**: A closed enum rejects an unknown value on both sides. An enum marked open parses an unknown value (into `Other(String)` in Rust and the raw string in TypeScript), and serializing it again gives back the original value.
- **AC-10**: The worker's `GET /healthz` serializes the generated `WorkerHealth` type, and Nest's `WorkerClient` parses it with `workerHealthSchema` from `@stackpos/core`. Both hand written copies are deleted.
- **AC-11**: `POST /v1/run/{job_type}` parses the first NDJSON line as `JobHeader`. A malformed header (including an empty body, a first line over 1 MiB, or a path `job_type` that fails `^[a-z][a-z0-9_]*$`) returns 400 with `{ "error": { "code": "invalid_job_header", ... } }`. A leading BOM and a trailing CR are tolerated, a header whose `jobType` differs from the path returns 400 `job_type_mismatch`, and an unknown job type returns 404 `unknown_job_type`. Every error body is built from the generated `ErrorResponse` type, including 404 `not_found` for an unknown path and 405 `method_not_allowed` for a wrong method. Error messages are cut to 512 bytes, so a message that quotes the caller's input stays small.
- **AC-12**: The `app_info` Tauri command returns the generated `AppInfo`. The webview calls it only through the typed `callCommand('app_info')` wrapper, which parses the result with Zod. An oxlint rule bans importing `invoke` from `@tauri-apps/api/core` anywhere else. A Rust test fails if the till's registered command names differ from the contract's command list.
- **AC-13**: `pnpm check:contracts` compares the sync contracts (with every type they reach) and the OpenAPI operations tagged `till` against the newest release tag reachable from HEAD (see *Compatibility rules*). With no release tag it reports against the merge base with `main` and passes. With a release tag it fails on any breaking change, unless `PROTOCOL_VERSION` is exactly one higher than at the baseline; in that case it passes, but prints a loud warning listing every breaking change. A protocol lower than the baseline's, or more than one higher, fails. A git failure (not a repository, missing history, an unresolvable ref) fails the gate rather than passing it.
- **AC-14**: A commit that touches any path in lefthook's `types-gen` glob (core contracts, values and system, `packages/contracts-schema`, each module's `src/domain`, `crates/pos-types`, the codegen) regenerates both generated files and stages them through lefthook. CI regenerates both and fails on any diff.
- **AC-15**: The `SyncEnvelope` contract (`protocolVersion`, `tillId`, `sentAt`) passes its fixtures on both sides. The schema types `protocolVersion` as an integer ≥ 1, never as a literal, so a server can accept N and N−1. Senders fill it from `PROTOCOL_VERSION`, which starts at 1, is defined once in core, and is emitted into Rust as a generated `u64` constant.
- **AC-16**: The emit step fails on a property name that is not camelCase, on an enum value that is not lowercase snake_case, on a discriminated union whose tag is not `type`, on any `null` type (`nullable` or `nullish`), and on an inline enum, union or object that Rust must name but that has no `title`.

## Decision

**Chosen option**: Option 1: Zod is the source of truth. JSON Schema is generated from Zod, Rust types are generated from the JSON Schema with typify, and the value objects are hand written on both sides.

Zod schemas in a contracts registry in `packages/core` define every type that crosses between TypeScript and Rust. Rust gets generated serde types in `crates/pos-types`. Money, `NonNegativeMoney`, the ID kinds, `Timestamp`, `CurrencyCode`, `ErrorCode` and `JobType` are hand written in both languages, and shared fixtures prove the two versions agree. Drift checks and an N−1 compatibility gate run in CI.

**Implementation skills**: `turborepo` (`vercel/turborepo`, `.claude/skills/turborepo/`) · `pnpm` (`antfu/skills`, `.claude/skills/pnpm/`) · `vitest` (`antfu/skills`, `.claude/skills/vitest/`) · `tauri-v2` (`nodnarbnitram/claude-code-extensions`, `.claude/skills/tauri-v2/`) · `nestjs-feature` (`nestjs/agent-skills`, `.claude/skills/nestjs-feature/`) · `github-actions-hardening` (`github/awesome-copilot`, `.claude/skills/github-actions-hardening/`)

## Standard definition

### The pipeline

```
packages/core/src/contracts/**   (Zod, registered with contract(...))
packages/modules/<key>/src/domain (module contracts, spec 0004)
        │  pnpm --filter @stackpos/contracts-schema contracts:emit   (z.toJSONSchema + contract rules + prettier)
        ▼
packages/contracts-schema/generated/contracts.schema.json (committed)
        │  cargo run -p pos-types-codegen                 (typify + x-rust replacements + open enums + fixture dispatch)
        ▼
crates/pos-types/src/generated.rs                        (committed, rustfmt'd by the codegen)
crates/pos-types/src/open.rs                             (committed, open_enum! calls)
crates/pos-types/tests/support/generated_dispatch.rs     (committed, contract id → type)
        │
        ├── crates/worker          (depends on pos-types)
        └── apps/pos-desktop/src-tauri (depends on pos-types)

packages/core/fixtures/contracts/<Id>/{valid,invalid,tolerated}/*.json
        ├── Vitest in packages/core     (Zod parses them)
        └── cargo test -p pos-types     (serde parses them and round trips them)
```

`pnpm types:gen` (root script) runs the whole chain: the core and module builds, `contracts:emit` in `packages/contracts-schema`, then the codegen, which formats its own output with rustfmt.

### Wire format rules (every contract)

| Concern | Rule |
|---|---|
| Field casing | camelCase property names (`jobId`, `protocolVersion`, `checkedAt`). Rust fields are snake_case with a per field `#[serde(rename)]` that typify writes. Amends spec 0001's examples (`job_id` becomes `jobId`, `protocol_version` becomes `protocolVersion`). |
| Enum values | Lowercase snake_case strings (`"cash"`, `"payment_link"`). |
| Tagged unions | `z.discriminatedUnion('type', [...])`. The tag field is always `type`, and it becomes `#[serde(tag = "type")]` in Rust. |
| Money | A bare JSON integer in minor units (kobo for NGN), signed, within ±(2^53 − 1). There is one currency per deployment, so amounts carry no currency code. A field that must not be negative uses the `NonNegativeMoney` contract (its own value object on both sides), never `moneySchema.min(0)`. |
| Currency | `CurrencyCode` is ISO 4217, three uppercase letters. `Currency` is `{ code: CurrencyCode, minorUnitDigits: int 0..4 }`. Settings carry the digit count as data, so neither language keeps its own lookup table. |
| IDs | A lowercase, hyphenated UUIDv7 string. Each aggregate gets its own branded type in TypeScript and its own newtype in Rust. The till or the server generates them. |
| Timestamps | An RFC 3339 UTC string with exactly 3 fraction digits and a `Z` suffix: `2026-12-21T10:15:30.123Z`. In JavaScript this is exactly what `Date.prototype.toISOString()` returns. |
| Other numbers | Integers only, anywhere. Measures use their smallest whole unit (grams, millilitres, basis points for rates). There is no float on the wire. Known limit: a generated integer bounded only by ≥ 0 or ≥ 1 (rule 9 allows these) becomes `u64` or `NonZeroU64` in Rust, which accepts values above 2^53 − 1 that Zod rejects. That is harmless for `protocolVersion`. A new count or sequence field must wait for the `SafeCount` value object (see *Follow-up*). |
| Absent values | `.optional()` (the field is left out). Never `null` on the wire. Rust uses `Option<T>` with `skip_serializing_if`. |
| Unknown fields | Ignored by every reader. Use `z.object` (which strips extra keys) and never `deny_unknown_fields`. |
| Enums by default | Closed: an unknown value fails the parse. An enum marked `open` takes an unknown value as `Other(String)` in Rust and as the raw string in TypeScript. |
| Free form data | `z.record(z.string(), z.unknown())` or `z.unknown()`. These become `serde_json::Map` (stable order; typify's map type set to it) or `serde_json::Value` in Rust. Use them only where a later feature will tighten the shape (worker `params`, error `details`). |
| Naming | Every registered contract's id is its Rust name. Any inline enum, union or object inside a contract gets `.meta({ title: 'PascalName' })`, so typify never invents a name (for example `WorkerHealthStatus`). |
| Wrapping a registered schema | Never add `.min()`, `.describe()` or other refinements to a registered schema at the place it is used (draft 07 would emit `allOf:[{$ref}]`). Register a new contract instead. |
| Transforms | None in contracts. `z.toJSONSchema` throws on them. Schemas describe the wire, and conversion happens in code. |

### Canonical pattern: TypeScript (`packages/core`)

```ts
// packages/core/src/contracts/registry.ts
import { z } from 'zod';

export type Boundary = 'value' | 'common' | 'sync' | 'worker' | 'tauri';
export interface ContractMeta {
  /** Stable PascalCase name: the JSON Schema `definitions` key and the Rust type name. */
  id: string;
  boundary: Boundary;
  /** Enums only: readers accept values they do not know. */
  open?: boolean;
  /** Hand written Rust type that replaces the generated one, e.g. `crate::Money`. */
  rust?: string;
}
export const contracts = z.registry<ContractMeta>();

/** Registers a schema as a cross language contract. Only registered schemas reach Rust. */
export function contract<T extends z.ZodType>(schema: T, meta: ContractMeta): T {
  contracts.add(schema, meta);
  return schema;
}
```

```ts
// packages/core/src/values/money.ts
/** Money in integer minor units (kobo for NGN). Signed. Never a float. */
export const moneySchema = contract(z.int().brand<'Money'>(), { id: 'Money', boundary: 'value', rust: 'crate::Money' });
/** Money that may not be negative (unit prices, tendered cash). */
export const nonNegativeMoneySchema = contract(z.int().min(0).brand<'NonNegativeMoney'>(), {
  id: 'NonNegativeMoney', boundary: 'value', rust: 'crate::NonNegativeMoney',
});
export type Money = z.infer<typeof moneySchema>;

/** Builds a Money from a whole number of minor units; throws a ValueError (core's typed error, `values/errors.ts`) when it is not a safe integer. */
export function money(minor: number): Money { /* Number.isSafeInteger check, then moneySchema.parse */ }
/** Adds two amounts; throws a ValueError when the sum leaves the safe integer range. */
export function addMoney(a: Money, b: Money): Money { /* ... */ }
```

```ts
// packages/core/src/values/ids.ts
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Defines a branded UUIDv7 ID kind, registered as `<Kind>Id` and replaced by `crate::ids::<Kind>Id` in Rust. */
export function defineId<K extends string>(kind: K) {
  return contract(z.string().regex(UUID_V7).brand<`${K}Id`>(), {
    id: `${kind}Id`, boundary: 'value', rust: `crate::ids::${kind}Id`,
  });
}
export const tillIdSchema = defineId('Till');
export type TillId = z.infer<typeof tillIdSchema>;
export const jobIdSchema = defineId('Job');
export type JobId = z.infer<typeof jobIdSchema>;

/** Generates a new ID of any kind (UUIDv7, time ordered). */
export function newId<S extends z.ZodType<string>>(schema: S): z.infer<S> { /* uuid v7(), then schema.parse */ }
```

```ts
// packages/core/src/contracts/worker/health.ts
/** `GET /healthz` on the worker. */
export const workerHealthSchema = contract(
  z.object({ status: z.literal('ok').meta({ title: 'WorkerHealthStatus' }), version: z.string() }),
  { id: 'WorkerHealth', boundary: 'worker' },
);
export type WorkerHealth = z.infer<typeof workerHealthSchema>;
```

```ts
// packages/core/src/values/open-enum.ts
/** An enum whose readers accept unknown values (a newer peer may send one). */
export function openEnum<const V extends readonly [string, ...string[]]>(id: string, boundary: Boundary, values: V) {
  return contract(z.union([z.enum(values), z.string()]), { id, boundary, open: true, rust: `crate::open::${id}` });
  // inferred type: V[number] | (string & {})
}
```

### Canonical pattern: Rust (`crates/pos-types`)

```rust
// crates/pos-types/src/money.rs
/// Money in integer minor units. Signed, always within ±(2^53 − 1) so JavaScript reads it exactly.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, serde::Serialize, serde::Deserialize)]
#[serde(try_from = "i64", into = "i64")]
pub struct Money(i64);

impl TryFrom<i64> for Money { type Error = ValueError; /* range check */ }
impl Money {
    /// Adds two amounts, failing instead of leaving the safe integer range.
    pub fn checked_add(self, other: Money) -> Result<Money, ValueError> { /* ... */ }
}
```

```rust
// crates/pos-types/src/ids.rs
/// Declares a UUIDv7 ID newtype: lowercase hyphenated on the wire, checked on deserialize.
/// TryFrom<String> parses with `Uuid::parse_str`, requires version 7 and the RFC 4122 variant,
/// then requires `uuid.hyphenated().to_string() == input` (rejects uppercase, braces, `urn:`).
macro_rules! define_id { ($name:ident) => { /* struct $name(uuid::Uuid); new(), TryFrom<String>, Display */ } }
define_id!(TillId);
define_id!(JobId);
```

```rust
// crates/pos-types/src/timestamp.rs: parse with chrono (`%Y-%m-%dT%H:%M:%S%.3fZ`), reject second 60,
// then require the formatted value to equal the input. `Timestamp::now()` reads `SystemTime::now()`
// and truncates to milliseconds, so chrono needs no `clock` feature.
// crates/pos-types/src/codes.rs: `ErrorCode` and `JobType` (pattern `^[a-z][a-z0-9_]*$`), each with a
// `const fn from_static(&'static str)` for constants plus a checked TryFrom<String>.

// Using a generated type (worker)
use pos_types::worker::WorkerHealth;
async fn healthz() -> Json<WorkerHealth> {
    Json(WorkerHealth { status: WorkerHealthStatus::Ok, version: VERSION.to_owned() })
}
```

### The codegen (`crates/pos-types-codegen`)

A small binary used only in development. It never ships and nothing depends on it. It reads `contracts.schema.json` and builds a typify `TypeSpace` with:
- **Replacements** (typify's type replacement setting, keyed by definition name): every definition carrying `x-rust` is replaced by that path (`Money` → `crate::Money`, `TillId` → `crate::ids::TillId`, and so on). The definition stays in the document, so every `$ref` to it still resolves. A new ID kind added in Zod without its `define_id!` line fails `cargo build`. That is the intended break.
- **Open enums**: definitions carrying `"x-open-enum": true` also carry `x-rust: crate::open::<Id>`, so typify replaces them like any value object. The codegen writes `src/open.rs` itself from each definition's `anyOf[0].enum`, as one `crate::open_enum!` call per enum. The hand written macro (`src/open_enum.rs`) gives the known unit variants plus `Other(String)`, with `Serialize` and `Deserialize` that keep the raw string, and its own test covers the Rust half of AC-9.
- **Derives**: `Debug, Clone, PartialEq` on every generated type. No struct builders. Map type `serde_json::Map`. typify 0.11 assumes a replaced type implements only `Clone`, `Debug`, `Serialize` and `Deserialize`, and its replacement setting cannot say otherwise (it accepts only `FromStr`, `Display` and `Default`). So typify never infers `PartialEq` for a struct that holds a value object; as first built, those structs derived only `Clone` and `Debug`. Task 18 closes that with a per type patch:
  - **Name walk.** The codegen collects into a `BTreeSet` the name of every type typify will generate: each definition id with no `x-rust`, plus every string `title` nested inside such a definition (the inline enums, unions and objects that emit rule 8 makes carry a title). The walk visits only schema positions. It skips the values of `default`, `const`, `enum` and `examples`, and it never enters a definition that has `x-rust`, so value objects and open enums are left out. A definition's own root `title` is ignored, since the id names it. A collected name that matches no generated type is harmless, because typify only reads a patch when it names a type.
  - **Names must be PascalCase.** typify converts a name to PascalCase before it looks up the patch, so a title like `"pull request"` would silently miss. The codegen fails if any collected name does not match `^[A-Z][A-Za-z0-9]*$`, naming the definition and the JSON path.
  - **Patch.** Before `TypeSpace::new`, the codegen calls `settings.with_patch(name, &patch)` for each name, where `patch` is a `TypeSpacePatch` with `with_derive("PartialEq")`. typify merges derives by name, so a type that already infers `PartialEq` gets no duplicate.
  - **Guard.** `pub fn missing_partial_eq(tokens: &proc_macro2::TokenStream) -> Result<(), String>` walks typify's output as tokens, before rustfmt and never as a string (so `PartialEq` in doc text cannot cause a false pass). It finds each `#` followed by a bracket group whose first ident is `derive`, splits the parenthesised list on top level commas, and checks that the last path segment of some entry is `PartialEq` (so `::core::cmp::PartialEq` also counts). It applies to every derive in the output, with no exemptions. It errors if any derive lacks `PartialEq`, naming the item that follows (`struct` or `enum` ident) and saying "add `.meta({ title: \"PascalName\" })` in the Zod contract". It also errors if it found no derive at all, so a parser bug cannot pass on nothing. `generate` calls it on typify's tokens and returns the error.
  - `Eq`, `Hash` and `Ord` are never forced. typify still adds them where every field supports them (for example `WorkerHealth`). A struct that holds a value object, or a `serde_json::Value`, gets `PartialEq` only. Nothing needs more today; a consumer that later needs `Eq` or `Hash` on such a struct reopens this rule.
  - The patched derive compiles only because each value object implements `PartialEq` itself. A `pos-types` test asserts the bounds each value object promises (`PartialEq + Eq + Hash + Ord` for `Money`, `NonNegativeMoney`, every ID kind, `Timestamp`, `CurrencyCode`, `ErrorCode` and `JobType`; `PartialEq + Eq + Hash` for `Currency` and every open enum), so dropping one fails with a clear message, not deep inside `generated.rs`.
  - The global route does not work: `typespace`'s crate wide `with_derive` refuses `PartialEq` (it is a trait typespace models), and `with_required_trait(PartialEq)` fails, because no replaced type claims it.
- **Constants**: `pub const PROTOCOL_VERSION: u64`, read from the document's top level `x-protocol-version`, plus `pub const TAURI_COMMANDS: &[&str]` from `x-tauri-commands`.
- **Modules**: one `generated.rs` holding every type, with `pub mod value`, `pub mod common`, `pub mod sync`, `pub mod worker` and `pub mod tauri` re-export modules grouped by each def's `x-boundary`. Consumers import from the boundary module.
- **Fixture dispatch**: `tests/support/generated_dispatch.rs` (a subfolder, because Cargo builds every file directly in `tests/` as its own test crate) holds `fn roundtrip(id: &str, json: &str) -> Result<serde_json::Value, String>` as a `match` over every definition id, plus `CONTRACT_IDS`. `tests/fixtures.rs` uses it, and fails if the fixture folders differ from `CONTRACT_IDS`.
- **Output**: a `// @generated by pos-types-codegen, do not edit` banner plus `#![allow(clippy::all, clippy::pedantic)]` scoped to the generated module. The codegen formats each file itself by piping it through `rustfmt --edition 2024`, run from the workspace root so the project's `rustfmt.toml` is the one formatting authority. A file is rewritten only when its content changed, so cargo does not rebuild on an identical write.
- **Self tests**: `crates/pos-types-codegen/tests/` runs the codegen on an inline schema that holds an open enum, a tagged union and an `x-rust` replacement, and checks the generated text. Compiling and round tripping that output in a scratch crate is a follow-up; until then the `open_enum!` macro test in `pos-types` covers the Rust half of AC-9.

### The emit step (`packages/core/src/contracts/emit.ts`, run by `packages/contracts-schema`)

The logic lives in `src/contracts/emit.ts` (`buildSchema(registry)` and `checkRules(document)`), so Vitest can test it directly. Core exports them as `@stackpos/core/emit`. The private workspace `packages/contracts-schema` runs them: `scripts/emit.mjs` imports `@stackpos/core` and every module's `./domain` from `dist` (the builds run first, so every contract has registered itself), and `emitContracts` in `src/emit-contracts.mjs` calls `buildSchema`, runs Prettier, and writes the file only when it changed. Core itself no longer has `contracts:emit` or `dev:contracts` scripts; it only exports `./emit`.

`buildSchema` calls `z.toJSONSchema(contracts, { target: 'draft-7', io: 'input', unrepresentable: 'throw' })`. It then post processes the result:
- It loops over the registry and sets `x-boundary`, `x-open-enum` and `x-rust` on each definition by id, deleting any bare `boundary`, `open` and `rust` keys that Zod copied from the metadata.
- It unwraps any `allOf: [{ $ref }]` left by a description or `.optional()` at the point of use (the description is dropped; register a new contract when a use needs its own docs), and fails if any other `allOf` remains.
- It reads the registry's entries through Zod's internal `_idmap`. Zod is pinned at 4.6.7, so this holds until an upgrade; replacing it with a map kept by `contract()` is a follow-up.
- It wraps everything in one document `{ "$schema", "x-protocol-version", "x-tauri-commands", "definitions" }` with refs pointing to `#/definitions/<Id>` (the draft 07 naming Zod emits) and sorts the keys.

Input mode describes what a reader accepts, so it emits no `additionalProperties: false`. Before writing, `checkRules` enforces the **contract rules**, failing with the contract id and the JSON path:
1. No `type: number` anywhere (integers only).
2. No `null` type.
3. Property names match `^[a-z][a-zA-Z0-9]*$`.
4. Enum string values match `^[a-z][a-z0-9_]*$`.
5. A `oneOf` of objects must share a `type` const property.
6. No strict or loose objects: no `additionalProperties: false`, and no `additionalProperties` beside `properties` (`z.looseObject`). A record, which has no `properties`, may carry it.
7. No `allOf` after unwrapping.
8. Every inline enum, union or object below a definition has a `title` (the `type` tag property and definition roots are exempt).
9. Outside an `x-rust` value object, an integer may only be bounded by a minimum of −(2^53 − 1), 0 or 1 and a maximum of 2^53 − 1 or none. Any other bound belongs in a value object.
10. No `pattern` or `format` outside an `x-rust` value object.
11. `anyOf` only at the root of an open enum; other unions use `z.discriminatedUnion`.

### Tauri commands

```ts
// packages/core/src/contracts/tauri/commands.ts
export const tauriCommands = {
  app_info: { args: z.object({}), result: appInfoSchema },
} as const satisfies Record<string, { args: z.ZodObject; result: z.ZodType }>;
```

```ts
// apps/pos-desktop/src/lib/commands.ts: the only place the webview calls invoke()
type Cmd = typeof tauriCommands;
type ArgsOf<K extends keyof Cmd> = z.input<Cmd[K]['args']>;
// Commands with no args take no second parameter; the rest require it.
export async function callCommand<K extends keyof Cmd>(
  name: K, ...rest: keyof ArgsOf<K> extends never ? [] : [args: ArgsOf<K>]
): Promise<z.infer<Cmd[K]['result']>> {
  const args = rest[0] ?? {};
  try { return tauriCommands[name].result.parse(await invoke(name, { args })); }
  catch (e) { throw toCommandError(e); } // parses commandErrorSchema, else wraps the unknown
}
```

```rust
// apps/pos-desktop/src-tauri/src/lib.rs
/// Registers commands and records their names, so a test can compare them with the contract list.
macro_rules! commands { ($($name:ident),* $(,)?) => {
    const REGISTERED_COMMANDS: &[&str] = &[$(stringify!($name)),*];
    fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool { tauri::generate_handler![$($name),*] }
}}
commands!(app_info);
// test: sorted(REGISTERED_COMMANDS) == sorted(pos_types::TAURI_COMMANDS)
```

Commands with arguments take one parameter named `args` of the generated `<Command>Args` type. A command that fails returns `Result<T, CommandError>`, where `CommandError` is the generated `ErrorBody`.

### Compatibility rules (the N−1 gate)

The gate guards contracts that cross versions: `x-boundary: sync`, and OpenAPI operations tagged `till` together with every schema they reach. The worker ships with Nest in one bundle, and the till's webview ships with its Rust in one binary, so `worker` and `tauri` contracts are checked for drift only. Data flows both ways (a till at N−1 pushes to a server at N, and the server answers it), so each change is judged for both directions.

| Change | Verdict |
|---|---|
| Add an optional property | allowed |
| Add a value to an open enum | allowed |
| Add a new contract or a new `till` operation | allowed |
| Doc or description change | allowed |
| Remove a property, make an optional one required, or make a required one optional | **breaking** |
| Add a required property | **breaking** |
| Change a type, format, pattern, `const`, or a min or max (tighter or looser) | **breaking** |
| Add or remove a value in a closed enum, or remove one from an open enum | **breaking** |
| Add or remove a variant of a tagged union (a new or removed `type` value) | **breaking** |
| Remove a `sync` contract, or move it out of `sync` | **breaking** |
| Remove a `till` operation, or change its method, path or status codes | **breaking** |
| OpenAPI request body or parameter: a new required field | **breaking** |
| OpenAPI response: a removed field, or a required field made optional | **breaking** |

`scripts/check-contract-compat.mjs` (`pnpm check:contracts`):
- **What it compares**: for each `sync` definition, the transitive closure of everything it reaches through `$ref`, compared as resolved shapes, so a change to `Timestamp` flags `SyncEnvelope`. Open enum values come from `anyOf[0].enum`. For OpenAPI, it walks each `till` tagged operation's parameters, request body and responses (with their `$ref` closure in `components.schemas`) and applies the request and response rows by direction.
- **Baseline**: the newest release tag reachable from HEAD. A release tag matches `^v\d+\.\d+\.\d+$`; prerelease tags (`v1.0.0-rc.1`) and any other `v*` tag are ignored, because tills ship only from releases. Tags are listed with `git tag --merged HEAD --list 'v*'`, filtered by that pattern, and ordered by their numeric parts. Without a protocol bump, the baseline is the release tills run, so any break fails. After a bump, it is the N−1 release, so the comparison passes with the warning and lists what the server must keep accepting. A release cut on a branch must be merged back (or tagged on main) before main's gate sees it. (The first version of this spec picked the newest tag whose protocol was lower than the current one; that skipped a newer release at the current protocol, and a removed field passed.) With no release tag at all, it uses `git merge-base HEAD main` in report only mode. The script's doc comment states this rule.
- **Support window**: tills are supported one protocol back. The server accepts N and N−1 (feature 9), the gate guards the newest release, and a till older than N−1 must update before it can sync.
- It reads `contracts.schema.json`, `apps/api/openapi.json` and `PROTOCOL_VERSION` (from `x-protocol-version`) at the baseline with `git show <ref>:<path>`. A file missing at a ref that exists counts as empty. Any other git failure (not a repository, the tag list or a ref cannot be read) exits 1 and asks for full history, because "nothing to compare" would be a false pass.
- It prints every breaking change with its contract id and JSON path.
- **Verdicts**: the baseline's protocol is its `x-protocol-version`, or 0 when it has none.

  | Situation | Exit | Output |
  |---|---|---|
  | No breaking changes | 0 | `no breaking changes` |
  | Report only mode (no release tag), any changes | 0 | the list, marked as allowed before the first release |
  | Same protocol as the baseline, breaking changes | 1 | the list, plus how to make it additive or bump |
  | Protocol exactly baseline + 1, breaking changes | 0 | a loud `WARNING: breaking changes allowed by protocol bump` block listing each one; the server must keep handling the previous shape (feature 9 owns that) |
  | Protocol more than baseline + 1 | 1 | `protocol jumped from X to Y; bump by one, the server keeps only N−1` |
  | Protocol lower than the baseline's | 1 | `protocol went backwards from X to Y` |
  | A git failure | 1 | the failing git command and a hint to fetch full history |
- CI checks out with `fetch-depth: 0` so tags and the merge base are present.

### Enforcement

| What | Where |
|---|---|
| Contract rules (casing, integers only, no null, tag name, no strict objects) | The emit script throws (AC-16), and it runs inside `types:gen`, lefthook and CI |
| TS and Rust in step | CI step "Contracts drift check": `pnpm types:gen && git diff --exit-code packages/contracts-schema/generated crates/pos-types/src/generated.rs crates/pos-types/src/open.rs crates/pos-types/tests/support/generated_dispatch.rs` |
| Rust uses the new shape | `cargo build` / `clippy` on worker and till against the regenerated `generated.rs` |
| Value objects agree | Fixture suites in Vitest (`packages/core/src/contracts/fixtures.spec.ts`) and `cargo test -p pos-types` (`tests/fixtures.rs`) |
| N−1 compatibility | CI step "Contract compatibility" (`pnpm check:contracts`) |
| Regenerate on commit | lefthook `types-gen` job (see *Turbo, lefthook and dev* below) |
| Tauri command names | `pos-desktop` unit test against `TAURI_COMMANDS` |
| The webview never calls `invoke` directly | oxlint `no-restricted-imports` for `@tauri-apps/api/core` in `apps/pos-desktop/src/**`, except `src/lib/commands.ts` |
| The `@ts-expect-error` ID test really runs | `packages/core/tsconfig.json` typecheck includes `*.spec.ts` (confirm, add if missing) |
| The worker still has no DB driver | `pnpm check:worker-no-db` (unchanged), which now also covers `pos-types` through the worker's tree |

### Turbo, lefthook and dev

- `@stackpos/contracts-schema` has `contracts:emit` (`node scripts/emit.mjs`), and Turbo runs it after `^build` with `outputs: ["generated/**"]`.
- `crates/pos-types/package.json` (shaped like the worker's) gets `gen`, which runs `cargo run -q -p pos-types-codegen` (the codegen formats its own output). In Turbo, `pos-types#gen` depends on `@stackpos/contracts-schema#contracts:emit`, with `inputs: ["../../packages/contracts-schema/generated/**", "../pos-types-codegen/src/**", "../pos-types-codegen/Cargo.toml", "../../rustfmt.toml"]` and `outputs: ["src/generated.rs", "src/open.rs", "tests/support/generated_dispatch.rs"]`, so a cache hit never restores a stale file. `worker#build`, `worker#typecheck`, `worker#test` and the `pos-desktop` Rust tasks depend on `pos-types#gen`.
- Root `types:gen` is `turbo run gen --filter=pos-types`.
- lefthook: drop the top level `parallel: true`. The first job is `types-gen`, gated by the glob `{packages/core/src/contracts/**,packages/core/src/values/**,packages/core/src/system/**,packages/contracts-schema/**,packages/modules/*/src/domain/**,crates/pos-types/**,crates/pos-types-codegen/**}`. It runs `pnpm types:gen && git add packages/contracts-schema/generated crates/pos-types/src/generated.rs crates/pos-types/src/open.rs crates/pos-types/tests/support/generated_dispatch.rs`. After it comes one `group: { parallel: true, jobs: [...] }` holding the existing prettier, oxlint, rustfmt and typecheck jobs. A comment notes that generation reads the working tree, so a partially staged contract (`git add -p`) regenerates from the unstaged version too.
- `pnpm dev`: `packages/contracts-schema` has a persistent `dev:contracts` task, `node scripts/types-gen-watch.mjs`. It watches core's `dist/contracts` and `dist/values` plus each module's `dist/domain` with `fs.watch`, debounces for 300 ms, then runs emit and codegen. Since unchanged files are not rewritten, nothing downstream rebuilds needlessly. The worker's `dev:worker` `cargo watch` gains `-w ../pos-types/src` so it picks up the new `generated.rs`.

### Replaces

- Hand written twin shapes: `workerHealthSchema` in `apps/api/src/worker/worker-client.service.ts` paired with `struct Health` in `crates/worker/src/lib.rs`.
- Hand written `ErrorBody` in `crates/worker/src/error.rs` (now generated from the `ErrorBody` contract; `ApiError` keeps its status and builds the generated body).
- `invoke<AppInfo>('app_info')` with a hand written `AppInfo` interface in `apps/pos-desktop/src/App.tsx`, and the hand written `AppInfo` struct in `src-tauri/src/lib.rs`.
- `z.iso.datetime()` used directly (`checkedAt` in `packages/core/src/system/status.ts`). Every timestamp uses `timestampSchema`.
- snake_case wire keys in spec 0001's worker and sync examples.

### Rollout

A single migration in this feature. Every current crossing (worker health, worker errors, `app_info`, `status.ts` timestamps) moves to the standard here. New code complies right away, and features 9, 21 and later add their payloads to the registry.

### Exceptions

- `apps/api/openapi.json` and `packages/api-client` stay on their existing pipeline (Zod → Nest → OpenAPI → Hey API). They are TypeScript only, and the compat gate reads them, but they are not generated into Rust.
- Schemas used only by TypeScript (dashboard forms, internal API shapes) are not registered as contracts. The wire format rules still apply to any schema that goes over HTTP, but only contracts are checked by the emit step.

## Feature design

**Data model sketch** (the contracts this feature registers; no database schema):

| Contract id | Boundary | Shape |
|---|---|---|
| `Money` | value | integer, ±(2^53 − 1) |
| `NonNegativeMoney` | value | integer, 0 to 2^53 − 1 |
| `CurrencyCode` | value | string `^[A-Z]{3}$` |
| `Currency` | value | `{ code: CurrencyCode, minorUnitDigits: int 0..4 }` |
| `Timestamp` | value | string, `YYYY-MM-DDTHH:MM:SS.sssZ` |
| `TillId`, `JobId` | value | lowercase UUIDv7 string (later features add kinds with `defineId`) |
| `ErrorCode` | common | string `^[a-z][a-z0-9_]*$` (hand written in Rust) |
| `JobType` | worker | string `^[a-z][a-z0-9_]*$` (hand written in Rust) |
| `ErrorBody` | common | `{ code: ErrorCode, message: string, details?: unknown }` |
| `ErrorResponse` | common | `{ error: ErrorBody }` |
| `WorkerHealth` | worker | `{ status: 'ok', version: string }` |
| `JobHeader` | worker | `{ jobId: JobId, jobType: JobType, params: Record<string, unknown> }` |
| `SyncEnvelope` | sync | `{ protocolVersion: int ≥ 1, tillId: TillId, sentAt: Timestamp }` (`protocolVersion` is a plain integer, never a literal; feature 9 adds the event batch) |
| `AppInfo` | tauri | `{ version: string, os: string, arch: string }` |
| `AppInfoArgs` | tauri | `{}` |

**API surface** (the interfaces this feature changes):

| Interface | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| worker `/healthz` | GET | none | `WorkerHealth` | public (unchanged) | none |
| worker `/v1/run/{job_type}` | POST | NDJSON, line 1 is `JobHeader`. Check order: bearer token (401), path `job_type` pattern (400), read line 1 (BOM and trailing CR stripped; empty or over 1 MiB gives 400), parse (400), `jobType` equals path (400), known type (404) | 404 for every job type until feature 21 | `WORKER_TOKEN` bearer (unchanged) | 400 `invalid_job_header`, 400 `job_type_mismatch`, 404 `unknown_job_type`, 401, 503 (all as `ErrorResponse`) |
| Tauri `app_info` | invoke | `{ args: {} }` | `AppInfo` | webview only | `CommandError` (`ErrorBody`) |
| `pnpm types:gen` | script | contracts | the two generated files | dev | the emit step fails on a contract rule |
| `pnpm check:contracts` | script | baseline ref | breaking change report | dev/CI | exit 1 on breaking changes after the first release |

**Value sourcing**:

| Action | Value | Source |
|---|---|---|
| worker `/healthz` | `version` | `CARGO_PKG_VERSION` of `crates/worker` (the existing `VERSION` const) |
| worker `/healthz` | `status` | literal `ok` |
| worker run route | `jobId`, `jobType`, `params` | first NDJSON line from Nest; Nest's job runner fills it from the `jobs` row (feature 21) |
| worker run route | 400 or 404 `code` | constants in `crates/worker/src/error.rs` (`invalid_job_header`, `job_type_mismatch`, `unknown_job_type`) |
| `app_info` | `version`, `os`, `arch` | `CARGO_PKG_VERSION`, `std::env::consts::OS`, `std::env::consts::ARCH` (unchanged) |
| `SyncEnvelope` | `protocolVersion` | `PROTOCOL_VERSION` in `packages/core/src/contracts/sync/protocol.ts` (starts at 1), emitted as `x-protocol-version` and generated into Rust as `pos_types::PROTOCOL_VERSION` |
| `SyncEnvelope` | `tillId` | the till's ID, assigned at pairing (feature 9). Only fixtures produce it in this feature |
| `SyncEnvelope` | `sentAt` | `Timestamp::now()` in Rust at send time (feature 9) |
| Money formatting (later) | currency code and minor unit digits | the deployment's currency setting (feature 4 data model), delivered to the till at pairing (feature 9), typed as `Currency` here |
| New IDs | UUIDv7 value | `newId()` in core (npm `uuid` v7) or `<Kind>Id::new()` in Rust (`uuid` crate, `Uuid::now_v7`) |
| `TAURI_COMMANDS` | command names | keys of `tauriCommands` in core, emitted as `x-tauri-commands` |
| compat gate | baseline files and version | newest release tag (`^v\d+\.\d+\.\d+$`) reachable from HEAD, else `git merge-base HEAD main`, read with `git show` |

**Key invariants**:
- Only `packages/core/src/contracts/**` and `packages/core/src/values/**` define a cross language shape. No Rust file outside `crates/pos-types` defines a struct that is serialized across a boundary.
- `generated.rs` and `contracts.schema.json` are never edited by hand. The banner says so, and the drift check enforces it.
- No float, no `null`, and no strict object appears in any contract.
- `crates/pos-types` performs no I/O and depends on no database driver, network client or Tauri crate (dependencies: `serde`, `serde_json`, `uuid` with `v7` and `serde`, `chrono` with no default features plus `std`, `thiserror`; no `regress`, since patterned strings are hand written value objects).
- Value object checks are identical on both sides, and the shared fixtures prove it.

**Security model**: no new secrets, roles or personal data. The worker's bearer check is unchanged and runs before the header is parsed. The codegen binary is dev only: it is never in a Docker image or the Tauri bundle. Rejecting a bad value at the Rust edge (through `try_from`) means a malformed worker or till input becomes a typed 4xx and never reaches printing or the outbox.

**Configuration required**: no new env vars. New root scripts: `pnpm types:gen`, `pnpm check:contracts`.

**Library picks** (from my knowledge with no web check, so confirm the current versions when building):

| Need | Pick | Why | Runner up |
|---|---|---|---|
| JSON Schema to Rust | `typify` (library API inside `pos-types-codegen`) | Mature, handles tagged unions, supports type replacement for the value objects | `cargo-typify` CLI (lacks programmatic replacement and open enum handling) |
| Rust formatting of output | `rustfmt --edition 2024`, called by the codegen from the workspace root | The project's `rustfmt.toml` is the one authority; one less dependency, and `pnpm types:gen` needs no second step | `prettyplease` (a second formatter that rustfmt would rewrite anyway) |
| Rust UUID | `uuid` (`v7`, `serde`) | The standard crate, with `now_v7()` built in | `ulid` (wrong format) |
| Rust time | `chrono` (UTC only, no `clock` feature, custom serde) | The most common choice, and rusqlite supports it | `jiff` (newer, nicer API, less ecosystem support) |
| Rust errors | `thiserror` 2 | One `ValueError` enum, with no boilerplate | a hand written `Display` impl |
| TS UUIDv7 | npm `uuid` (`v7()`) | Small, well known, pure (no I/O), so core stays clean | a hand rolled generator over `crypto.getRandomValues` |
| Compat diff | own Node script | The rule set is small and exact; no new binary in CI | `oasdiff` for the REST half |

**Critical test scenarios**:
- Happy path: rename `version` in `workerHealthSchema`, run `pnpm types:gen`, and `cargo build -p worker` fails at `healthz()`. Revert, and everything is green. Verifies **AC-2**, **AC-3**, **AC-10**.
- Drift: change a contract without regenerating, and the CI drift step fails. Verifies **AC-3**, **AC-14**.
- Money edges: `9007199254740991` passes and `9007199254740992`, `1.5`, `"100"` fail on both sides. `NonNegativeMoney` rejects `-1` on both sides. `Money::MAX.checked_add(1)` errors. A contract with `z.number()` fails the emit. Verifies **AC-4**.
- ID edges: a v4 UUID, an uppercase v7, an unhyphenated v7, a braced v7 and a `urn:uuid:` v7 fail on both sides. Mixing ID kinds fails to compile. Verifies **AC-5**.
- Timestamp edges: `...30Z`, `...30.1234Z`, `...30.123+01:00`, `...23:59:60.000Z`, `2026-02-30T...` and `0000-...` fail. `...30.123Z` round trips byte identical. Verifies **AC-6**.
- Missing fixture: register a contract with no fixture folder, and the core test fails naming it. Verifies **AC-7**.
- Unknown field: `{ "status": "ok", "version": "1", "extra": 1 }` parses in both. Verifies **AC-8**.
- Open vs closed enum: in Vitest, an open enum built with `openEnum` in a spec file (on a local registry passed to `buildSchema`) takes `"future_method"` and keeps it. In the codegen self tests, the generated Rust enum parses it into `Other` and serializes it back. A closed enum rejects it on both sides. Verifies **AC-9**.
- Worker header: an empty body, a 1 MiB plus one byte line, a bad path `job_type` and a garbage first line each return 400 `invalid_job_header`. A BOM prefixed valid header is accepted, a mismatched `jobType` returns 400, and a valid header for an unknown type returns 404, each body deserializing into the generated `ErrorResponse` in the axum test. Verifies **AC-11**.
- Tauri: add a command to `tauriCommands` without registering it in Rust, and the till test fails. Verifies **AC-12**.
- Compat gate: with a temporary `v0.0.0` release tag in a scratch repo, removing a `SyncEnvelope` field exits 1, changing `Timestamp` exits 1 (reached through `SyncEnvelope`), making a field optional exits 1, bumping `PROTOCOL_VERSION` by one exits 0 with the warning, bumping it by two exits 1, lowering it exits 1, and adding an optional field exits 0. With no release tag, the same removal reports and exits 0. With an older release at a lower protocol and a newer release at the current one, the gate compares against the newer one, so the removal exits 1. A `v0.0.1-rc.1` tag is ignored. With git unreadable, the gate exits 1. Verifies **AC-13**, **AC-15**.
- Contract rules: a `snake_case` key, an `UPPER` enum value, a `kind` tag, a `.nullable()`, an untitled inline enum and a leftover `allOf` each fail the emit with the contract id. Verifies **AC-16**, **AC-1**.

## Build plan

Tracer Bullet: first prove one real type crossing end to end (Zod → JSON Schema → Rust → worker → Nest) with CI guarding it, then thicken with value objects, the other boundaries, and the compatibility gate.

**Milestone 1: thin thread (worker health end to end)**
1. Add `packages/core/src/contracts/registry.ts` (`contracts`, `contract()`), `contracts/index.ts`, and `workerHealthSchema` in `contracts/worker/health.ts`. Satisfies **AC-1**, **AC-10**.
2. Write `src/contracts/emit.ts` (`buildSchema`: `toJSONSchema`, the metadata post process, `allOf` unwrapping, the draft 07 `definitions` document with sorted keys) and the thin `scripts/emit-contracts.mjs` with the Prettier pass and the `contracts:emit` script. Commit `generated/contracts.schema.json`. Satisfies **AC-1**. (Spec 0004 later moved this entry and the schema to `packages/contracts-schema`: `scripts/emit.mjs` and `src/emit-contracts.mjs` do this job now.)
3. Create `crates/pos-types` (lib, `generated.rs`, boundary re-export modules) and `crates/pos-types-codegen` (typify, rustfmt on the output, write only when the content changed), and add both to the Cargo workspace. Add `crates/pos-types/package.json` with `gen`, plus the root `types:gen`. Satisfies **AC-2**.
4. Switch the worker's `healthz` to `pos_types::worker::WorkerHealth` and Nest's `WorkerClient` to core's `workerHealthSchema`. Delete both hand written copies. Satisfies **AC-10**.
5. Add the CI "Contracts drift check" step and the Turbo wiring (`pos-types#gen` with its inputs and outputs, before the worker tasks). Satisfies **AC-3**, **AC-14**.

**Milestone 2: value objects and contract rules**
6. In TS, add `values/errors.ts` (`ValueError`), `money.ts` (`Money`, `NonNegativeMoney`), `ids.ts` (`defineId`, `newId`, `TillId`, `JobId`), `timestamp.ts`, `currency.ts`, `codes.ts` (`ErrorCode`, `JobType`) and `open-enum.ts`, with doc comments and unit specs (including the typechecked `@ts-expect-error` ID mixing test). Satisfies **AC-4**, **AC-5**, **AC-6**, **AC-9**.
7. In Rust, add `Money`, `NonNegativeMoney`, `define_id!`, `Timestamp`, `CurrencyCode`, `ErrorCode`, `JobType` and `ValueError` with `try_from` serde, the parse, format and compare checks, checked arithmetic, doc comments and a `compile_fail,E0308` doctest. Satisfies **AC-4**, **AC-5**, **AC-6**.
8. In the codegen, add the `x-rust` replacements, open enum emission (`src/open.rs`), `PROTOCOL_VERSION` (`u64`) and `TAURI_COMMANDS`, the fixture dispatch file, the `serde_json::Map` map type, a check that the output has no `deny_unknown_fields`, and the codegen self tests. Satisfies **AC-2**, **AC-8**, **AC-9**.
9. Add `checkRules` (rules 1 to 11) to `emit.ts`, with a Vitest spec feeding `buildSchema` local registries of bad schemas. Satisfies **AC-1**, **AC-4**, **AC-8**, **AC-16**.
10. Add the fixture suites (`packages/core/fixtures/contracts/**`, `fixtures.spec.ts`, `crates/pos-types/tests/fixtures.rs` over the generated dispatch) covering every edge above, with the "every contract has a fixture" checks on both sides. Satisfies **AC-4** to **AC-9**.

**Milestone 3: the remaining boundaries**
11. Add the `ErrorBody` and `ErrorResponse` contracts. Make the worker's `ApiError` build the generated body. Satisfies **AC-11**.
12. Make the worker run route follow the check order in the API surface table: read only the first NDJSON line (within the 1 MiB line cap, stripping a BOM and trailing CR), parse `JobHeader`, and return `invalid_job_header`, `job_type_mismatch` or `unknown_job_type`, with axum tests. Satisfies **AC-11**.
13. Add the `AppInfo` and `AppInfoArgs` contracts and `tauriCommands`. Make the till's `app_info` return the generated type, and add the `commands!` macro and the name test. Add `apps/pos-desktop/src/lib/commands.ts` (`callCommand`, `toCommandError`), move `App.tsx` onto it, and add the oxlint `no-restricted-imports` rule. Satisfies **AC-12**.
14. Add the `SyncEnvelope` contract and `PROTOCOL_VERSION = 1` with fixtures. Move `status.ts` `checkedAt` to `timestampSchema`, and rerun `pnpm openapi`. Satisfies **AC-15**, **AC-6**.

**Milestone 4: compatibility gate and developer flow**
15. Write `scripts/check-contract-compat.mjs` with the rule table, the baseline lookup, report only mode and the version bump override. Give it `node:test` tests over pairs of schema files (`pnpm test:scripts`; the script sits outside any package, so no Vitest setup), and add the CI step with `fetch-depth: 0`. Satisfies **AC-13**.
16. Restructure lefthook (`types-gen` first, then the parallel group), add the core `dev:contracts` watch task (now in `packages/contracts-schema`, spec 0004), and add `-w ../pos-types/src` to the worker's `dev:worker`. Satisfies **AC-14**.
17. Run all of it locally: `pnpm types:gen`, `pnpm check:contracts`, `pnpm check:rust`, `pnpm test` and `pnpm lint`. Satisfies **AC-1** to **AC-16**.

**Milestone 5: fixes from verify and review**
18. In the codegen, add the name walk, the PascalCase check, the patch (registered before `TypeSpace::new`) and the `missing_partial_eq` guard from the *Derives* rule. Unit test the guard on hand built token streams: one passing, one with a derive that lacks `PartialEq` (the error names the type), one with `PartialEq` only in a doc string (fails), and one with no derive (fails). Extend the codegen self test schema to hold a struct with an `x-rust` field, a nested titled enum, a tagged union and an open enum, and assert that every derive in the output has `PartialEq` and the open enum is not generated by typify. Add a negative self test where a nested title is not PascalCase and generation fails. Regenerate with `pnpm types:gen` and commit the new `generated.rs`, so the drift check stays green. In `pos-types`, add the bound assertions per value object from the *Derives* rule, and a test that compares two parsed `SyncEnvelope` values with `==` (equal, then different `sentAt`). Satisfies the *Derives* rule.
19. In `scripts/check-contract-compat.mjs`, list tags with `git tag --merged HEAD --list 'v*'` and move two pure functions into `contract-compat.mjs`: `pickBaseline(tags)` (keeps release tags matching the pattern, orders them by numeric parts, returns the newest or none) and `verdict(baseProtocol, currentProtocol, breaking, reportOnly)` (returns the exit code and message from the *Verdicts* table). Update the doc comment. Add `node:test` cases: a newer release at the same protocol beats an older lower one, `v1.0.0-rc.1` and `vNext` are ignored, `v1.10.0` sorts above `v1.9.0`, and every row of the verdict table. Satisfies **AC-13**.

## Consequences

**Positive**:
- Each shape crossing a boundary is defined once, and the compiler, not a customer, finds a mismatch.
- Money can never be a float on the wire, because the emit step rejects any non integer number in any contract.
- The value objects carry real behavior in Rust (checked arithmetic, ID generation) that a generated type alone could not give.
- The N−1 gate turns "will this break an old till?" into a CI answer before the first pilot needs it.

**Negative / tradeoffs**:
- One more build step and two committed generated files. Contract PRs show generated diffs, and a stale checkout needs `pnpm types:gen`.
- Rust developers edit TypeScript to change a payload. Rust can never be the source for a shape.
- The value objects exist twice (TS and Rust). Only the fixtures keep their rules equal, so a rule with no fixture can drift. Every new rule needs a fixture.
- typify does not cover every JSON Schema feature. Contracts must stay within what it supports (objects, tagged unions, enums, arrays, records), and an unusual Zod construct fails the codegen rather than generating something wrong.
- Rust is stricter than JavaScript on integer syntax (`1.0`, `1e3`). Senders must emit plain integers, which `JSON.stringify` and serde both do.
- An integers only wire means every future fractional measure (laundry weight, tax rates) must pick a smallest unit up front.
- The compat gate is our own code to maintain.

**Neutral**:
- Amends spec 0001's examples to camelCase (`jobId`, `protocolVersion`).
- `crates/pos-types` joins the Cargo workspace. `crates/sync-protocol` (spec 0001 layout) will depend on it when feature 9 creates it.
- New patterns to learn: Zod registries and `toJSONSchema`, typify replacements, `serde(try_from)` value objects, and `git show` based baselines.

## Follow-up

- [ ] Spec 0001: add an `Updated` line noting the camelCase amendment (`jobId`, `protocolVersion`) and point the *Worker contract* section at this spec.
- [ ] No web check was run. When building, confirm the current versions of `typify`, `uuid` (crate and npm) and `chrono`. Also confirm that Zod 4.6 `toJSONSchema` supports `target: 'draft-7'` and `io: 'input'` with a registry (emitting `definitions`), how it places `.meta()` keys and `title`, and that typify's replacement setting is keyed by definition name and its map type can be set to `serde_json::Map`. If any one fails, use the nearest supported equivalent and record it here.
- [ ] Feature 4 (data model): store the deployment currency as `Currency` (`code`, `minorUnitDigits`), and use `defineId` for every aggregate ID kind.
- [ ] Feature 9 (sync): extend `SyncEnvelope` with the event batch, tag every till facing REST route `@ApiTags('till')`, and define how the server handles a bumped `PROTOCOL_VERSION` (N and N−1 side by side).
- [ ] Feature 21 (jobs): replace `JobHeader.params` with a discriminated union per `jobType`, and register each job's record and result contracts.
- [ ] Not now, later: no Agent Skill or MCP server search was run for typify or the codegen setup. If you want one later, a skill would teach typify's settings and limits.
- [ ] Before feature 9 adds its first count or sequence field: add a `SafeCount` value object (an integer from 0 to 2^53 − 1, checked on both sides, `x-rust: crate::SafeCount`), move new unbounded integer fields onto it, and tighten rule 9 so an unbounded integer outside a value object fails. Decide then whether `protocolVersion` moves too.
- [ ] From the fresh model review (`docs/reviews/2026-12-21-feat-shared-types-ts-rust.md`), not decided yet: a timeout on reading the worker header line (duration and status code to choose), widening the oxlint `invoke` ban to the whole `@tauri-apps/api` module and `__TAURI_INTERNALS__`, compiling the codegen's output in its self tests, and replacing Zod's `_idmap` with a map kept by `contract()`.
- [ ] When the first module contract lands (feature 7 or 8): its fixtures live at `packages/modules/<key>/fixtures/contracts/<Id>/{valid,invalid,tolerated}/`, a `packages/contracts-schema` test fails when a module contract has no valid fixture (core's fixture test cannot import modules), and `crates/pos-types/tests/fixtures.rs` reads both the core and the module fixture roots.
- [ ] The N−1 gate reads `packages/contracts-schema/generated/contracts.schema.json`. No release tag has that file yet, so it counts as empty and the gate compares nothing until the first release tag after spec 0004 exists.
- [ ] `/sync` after the build: add `crates/pos-types` (and the codegen) to the root `AGENTS.md` context files, the `types:gen` and `check:contracts` commands, and the wire format rules to `packages/core/AGENTS.md`.
