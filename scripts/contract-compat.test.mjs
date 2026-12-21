// `node --test scripts/`: the N−1 compatibility rules (spec 0002, AC-13).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { compareContracts, compareOpenApi } from './contract-compat.mjs';

const ts = { type: 'string', pattern: '^ts$', 'x-boundary': 'value', 'x-rust': 'crate::Timestamp' };
const envelope = {
  type: 'object',
  'x-boundary': 'sync',
  properties: {
    protocolVersion: { type: 'integer', minimum: 1 },
    sentAt: { $ref: '#/definitions/Timestamp' },
    note: { type: 'string' },
  },
  required: ['protocolVersion', 'sentAt'],
};
const base = { 'x-protocol-version': 1, definitions: { Timestamp: ts, SyncEnvelope: envelope } };
const clone = () => structuredClone(base);

void test('identical documents have no breaking changes', () => {
  assert.deepEqual(compareContracts(base, clone()), []);
});

void test('adding an optional property is allowed', () => {
  const next = clone();
  next.definitions.SyncEnvelope.properties.extra = { type: 'string' };
  assert.deepEqual(compareContracts(base, next), []);
});

void test('removing, requiring, or loosening properties breaks', () => {
  const removed = clone();
  delete removed.definitions.SyncEnvelope.properties.note;
  assert.match(compareContracts(base, removed).join(), /note` removed/);

  const required = clone();
  required.definitions.SyncEnvelope.required.push('note');
  assert.match(compareContracts(base, required).join(), /made required/);

  const optional = clone();
  optional.definitions.SyncEnvelope.required = ['protocolVersion'];
  assert.match(compareContracts(base, optional).join(), /sentAt` made optional/);

  const addedRequired = clone();
  addedRequired.definitions.SyncEnvelope.properties.events = { type: 'string' };
  addedRequired.definitions.SyncEnvelope.required.push('events');
  assert.match(compareContracts(base, addedRequired).join(), /required property `events` added/);
});

void test('a change in a referenced type flags the sync contract', () => {
  const next = clone();
  next.definitions.Timestamp.pattern = '^other$';
  assert.match(compareContracts(base, next).join(), /SyncEnvelope.sentAt: `pattern` changed/);
});

void test('constraint changes in either direction break', () => {
  const next = clone();
  next.definitions.SyncEnvelope.properties.protocolVersion.minimum = 0;
  assert.match(compareContracts(base, next).join(), /minimum/);
});

void test('removing or moving a sync contract breaks', () => {
  const removed = clone();
  delete removed.definitions.SyncEnvelope;
  assert.match(compareContracts(base, removed).join(), /sync contract removed/);
  const moved = clone();
  moved.definitions.SyncEnvelope['x-boundary'] = 'worker';
  assert.match(compareContracts(base, moved).join(), /moved out/);
});

void test('closed enums break on any change; open enums only on removal', () => {
  const withEnums = clone();
  withEnums.definitions.SyncEnvelope.properties.kind = { type: 'string', enum: ['a', 'b'], title: 'Kind' };
  withEnums.definitions.SyncEnvelope.properties.method = { $ref: '#/definitions/Method' };
  withEnums.definitions.Method = {
    anyOf: [{ type: 'string', enum: ['cash'] }, { type: 'string' }],
    'x-open-enum': true,
    'x-boundary': 'sync',
  };
  const added = structuredClone(withEnums);
  added.definitions.SyncEnvelope.properties.kind.enum.push('c');
  added.definitions.Method.anyOf[0].enum.push('card');
  const out = compareContracts(withEnums, added).join();
  assert.match(out, /`c` added to a closed enum/);
  assert.doesNotMatch(out, /card/);

  const removed = structuredClone(withEnums);
  removed.definitions.Method.anyOf[0].enum = [];
  assert.match(compareContracts(withEnums, removed).join(), /open enum value `cash` removed/);
});

void test('union variants added or removed break', () => {
  const variant = (tag) => ({
    type: 'object',
    title: tag,
    properties: { type: { type: 'string', const: tag } },
    required: ['type'],
  });
  const withUnion = clone();
  withUnion.definitions.SyncEnvelope.properties.body = { title: 'Body', oneOf: [variant('a'), variant('b')] };
  const added = structuredClone(withUnion);
  added.definitions.SyncEnvelope.properties.body.oneOf.push(variant('c'));
  assert.match(compareContracts(withUnion, added).join(), /variant `c` added/);
  const removed = structuredClone(withUnion);
  removed.definitions.SyncEnvelope.properties.body.oneOf.pop();
  assert.match(compareContracts(withUnion, removed).join(), /variant `b` removed/);
});

void test('worker and tauri contracts are not guarded', () => {
  const before = {
    definitions: { WorkerHealth: { type: 'object', 'x-boundary': 'worker', properties: { a: { type: 'string' } } } },
  };
  const after = { definitions: { WorkerHealth: { type: 'object', 'x-boundary': 'worker', properties: {} } } };
  assert.deepEqual(compareContracts(before, after), []);
});

const api = (op) => ({ paths: { '/api/v1/sync': { post: op } }, components: { schemas: {} } });
const op = (extra = {}) => ({
  tags: ['till'],
  requestBody: {
    content: {
      'application/json': { schema: { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] } },
    },
  },
  responses: {
    200: {
      content: {
        'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] } },
      },
    },
  },
  ...extra,
});

void test('OpenAPI: only till tagged operations are guarded', () => {
  const before = api({ ...op(), tags: ['status'] });
  assert.deepEqual(compareOpenApi(before, { paths: {} }), []);
  assert.match(compareOpenApi(api(op()), { paths: {} }).join(), /till operation removed/);
});

void test('OpenAPI: requests break on a new required field, responses on a removed or optional one', () => {
  const reqAdded = op();
  reqAdded.requestBody.content['application/json'].schema.properties.b = { type: 'string' };
  reqAdded.requestBody.content['application/json'].schema.required.push('b');
  assert.match(compareOpenApi(api(op()), api(reqAdded)).join(), /request: required property `b` added/);

  const reqRemoved = op();
  delete reqRemoved.requestBody.content['application/json'].schema.properties.a;
  reqRemoved.requestBody.content['application/json'].schema.required = [];
  assert.deepEqual(compareOpenApi(api(op()), api(reqRemoved)), []);

  const resOptional = op();
  resOptional.responses[200].content['application/json'].schema.required = [];
  assert.match(compareOpenApi(api(op()), api(resOptional)).join(), /200: property `ok` made optional/);

  const codes = op({ responses: { 201: {} } });
  assert.match(compareOpenApi(api(op()), api(codes)).join(), /status codes changed/);
});

void test('the gate fails, not passes, when git cannot be read', () => {
  const run = spawnSync(process.execPath, ['scripts/check-contract-compat.mjs'], {
    encoding: 'utf8',
    env: { ...process.env, GIT_DIR: '/nonexistent-stackpos-git-dir' },
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /git .* failed/);
});
