# 0002. Shared types across TypeScript and Rust: rationale

The decision record behind [index.md](index.md). `/develop` builds from `index.md` and skips this file.

## Context

Stackpos runs TypeScript and Rust side by side. Nest (TypeScript) feeds the stateless Rust worker over HTTP and NDJSON. The till's Rust core stores sales and sends its outbox to Nest. The till's webview (TypeScript) calls Rust through Tauri commands. Each of these is a boundary where two compilers each see only their half of the data shape. Spec 0001 fixed two rules: Zod schemas in `packages/core` are the one schema source for validation and OpenAPI, and there is one source of truth for shared types. Spec 0001 did not say how a Rust program gets those types. Its follow up list asks this feature to cover the worker payloads alongside money, IDs and sync payloads.

The forces here are unusual for a POS. Money must be exact, because a float rounding error on a receipt is a legal and trust problem, and the project rule is integer minor units. Tills update later than the server: spec 0001 has the server accept protocol N and N−1, and a till that is behind keeps selling offline. So a shape change is not only a compile time concern. It is also a field compatibility concern that shows up weeks after a release, at a shop with no internet. The team is small, so whatever keeps the two sides in step has to run by itself in CI and in hooks. It cannot depend on someone remembering to update a Rust struct.

The current state already shows the drift starting. Spec 0001 writes wire keys in snake_case (`job_id`, `protocol_version`), while the only real Zod schema uses camelCase (`checkedAt`). If this stays undecided, every feature that adds a payload (sync in 9, jobs in 21, printing, kitchen display) will invent its own way of sharing the shape, and the first mismatch will surface as a till that cannot sync.

### Current state sample

| Crossing | TypeScript side | Rust side | Problem |
|---|---|---|---|
| Worker health | `workerHealthSchema` hand written in `apps/api/src/worker/worker-client.service.ts` | `struct Health` in `crates/worker/src/lib.rs` | Two copies of one shape; renaming either breaks at runtime only |
| Worker error body | none yet (Nest will parse it in feature 21) | `ErrorBody` in `crates/worker/src/error.rs` with `code: &'static str` | No TS schema at all |
| Till `app_info` | `invoke<AppInfo>('app_info')` with a local `AppInfo` type in `apps/pos-desktop/src/App.tsx` | `struct AppInfo` in `src-tauri/src/lib.rs` | A generic cast, so no check happens at all |
| Timestamps | `z.iso.datetime()` (any precision, offset rules from defaults) | not yet | No fixed format to match in Rust |
| Casing | camelCase (`checkedAt`) | spec 0001 examples in snake_case | Two conventions before any real payload exists |

## Options considered

### Option 1: Zod as the source, JSON Schema in the middle, typify for Rust, hand written value objects

Contracts are Zod schemas registered in a registry in `packages/core`. Zod 4's native `toJSONSchema` emits one JSON Schema document. A small Rust tool runs typify on it to write serde types into `crates/pos-types`, mapping Money, IDs and timestamps to hand written newtypes. Shared JSON fixtures are parsed by both Zod and serde. Generated files are committed, CI checks drift, and a schema diff guards N−1 compatibility.

**Pros**:
- Keeps spec 0001's single Zod source, which already drives validation, OpenAPI and the API client. There is no second schema language.
- Zod's own JSON Schema export means no third party Zod to anything bridge.
- typify's type replacement lets the value objects carry real Rust behavior (checked arithmetic, ID generation, edge validation) while composite shapes stay generated.
- The JSON Schema file is a reviewable, language neutral artifact. The compat gate diffs that file, not code.

**Cons**:
- A two step generation chain across two toolchains, plus two committed generated files.
- Rust developers cannot change a payload in Rust.
- The value objects exist in both languages, held together only by fixtures.
- Contracts are limited to what both JSON Schema export and typify handle well (no transforms, a restricted set of constructs).

### Option 2: Rust as the source (ts-rs, specta or typeshare) generating TypeScript

Payload types are Rust structs with derive macros, and a generator writes TypeScript types (and, for Tauri, typed command bindings through tauri-specta).

**Pros**:
- Rust developers get native structs and the till's Tauri commands get typed bindings for free.
- No JSON Schema step. Rust types are the most precise description of the wire.

**Cons**:
- These tools emit TypeScript types, not Zod schemas, so the API and the till UI lose runtime validation or need a second, hand written Zod copy. That breaks spec 0001's "one Zod schema validates and documents" decision.
- Domain rules live in `packages/core` (spec 0001 rule 4), so putting shapes in Rust splits ownership: the rules in TS, the shapes in Rust.
- OpenAPI would still come from Zod, which leaves two sources for REST shapes that the till also uses.

