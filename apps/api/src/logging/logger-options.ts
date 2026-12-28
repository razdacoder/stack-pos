import type { Options } from 'pino-http';
import type { Env } from '../config/env.js';
import { serializeError } from './error-serializer.js';

/** How this process logs: JSON lines, without credentials or the values of a failed query. */
export function loggerOptions(env: Env): Options {
  return {
    level: env.LOG_LEVEL,
    base: { role: env.APP_ROLE, version: env.APP_VERSION },
    redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
    // `err` is where pino puts an error logged on its own, `error` where our own log lines put it.
    serializers: { err: serializeError, error: serializeError },
    autoLogging: { ignore: (req) => /\/(healthz|readyz)$/.test(req.url ?? '') },
    ...(env.NODE_ENV === 'development' ? { transport: { target: 'pino-pretty', options: { singleLine: true } } } : {}),
  };
}
