// A stand in for the Nest API during the dashboard browser tests (spec 0005, AC-20, AC-22). Someone is always signed in,
// unless the cookie says otherwise: `fake_api=empty` has no shop yet, `signed_out` has no session, and `down` answers
// nothing useful at all (spec 0009). It answers
// the branding read with a business accent only when the forwarded cookie asks for it, and fails
// otherwise, so one server covers both the branded render and the fallback to the defaults. For a
// branded caller it also takes a logo upload and removal, and serves the logo image.
import { createServer } from 'node:http';
import { crc32, deflateSync } from 'node:zlib';

const PORT = Number(process.env.PORT ?? 3990);
const LOGO_URL = `http://127.0.0.1:${PORT}/logo.png`;

/** A real 160 by 64 PNG in the default teal, so the header can show it. */
function tealPng(width, height) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, Buffer.from([0x0f, 0x76, 0x6e]))]);
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const png = tealPng(160, 64);
let logo = null;

const branded = () => ({
  name: 'Ada Stores',
  locale: 'en-NG',
  currencyCode: 'NGN',
  currencyMinorUnitDigits: 2,
  accent: '#e11d48',
  logo,
  configured: true,
  logoUploads: true,
});

// Tills for a branded caller (spec 0008, AC-26): one healthy, one in trouble, and any the test adds.
const branch = { id: 'b1', name: 'Yaba', code: 'YAB' };
/** What receipts say about each branch (spec 0010). */
const branchDetails = [
  {
    ...branch,
    address: '12 Herbert Macaulay Way, Yaba, Lagos',
    phoneNumber: '0803 000 0000',
    receiptFooter: 'Thank you for shopping with us',
    version: '10',
  },
  { id: 'b2', name: 'Ikeja', code: 'IKJ', address: null, phoneNumber: null, receiptFooter: null, version: '20' },
];
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const aTill = (change) => ({
  id: 't1',
  code: 'T01',
  name: 'Front counter',
  branch,
  state: 'active',
  codeExpiresAt: null,
  pairedAt: ago(9_000),
  lastSeenAt: ago(0),
  lastPushAt: ago(1),
  lastPullAt: ago(0),
  unsentCount: 0,
  oldestUnsentAt: null,
  appVersion: '0.1.0',
  os: 'windows',
  clockDriftMs: 0,
  parkedCount: 0,
  recoveryUntil: null,
  replacedByCode: null,
  ...change,
});
const tills = [
  aTill(),
  aTill({
    id: 't2',
    code: 'T02',
    name: 'Drive through',
    lastSeenAt: ago(1_700),
    unsentCount: 14,
    oldestUnsentAt: ago(1_700),
    clockDriftMs: 540_000,
    parkedCount: 2,
  }),
  aTill({ id: 't3', code: 'T03', name: 'Old laptop', state: 'revoked', unsentCount: 3, oldestUnsentAt: ago(600) }),
];

const owner = {
  id: 'u1',
  name: 'Ada',
  roleKey: 'owner',
  permissions: [
    'branches.manage',
    'branding.manage',
    'catalog.manage',
    'modules.manage',
    'orders.view',
    'staff.manage',
    'system.restart',
    'tills.manage',
    'tills.recover',
  ],
};
const businessTypes = [
  { key: 'one', name: 'First kind', available: true },
  { key: 'two', name: 'Second kind', available: false },
];

const json = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
};

const readBody = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks)));
  });

createServer(async (request, response) => {
  const isBranded = (request.headers.cookie ?? '').includes('fake_api=branded');
  if (request.url === '/logo.png') {
    response.writeHead(200, { 'content-type': 'image/png' });
    response.end(png);
    return;
  }
  const mode = /fake_api=(\w+)/.exec(request.headers.cookie ?? '')?.[1];
  if (mode !== 'down' && request.url === '/api/v1/auth/me') {
    if (mode === 'empty' || mode === 'signed_out') {
      json(response, 401, { error: { code: 'not_signed_in', message: 'Sign in first' } });
    } else {
      json(response, 200, { user: owner });
    }
    return;
  }
  if (mode !== 'down' && request.url === '/api/v1/setup') {
    json(response, 200, { done: mode !== 'empty', ready: mode !== 'empty', codeConfigured: true, businessTypes });
    return;
  }
  if (isBranded && request.url === '/api/v1/branding' && request.method === 'GET') {
    json(response, 200, branded());
    return;
  }
  if (isBranded && request.url === '/api/v1/branding/logo' && request.method === 'POST') {
    const body = await readBody(request);
    const isMultipart = (request.headers['content-type'] ?? '').startsWith('multipart/form-data');
    if (!isMultipart || !body.includes('name="file"')) {
      json(response, 422, { error: { code: 'validation_failed', message: 'Send one file' } });
      return;
    }
    logo = { url: LOGO_URL, mime: 'image/png', width: 160, height: 64 };
    json(response, 200, branded());
    return;
  }
  if (isBranded && request.url === '/api/v1/branding/logo' && request.method === 'DELETE') {
    logo = null;
    json(response, 200, branded());
    return;
  }
  if (isBranded && request.url === '/api/v1/branches') {
    json(response, 200, { branches: [branch] });
    return;
  }
  if (isBranded && request.url === '/api/v1/branches/details') {
    json(response, 200, { branches: branchDetails });
    return;
  }
  if (isBranded && request.url?.startsWith('/api/v1/branches/') && request.method === 'PUT') {
    const { version, ...form } = JSON.parse(await readBody(request));
    const at = branchDetails.findIndex(({ id }) => request.url.endsWith(`/${id}`));
    if (branchDetails[at].version !== version) {
      const details = { branch: branchDetails[at] };
      json(response, 409, { error: { code: 'branch_changed', message: 'Changed', details } });
      return;
    }
    const empty = { address: null, phoneNumber: null, receiptFooter: null };
    branchDetails[at] = { ...branchDetails[at], ...empty, ...form, version: String(Number(version) + 1) };
    json(response, 200, branchDetails[at]);
    return;
  }
  if (isBranded && request.url === '/api/v1/tills' && request.method === 'GET') {
    json(response, 200, { tills });
    return;
  }
  if (isBranded && request.url === '/api/v1/tills' && request.method === 'POST') {
    const { name } = JSON.parse(await readBody(request));
    const expiresAt = ago(-15);
    const till = aTill({ id: `t${tills.length + 1}`, code: `T0${tills.length + 1}`, name, state: 'waiting' });
    tills.push({
      ...till,
      codeExpiresAt: expiresAt,
      unsentCount: null,
      appVersion: null,
      os: null,
      clockDriftMs: null,
    });
    json(response, 201, { till, pairingCode: 'K7QP-3WMX', expiresAt });
    return;
  }
  json(response, 503, { error: { code: 'unavailable', message: 'fake API' } });
}).listen(PORT, '127.0.0.1');