### Option 3: A neutral schema language (hand written JSON Schema, TypeSpec or protobuf) generating both

Shapes live in a third language, and generators write both the Zod schemas and the Rust types.

**Pros**:
- Neither language is privileged, and the schema files are the contract.
- protobuf in particular has mature schema evolution rules and generators.

**Cons**:
- Adds a third language and toolchain for a team of one or two.
- Generated Zod from JSON Schema or TypeSpec is a weaker ecosystem than hand written Zod, and branded value objects plus refinements are hard to express.
- protobuf changes the wire from JSON to binary, which works against spec 0001's "plain HTTP and JSON, easy to debug with curl".
- `packages/core` would no longer own its schemas, against the DDD rule that core owns the model.

### Option 4: Hand written on both sides, kept honest by shared fixtures only

No generator. Each side writes its own types, and a shared folder of JSON fixtures is parsed by both test suites.

**Pros**:
- The least tooling. Each side stays idiomatic.
- Fixtures are needed anyway for value object rules.

**Cons**:
- Drift is caught only for cases a fixture covers. A new optional field added on one side passes every test.
- It fails the feature's done when ("defined once and generated for the other language", "a change on one side breaks the build on the other").
- Every payload is written twice, forever.

## Rationale

Option 1 wins because it is the only one that keeps spec 0001's single Zod source and also gives Rust real compile time types. The forces from Context decide it. Domain rules and validation already live in Zod in `packages/core`, which runs in the API and the till webview. Moving shapes into Rust (Option 2) or a third language (Option 3) would split the model from its rules and give REST and sync two sources. Option 4 is honest about its limits but cannot meet the done when, because silent drift is exactly the failure that shows up at a shop counter weeks later.

The hybrid inside Option 1 is deliberate. A generated `struct Money(i64)` is only a shape, while the till and the printing crates need checked arithmetic and edge validation that a generator cannot write. So the small, stable set of value objects is hand written in both languages, and shared fixtures prove the edges match (2^53 − 1, UUIDv7 only, three fraction digits). Everything else, which is where the churn is, is generated. typify's type replacement setting connects the two halves, and a new ID kind added in Zod without its Rust newtype fails to compile, which is the break the scope asks for.

The wire rules come from the same forces. camelCase matches the only existing schema, OpenAPI and the generated client, so only spec 0001's examples move. A bare integer with one currency per deployment fits "one dedicated deployment per business". The signed safe integer range is about 90 trillion naira, which is enough, and it means JavaScript never loses precision. Banning floats in every contract, not just money, is the only rule a script can enforce without guessing which field is money. Ignoring unknown fields, keeping enums closed by default, and running a schema diff against the last release is how expand then contract (spec 0001 rule 5) carries over to the wire: new optional fields are free, and anything an N−1 till could choke on needs a deliberate `PROTOCOL_VERSION` bump. The gate is report only until the first `v*` tag, because nothing is deployed yet and blocking now would only teach people to bump versions that mean nothing.

Choices settled during writing (each with its runner up): typify's library API in a dev only codegen binary rather than `cargo-typify`, because the replacements and open enum emission need code. Formatting the output with `cargo fmt` alone rather than adding `prettyplease`, so the project's `rustfmt.toml` stays the one formatting authority. Hand written value objects named by an `x-rust` key on each contract rather than a naming rule (such as an `Id` suffix), so a replacement is always explicit. `chrono` for `Timestamp` rather than `jiff`, as the more common crate that rusqlite supports. npm `uuid` for TS UUIDv7 generation rather than a hand rolled generator. Our own compat script rather than `oasdiff`, because the rule set is small and must cover JSON Schema and OpenAPI the same way. One `pos-types` crate with boundary modules rather than a crate per boundary, because the worker seeing till type names costs nothing, while extra crates add codegen targets. A typed `callCommand` wrapper with Zod parsing rather than tauri-specta, so commands keep the same single source as every other contract. A macro that records registered command names, so a missing Rust command fails a test rather than a click.

An independent cross check (another model) then reviewed the draft. Its fixes are folded into `index.md`: draft 07 `definitions` naming, unwrapping `allOf`, open enums kept as replaced definitions, metadata set after emit, hand written `NonNegativeMoney`, `ErrorCode` and `JobType`, strict parse, format and compare checks in Rust, a generated fixture dispatch, worker header edge cases, the lefthook and Turbo details, and a fuller compat gate (closure comparison, request and response direction, a true N−1 baseline, and a warning on a bump).

## Revision, 2026-12-21 (after verify and review)

