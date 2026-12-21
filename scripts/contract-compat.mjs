// N−1 compatibility rules for till facing contracts (spec 0002, Compatibility rules).
// Pure functions over parsed JSON, so they can be tested without git. The CLI is check-contract-compat.mjs.

const isNode = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Resolves a `$ref` against a lookup of named schemas, following chains. */
function resolve(node, lookup, seen = new Set()) {
  if (!isNode(node) || typeof node.$ref !== 'string') return node;
  if (seen.has(node.$ref)) return node;
  seen.add(node.$ref);
  return resolve(lookup(node.$ref) ?? {}, lookup, seen);
}

const typeOf = (n) => JSON.stringify(n.type ?? null);
const SCALAR_KEYS = [
  'format',
  'pattern',
  'const',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
];

/**
 * Compares two schema nodes, both directions (a till at N−1 pushes to a server at N and reads its answers).
 * `direction` narrows the property rules for OpenAPI: 'request' (old clients send, new server reads) or
 * 'response' (new server sends, old clients read); 'both' applies every rule.
 */
export function compareNodes(before, after, ctx, path, direction = 'both', seen = new Set()) {
  const a = resolve(before, ctx.lookupBefore);
  const b = resolve(after, ctx.lookupAfter);
  const key = `${JSON.stringify(a)}|${JSON.stringify(b)}`;
  if (seen.has(key)) return;
  seen.add(key);
  const breaking = (message) => ctx.out.push(`${path}: ${message}`);

  if (!isNode(a) || !isNode(b)) {
    if (JSON.stringify(a) !== JSON.stringify(b)) breaking('schema changed');
    return;
  }

  // Open enums: values may be added, never removed.
  if (a['x-open-enum'] || b['x-open-enum']) {
    if (!(a['x-open-enum'] && b['x-open-enum'])) {
      breaking('changed between an open and a closed enum');
      return;
    }
    const was = a.anyOf?.[0]?.enum ?? [];
    const now = new Set(b.anyOf?.[0]?.enum ?? []);
    for (const value of was) if (!now.has(value)) breaking(`open enum value \`${value}\` removed`);
    return;
  }

  if (typeOf(a) !== typeOf(b)) breaking(`type changed from ${typeOf(a)} to ${typeOf(b)}`);
  for (const k of SCALAR_KEYS) {
    if (JSON.stringify(a[k]) !== JSON.stringify(b[k]))
      breaking(`\`${k}\` changed from ${JSON.stringify(a[k])} to ${JSON.stringify(b[k])}`);
  }

  // Closed enums: any change breaks one side.
  if (Array.isArray(a.enum) || Array.isArray(b.enum)) {
    const was = new Set(a.enum ?? []);
    const now = new Set(b.enum ?? []);
    for (const v of was) if (!now.has(v)) breaking(`enum value \`${v}\` removed`);
    for (const v of now) if (!was.has(v)) breaking(`enum value \`${v}\` added to a closed enum`);
  }

  // Tagged unions: compare variants by their `type` tag.
  const variants = (n) => {
    const list = n.oneOf ?? n.anyOf;
    if (!Array.isArray(list)) return null;
    const map = new Map();
    list.forEach((v, i) => {
      const r = resolve(v, n === a ? ctx.lookupBefore : ctx.lookupAfter);
      map.set(r?.properties?.type?.const ?? `#${i}`, r);
    });
    return map;
  };
  const va = variants(a);
  const vb = variants(b);
  if (va || vb) {
    if (!va || !vb) breaking('changed to or from a union');
    else {
      for (const tag of va.keys()) if (!vb.has(tag)) breaking(`union variant \`${tag}\` removed`);
      for (const tag of vb.keys()) if (!va.has(tag)) breaking(`union variant \`${tag}\` added`);
      for (const [tag, v] of va) if (vb.has(tag)) compareNodes(v, vb.get(tag), ctx, `${path}<${tag}>`, direction, seen);
    }
  }

  // Objects.
  const pa = isNode(a.properties) ? a.properties : null;
  const pb = isNode(b.properties) ? b.properties : null;
  if (pa || pb) {
    const ra = new Set(a.required ?? []);
    const rb = new Set(b.required ?? []);
    const props = new Set([...Object.keys(pa ?? {}), ...Object.keys(pb ?? {})]);
    for (const p of props) {
      const inA = pa && p in pa;
      const inB = pb && p in pb;
      const reqA = ra.has(p);
      const reqB = rb.has(p);
      if (inA && !inB && direction !== 'request') breaking(`property \`${p}\` removed`);
      if (!inA && inB && reqB && direction !== 'response') breaking(`required property \`${p}\` added`);
      if (inA && inB) {
        if (!reqA && reqB && direction !== 'response') breaking(`property \`${p}\` made required`);
        if (reqA && !reqB && direction !== 'request') breaking(`property \`${p}\` made optional`);
        compareNodes(pa[p], pb[p], ctx, `${path}.${p}`, direction, seen);
      }
    }
  }

  // Arrays and maps.
  if (a.items || b.items) compareNodes(a.items ?? {}, b.items ?? {}, ctx, `${path}[]`, direction, seen);
  if (isNode(a.additionalProperties) || isNode(b.additionalProperties)) {
    compareNodes(a.additionalProperties ?? {}, b.additionalProperties ?? {}, ctx, `${path}{}`, direction, seen);
  }
}

