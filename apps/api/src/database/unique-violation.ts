/** The name of the unique index a failed write broke, or `undefined` for any other error. */
export function violatedUnique(error: unknown): string | undefined {
  for (let current = error; current && typeof current === 'object'; current = Reflect.get(current, 'cause')) {
    if (Reflect.get(current, 'code') === '23505') {
      const constraint: unknown = Reflect.get(current, 'constraint');
      return typeof constraint === 'string' ? constraint : '';
    }
  }
  return undefined;
}
