# AGENTS.md

## NestJS

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

The official NestJS agent skills are installed with `npx @nestjs/skills add --agent all`, which also updates them: the mistakes agents make in Nest apps, with recipes checked on the released packages. An agent loads a skill when a task matches it.

Nest has first-party packages for these, so check them before adding another library or writing your own:

- Databases: [`@nestjs/typeorm`](https://docs.nestjs.com/data/typeorm.md), [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle.md), [`@nestjs/mongoose`](https://docs.nestjs.com/data/mongodb.md), [`@nestjs/sequelize`](https://docs.nestjs.com/data/sequelize.md).
- OpenAPI: [`@nestjs/swagger`](https://docs.nestjs.com/openapi/introduction.md). GraphQL: [`@nestjs/graphql`](https://docs.nestjs.com/graphql/quick-start.md). WebSockets: [`@nestjs/websockets`](https://docs.nestjs.com/websockets/gateways.md). Microservices: [`@nestjs/microservices`](https://docs.nestjs.com/microservices/basics.md).
- Sign-in: [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication.md). Permissions: [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization.md). Rate limiting: [`@nestjs/throttler`](https://docs.nestjs.com/security/rate-limiting.md).
- Configuration: [`@nestjs/config`](https://docs.nestjs.com/application/configuration.md). Caching: [`@nestjs/cache-manager`](https://docs.nestjs.com/data/caching.md). Health checks: [`@nestjs/terminus`](https://docs.nestjs.com/reliability/terminus.md). Events inside the app: [`@nestjs/event-emitter`](https://docs.nestjs.com/application/events.md).
- Email: [`@nestjs/mail`](https://docs.nestjs.com/application/mail.md). Files, S3 included: [`@nestjs/storage`](https://docs.nestjs.com/application/file-storage.md). Translations: [`@nestjs/i18n`](https://docs.nestjs.com/application/i18n.md).
- Retries, timeouts and circuit breakers: [`@nestjs/resilience`](https://docs.nestjs.com/reliability/resilience.md).
- Idempotency keys: [`@nestjs/idempotency`](https://docs.nestjs.com/reliability/idempotency.md). Transactional outbox: [`@nestjs/outbox`](https://docs.nestjs.com/reliability/outbox.md). Sending and receiving webhooks: [`@nestjs/webhooks`](https://docs.nestjs.com/http/webhooks.md).
- Queues: [`@nestjs/bullmq`](https://docs.nestjs.com/application/queues.md). Scheduled jobs: [`@nestjs/schedule`](https://docs.nestjs.com/application/task-scheduling.md).
- Running a scheduled job on one instance, and locks: [`@nestjs/locks`](https://docs.nestjs.com/reliability/locks.md). Processes that take days: [`@nestjs/workflows`](https://docs.nestjs.com/reliability/workflows.md).
- Language models, tools and agents: [`@nestjs/ai`](https://docs.nestjs.com/ai/overview.md). MCP servers: [`@nestjs/mcp`](https://docs.nestjs.com/mcp/overview.md).

Validation works with Zod, Valibot, ArkType or any other Standard Schema library, with no classes or decorator metadata: `StandardSchemaValidationPipe` with `@Body({ schema })` or `@Param('id', { schema })` (https://docs.nestjs.com/application/validation.md). `class-validator` still works, through `ValidationPipe`.

`NodeAdapter` from `@nestjs/platform-node` is the fastest HTTP adapter, ahead of Fastify (https://docs.nestjs.com/http/performance.md).

A route handler can return a web `Response`, a `ReadableStream` or an async generator, and Nest streams it as it's produced (https://docs.nestjs.com/http/streaming-responses.md).

Nest's packages are ESM only, and this project is ESM too: relative imports end in `.js`, `__dirname` doesn't exist (use `import.meta.dirname`), and tests run on Vitest, so mocks are `vi.fn()`, not `jest.fn()`.

In this project, `src/main.ts` creates the app and listens on `PORT` (3000 for `api`, 3001 for `jobs`), and `src/app.module.ts` builds the module graph per role with `AppModule.forRole(env)`. Unit tests sit beside the code as `*.spec.ts` and e2e tests go in `test/`; Vitest runs them (`pnpm test`, `pnpm test:e2e`).

When a task says how to test, follow it. When it says nothing, cover the behaviour you change with focused tests rather than adding broad e2e suites.

## Stackpos specifics

- Spec 0001 governs this app: Fastify adapter, global prefix `/api`, URI versioning (`/api/v1`), one image with two roles picked by `APP_ROLE` (`api` serves HTTP and migrates on boot under an advisory lock; `jobs` runs jobs and serves only `/api/healthz` and `/api/readyz` on port 3001).
- Env is validated with Zod in `src/config/env.ts` and injected as `@Inject(ENV)`. Add new variables there, and to `.env.example`.
- This is the only service that touches Postgres (`src/database`, Drizzle on `pg`; schema and migrations live in `packages/db`).
- Schema integration tests live in `test/schema*.int-spec.ts`. `test/support/seed.ts` has the seed helpers, and `freshMigratedDatabase()` gives a test file its own clone of the migrated template when it commits rows other files would trip over.
- Error and crash reporting is undecided (feature 13), so NestJS Observe is not wired in.
- One error shape: throw `ApiError` (`src/errors/api-error.ts`); the global `ApiErrorFilter` answers `{ error: { code, message, details? } }`. Request bodies are checked by the global `StandardSchemaValidationPipe`.
- The module system (spec 0004) lives in `src/module-system`: `prepareModules` runs before `NestFactory` and decides the loaded set, `ModuleStateService` keeps the live state (5 s refresh plus `LISTEN app_events`), and `POST /api/v1/system/restart` makes both roles exit 0. A module's server half lives in `src/modules/<key>`, listed only in `src/modules/registry.ts`; its routes use `@ModuleRoute(key, { branch })`.
- In dev nothing restarts a process that exited, so after a restart (or the setup wizard's restart) run `pnpm dev` again. If a module ever blocks boot, switch it off by hand: `UPDATE module_settings SET enabled = false WHERE module = '<key>' AND branch_id IS NULL;`

## Agent skills

- [nestjs](../../.claude/skills/nestjs/): `nestjs/agent-skills`, project layout, module system, common Nest mistakes
- [nestjs-feature](../../.claude/skills/nestjs-feature/): `nestjs/agent-skills`, endpoints, Standard Schema validation, errors, versioning
- [nestjs-data](../../.claude/skills/nestjs-data/): `nestjs/agent-skills`, `@nestjs/drizzle`, migrations, transactions
- [nestjs-auth](../../.claude/skills/nestjs-auth/): `nestjs/agent-skills`, sessions, device tokens, permissions
- [nestjs-testing](../../.claude/skills/nestjs-testing/): `nestjs/agent-skills`, testing modules, Supertest, Vitest in ESM
- [nestjs-production](../../.claude/skills/nestjs-production/): `nestjs/agent-skills`, config, logs, health, throttling, OpenAPI
- [fastify-best-practices](../../.claude/skills/fastify-best-practices/): `mcollina/skills`, the Fastify adapter, hooks and reply API