/** Breaking changes between two contracts documents, for every `sync` definition and what it reaches. */
export function compareContracts(before, after) {
  const defsBefore = before?.definitions ?? {};
  const defsAfter = after?.definitions ?? {};
  const byRef = (defs) => (ref) => defs[ref.replace('#/definitions/', '')];
  const ctx = { out: [], lookupBefore: byRef(defsBefore), lookupAfter: byRef(defsAfter) };
  for (const [id, def] of Object.entries(defsBefore)) {
    if (def['x-boundary'] !== 'sync') continue;
    const now = defsAfter[id];
    if (!now) ctx.out.push(`${id}: sync contract removed`);
    else if (now['x-boundary'] !== 'sync') ctx.out.push(`${id}: moved out of the sync boundary`);
    else compareNodes(def, now, ctx, id);
  }
  return ctx.out;
}

const METHODS = ['get', 'put', 'post', 'delete', 'patch', 'head', 'options'];

function tillOperations(doc) {
  const ops = new Map();
  for (const [path, item] of Object.entries(doc?.paths ?? {})) {
    for (const method of METHODS) {
      const op = item?.[method];
      if (op?.tags?.includes('till')) ops.set(`${method.toUpperCase()} ${path}`, op);
    }
  }
  return ops;
}

/** Breaking changes between two OpenAPI documents, for operations tagged `till`. */
export function compareOpenApi(before, after) {
  const byRef = (doc) => (ref) => doc?.components?.schemas?.[ref.replace('#/components/schemas/', '')];
  const ctx = { out: [], lookupBefore: byRef(before), lookupAfter: byRef(after) };
  const opsBefore = tillOperations(before);
  const opsAfter = tillOperations(after);
  for (const [name, op] of opsBefore) {
    const now = opsAfter.get(name);
    if (!now) {
      ctx.out.push(`${name}: till operation removed (or its method or path changed)`);
      continue;
    }
    const codesBefore = Object.keys(op.responses ?? {}).sort();
    const codesAfter = Object.keys(now.responses ?? {}).sort();
    if (JSON.stringify(codesBefore) !== JSON.stringify(codesAfter)) {
      ctx.out.push(`${name}: response status codes changed from ${codesBefore.join(',')} to ${codesAfter.join(',')}`);
    }
    const params = (o) => new Map((o.parameters ?? []).map((p) => [`${p.in}:${p.name}`, p]));
    const pa = params(op);
    const pb = params(now);
    for (const [k, p] of pb) {
      if (!pa.has(k) && p.required) ctx.out.push(`${name}: required parameter \`${k}\` added`);
      if (pa.has(k)) {
        if (!pa.get(k).required && p.required) ctx.out.push(`${name}: parameter \`${k}\` made required`);
        compareNodes(pa.get(k).schema ?? {}, p.schema ?? {}, ctx, `${name} param ${k}`, 'request');
      }
    }
    const body = (o) => o.requestBody?.content?.['application/json']?.schema;
    if (body(op) || body(now)) {
      if (!body(op) && now.requestBody?.required) ctx.out.push(`${name}: required request body added`);
      else compareNodes(body(op) ?? {}, body(now) ?? {}, ctx, `${name} request`, 'request');
    }
    for (const code of codesBefore) {
      const sa = op.responses?.[code]?.content?.['application/json']?.schema;
      const sb = now.responses?.[code]?.content?.['application/json']?.schema;
      if (sa || sb) compareNodes(sa ?? {}, sb ?? {}, ctx, `${name} ${code}`, 'response');
    }
  }
  return ctx.out;
}

