// A stand in for the Nest API during the dashboard browser tests (spec 0005, AC-20, AC-22). It answers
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
  json(response, 503, { error: { code: 'unavailable', message: 'fake API' } });
}).listen(PORT, '127.0.0.1');
