/** A value object rejected its input (bad money, ID, timestamp or code). Core's one typed error. */
export class ValueError extends Error {
  override readonly name = 'ValueError';

  constructor(
    /** Machine readable reason, lowercase snake_case. */
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