const RELEASE_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;

/**
 * The newest release tag, or null. Only `vMAJOR.MINOR.PATCH` tags count: prereleases (`v1.0.0-rc.1`) and any
 * other `v*` tag are ignored, because tills ship only from releases. Ordered by the numeric parts, so
 * `v1.10.0` is newer than `v1.9.0`. The caller passes only tags reachable from HEAD.
 */
export function pickBaseline(tags) {
  const releases = tags
    .map((tag) => ({ tag, match: RELEASE_TAG.exec(tag) }))
    .filter((entry) => entry.match !== null)
    .map(({ tag, match }) => ({ tag, parts: match.slice(1, 4).map(Number) }));
  releases.sort((a, b) => b.parts[0] - a.parts[0] || b.parts[1] - a.parts[1] || b.parts[2] - a.parts[2]);
  return releases[0]?.tag ?? null;
}

/**
 * The gate's outcome, per the Verdicts table in spec 0002: `{ code, level, message }`, where `level` is
 * `log`, `warn` or `error`. `baseProtocol` is the baseline's `x-protocol-version` (0 when it has none).
 */
export function verdict(baseProtocol, currentProtocol, breaking, reportOnly) {
  const list = breaking.map((b) => `  - ${b}`).join('\n');
  if (reportOnly) {
    return breaking.length === 0
      ? { code: 0, level: 'log', message: 'contracts: no breaking changes.' }
      : { code: 0, level: 'log', message: `contracts: breaking changes (allowed before the first release):\n${list}` };
  }
  if (currentProtocol < baseProtocol) {
    return {
      code: 1,
      level: 'error',
      message: `contracts: protocol went backwards from ${baseProtocol} to ${currentProtocol}.`,
    };
  }
  if (currentProtocol > baseProtocol + 1) {
    return {
      code: 1,
      level: 'error',
      message: `contracts: protocol jumped from ${baseProtocol} to ${currentProtocol}; bump by one, the server keeps only N−1.`,
    };
  }
  if (breaking.length === 0) return { code: 0, level: 'log', message: 'contracts: no breaking changes.' };
  if (currentProtocol === baseProtocol + 1) {
    return {
      code: 0,
      level: 'warn',
      message:
        `\n!!! WARNING: breaking changes allowed by protocol bump (${baseProtocol} → ${currentProtocol}).\n` +
        `!!! The server must keep accepting protocol ${baseProtocol} (N−1) for these:\n${list}\n`,
    };
  }
  return {
    code: 1,
    level: 'error',
    message:
      `contracts: breaking changes for tills on the newest release:\n${list}\n` +
      'Make the change additive (optional fields, new contracts), or bump PROTOCOL_VERSION by one in ' +
      'packages/core/src/contracts/sync/protocol.ts and handle both versions on the server.',
  };
}