**Compat gate baseline.** The first version compared against the newest `v*` tag whose protocol was lower than the current one. Testing with temporary tags showed the flaw: with an older release at protocol 0 and a newer one at protocol 1, the gate compared against the older one, skipped the release tills actually run, and let a removed field pass. Two options were weighed:
- **Newest `v*` tag, always (chosen).** Without a bump it is the release in the field, so any break fails. After a bump it is the N−1 release, so the comparison passes with the warning and names what the server must keep accepting. One baseline, never skips a deployed release.
- **Newest tag plus the newest tag of the previous protocol.** Stricter on paper, but after a bump every difference against N−1 is expected, so the second comparison mostly adds warning noise. Rejected.

**Deviations accepted from the build.** The fixture dispatch moved to `tests/support/` because Cargo builds every file directly in `tests/` as its own test crate. The codegen calls rustfmt itself, so `types:gen` is one step and `rustfmt.toml` stays the only authority. Open enums are emitted as `open_enum!` calls, which keeps generated code small and puts the serde logic in one tested macro. Description text beside a `$ref` is dropped, since the rule is to register a new contract when a use needs its own docs. The compat tests use `node:test` because the script sits outside any package. Rules 9 to 11 were added while building, to keep patterns, bounds and plain unions inside hand written value objects, where both languages check them.

**`PartialEq` kept, not dropped.** The build shipped structs holding value objects with only `Clone` and `Debug`, because typify assumes a replaced type implements nothing. The review showed this is a setting, not a limit, so the spec keeps the promise and adds a build task rather than weakening the rule.

**Integer cap recorded, guard deferred.** Unbounded generated integers reach 2^64 − 1 in Rust but stop at 2^53 − 1 in Zod. Fixing it now would change `SyncEnvelope` for no present gain, and doing nothing would leave the trap for feature 9's counters. The middle path: write the limit into the wire rules now and add a `SafeCount` value object before the first counter lands.

**Cross check of this revision (another model).** It confirmed the new baseline is right for an offline fleet and found gaps the builder would have had to decide alone, now settled in `index.md`: only release tags (`^v\d+\.\d+\.\d+$`) count, because git's version sort puts `v1.0.0-rc.1` after `v1.0.0` and a stray `vNext` could win; only tags reachable from HEAD count, so an abandoned branch tag cannot become the baseline; a bump must be exactly one, since the server keeps only N−1 and a jump would strand tills on the skipped protocol; a protocol that goes backwards fails with its own message; and `PartialEq` comes from a hand maintained per type trait table checked by bound assertions in `pos-types`. It also set the support window (one protocol back) in writing.

## Revision, 2026-12-21 (task 18 mechanism)

The trait table could not be built as written. In typify 0.11, the third argument of `with_replacement` accepts only `FromStr`, `Display` and `Default`, and a replaced type always counts as having just `Clone`, `Debug`, `Serialize` and `Deserialize`. The `x-rust-type` extension gives the same four. Three routes were weighed:
- **Per type `with_patch` (chosen).** Add `PartialEq` to every type typify generates, by name. A scratch run on the real contracts gave all 9 generated types `PartialEq`, with no duplicate derives. The patched `pos-types` compiled, passed its tests and clippy, and two parsed `SyncEnvelope` values compared with `==`. The cost is a name walk in the codegen, guarded by a check that every emitted derive has `PartialEq`.
- **Crate wide derive (rejected, does not work).** `typespace`'s `ForeignTrait::new` refuses `PartialEq` in any path form, because typespace models that trait. The alternative, `with_required_trait(PartialEq)`, makes every type need it, and generation fails because no replaced type claims it.
- **Patch `Eq` and `Hash` too, from a table keyed by contract id (rejected).** More code to keep in step, and no current consumer needs `Eq` or `Hash` on a composite payload. typify still adds them where every field allows it.

**Cross check of this revision (another model).** It confirmed the patch mechanism holds and found builder decisions the first draft left open, now settled in `index.md`: names must be PascalCase because typify converts them before lookup, the title walk skips value payloads and `x-rust` definitions, the guard walks tokens rather than text (so doc strings cannot fake a pass) and fails when it finds no derive, the guard is a public function with its own unit tests, and the self test schema is spelled out. It also suggested a simpler route, adding `PartialEq` to derives in typify's output after the fact. That was rejected: editing generated tokens is more fragile than typify's own patch setting, and the guard already catches any name the walk misses.

The bound assertions in `pos-types` stay. They no longer feed typify, but they give a clear failure if a value object drops a trait that the patched derives (and later consumers) rely on.
