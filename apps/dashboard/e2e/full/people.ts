/** Who the full run sets up and signs in as. */
export const owner = { name: 'Ada Obi', email: 'ada@full-run.test', password: 'quiet harbour lantern', pin: '482915' };

/** A value the run passes from the Rust test. */
export function given(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set: this file is run by app_run.rs`);
  return value;
}
