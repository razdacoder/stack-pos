// covers: AC-12 (the typed callCommand wrapper parses every command result with its Zod contract)
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn<(cmd: string, args?: unknown) => Promise<unknown>>();
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const { commandErrorSchema } = await import('@stackpos/core');
const { callCommand, toCommandError, TillCommandError } = await import('./commands.js');

/** Runs a call that must reject, and returns the TillCommandError it rejected with. */
async function rejection(call: Promise<unknown>) {
  const reason: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(reason instanceof TillCommandError)) throw new Error(`expected a TillCommandError, got ${String(reason)}`);
  return reason;
}

const appInfo = { version: '0.0.0', os: 'linux', arch: 'x86_64' };

describe('callCommand', () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it('invokes the command by name with its args wrapped in `args`', async () => {
    invoke.mockResolvedValue(appInfo);

    await callCommand('app_info');

    expect(invoke).toHaveBeenCalledExactlyOnceWith('app_info', { args: {} });
  });

  it('returns the result once it matches the contract', async () => {
    invoke.mockResolvedValue(appInfo);

    await expect(callCommand('app_info')).resolves.toEqual(appInfo);
  });

  it('ignores unknown fields in the result (AC-8)', async () => {
    invoke.mockResolvedValue({ ...appInfo, newerField: true });

    await expect(callCommand('app_info')).resolves.toMatchObject(appInfo);
  });

  it('rejects a result that does not match the contract', async () => {
    invoke.mockResolvedValue({ version: '0.0.0', os: 'linux' });

    const error = await rejection(callCommand('app_info'));

    expect(error.body.code).toBe('invalid_command_result');
  });

  it('turns an ErrorBody rejected by Rust into a TillCommandError with the same body', async () => {
    const body = { code: 'till_locked', message: 'the till is locked', details: { by: 'shift' } };
    invoke.mockRejectedValue(body);

    const error = await rejection(callCommand('app_info'));

    expect(error.body).toEqual(body);
    expect(error.message).toBe('the till is locked');
  });
});

describe('toCommandError', () => {
  it('wraps a plain string rejection as an unexpected command error', () => {
    const error = toCommandError('command app_info not found');

    expect(error.body).toEqual({ code: 'unexpected_command_error', message: 'command app_info not found' });
  });

  it('keeps the message of a thrown Error', () => {
    const error = toCommandError(new Error('ipc closed'));

    expect(error.body).toEqual({ code: 'unexpected_command_error', message: 'ipc closed' });
  });

  it('treats an object with a bad error code as unexpected', () => {
    const error = toCommandError({ code: 'Not-Snake', message: 'x' });

    expect(error.body.code).toBe('unexpected_command_error');
  });

  it('returns a TillCommandError unchanged', () => {
    const original = new TillCommandError(commandErrorSchema.parse({ code: 'till_locked', message: 'locked' }));

    expect(toCommandError(original)).toBe(original);
  });
});
