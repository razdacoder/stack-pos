// A stand in for the Nest API during the dashboard browser tests (spec 0005, AC-20). It answers the
// branding read with a business accent only when the forwarded cookie asks for it, and fails
// otherwise, so one server covers both the branded render and the fallback to the defaults.
import { createServer } from 'node:http';

const branded = {
  name: 'Ada Stores',
  locale: 'en-NG',
  currencyCode: 'NGN',
  currencyMinorUnitDigits: 2,
  accent: '#e11d48',
  logo: null,
  configured: true,
};

createServer((request, response) => {
  if (request.url === '/api/v1/branding' && (request.headers.cookie ?? '').includes('fake_api=branded')) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(branded));
    return;
  }
  response.writeHead(503, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ error: { code: 'unavailable', message: 'fake API' } }));
}).listen(Number(process.env.PORT ?? 3990), '127.0.0.1');
