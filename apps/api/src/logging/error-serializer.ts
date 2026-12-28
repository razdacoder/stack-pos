import { DrizzleQueryError } from 'drizzle-orm';
import pg from 'pg';
import { stdSerializers } from 'pino';

/** The error, whatever caused it, and whatever it collects. */
function* chainOf(error: unknown, seen = new Set<unknown>()): Generator<Error> {
  if (!(error instanceof Error) || seen.has(error)) return;
  seen.add(error);
  yield error;
  yield* chainOf(error.cause, seen);
  if (error instanceof AggregateError) for (const inner of error.errors) yield* chainOf(inner, seen);
}

/** Where the error was thrown, without the message that a stack starts with. */
function framesOf({ message, stack }: Error): string | undefined {
  const at = stack?.lastIndexOf(message) ?? -1;
  return message === '' || at < 0 ? undefined : stack?.slice(at + message.length).trim();
}

/**
 * How an error looks in the logs. Postgres quotes whole rows in the `detail` of an error, and Drizzle can quote the
 * values of a query, so only known safe parts of a database error get there: a log holds no payload, token, pairing
 * code or note (spec 0008). The query itself holds placeholders, not values.
 */
export function serializeError(value: unknown): unknown {
  // pino-http hands over what pino made of the error, with the error itself in `raw`.
  const raw: unknown = typeof value === 'object' && value !== null && 'raw' in value ? value.raw : undefined;
  const error = raw instanceof Error ? raw : value;
  if (!(error instanceof Error)) return value;
  const chain = [...chainOf(error)];
  if (!chain.some((each) => each instanceof DrizzleQueryError || each instanceof pg.DatabaseError)) {
    return stdSerializers.err(error);
  }
  const fault = chain.find((each) => each instanceof pg.DatabaseError);
  const query = chain.find((each) => each instanceof DrizzleQueryError)?.query;
  const code = chain.map((each): unknown => Reflect.get(each, 'code')).find((each) => typeof each === 'string');
  return {
    type: error.name,
    message: 'A database query failed',
    code,
    constraint: fault?.constraint,
    table: fault?.table,
    column: fault?.column,
    query,
    stack: framesOf(error),
  };
}
