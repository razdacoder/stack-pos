// The only place the webview calls Tauri's invoke() (spec 0002). Every command's args and result
// are Zod contracts in @stackpos/core, so the Rust side and the webview cannot drift apart.
import { invoke } from '@tauri-apps/api/core';
import { commandErrorSchema, tauriCommands, type CommandError, type TauriCommandName } from '@stackpos/core';
import type { z } from 'zod';

type Commands = typeof tauriCommands;
type ArgsOf<K extends TauriCommandName> = z.input<Commands[K]['args']>;
type ResultOf<K extends TauriCommandName> = z.infer<Commands[K]['result']>;

/** A failed command: the Rust side's ErrorBody, or a wrapped unexpected rejection. */
export class TillCommandError extends Error {
  override readonly name = 'TillCommandError';
  constructor(readonly body: CommandError) {
    super(body.message);
  }
}

/** Turns whatever a command rejected with into a TillCommandError. */
export function toCommandError(reason: unknown): TillCommandError {
  if (reason instanceof TillCommandError) return reason;
  const parsed = commandErrorSchema.safeParse(reason);
  if (parsed.success) return new TillCommandError(parsed.data);
  const message = reason instanceof Error ? reason.message : String(reason);
  return new TillCommandError({ code: 'unexpected_command_error', message } as CommandError);
}

/** Calls a Tauri command and parses its result with the command's Zod contract. */
export async function callCommand<K extends TauriCommandName>(
  name: K,
  ...rest: Record<string, never> extends ArgsOf<K> ? [args?: ArgsOf<K>] : [args: ArgsOf<K>]
): Promise<ResultOf<K>> {
  const args = rest[0] ?? {};
  let raw: unknown;
  try {
    raw = await invoke(name, { args });
  } catch (reason) {
    throw toCommandError(reason);
  }
  const parsed = tauriCommands[name].result.safeParse(raw);
  if (!parsed.success) {
    throw new TillCommandError({
      code: 'invalid_command_result',
      message: `${name} returned a value that does not match its contract`,
    } as CommandError);
  }
  return parsed.data as ResultOf<K>;
}
