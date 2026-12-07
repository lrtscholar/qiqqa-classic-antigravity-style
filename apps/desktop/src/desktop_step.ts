/**
 * Runs one desktop command for a user action and reports a failure in plain words, so callers
 * only show a success message when the command really succeeded.
 */
export type DesktopStepResult<T> = { ok: true; value: T } | { ok: false; error: string };

export function describeDesktopError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : JSON.stringify(err);
  return (raw || 'unknown error').replace(/^Error:\s*/, '').slice(0, 240);
}

export async function runDesktopStep<T>(
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<T>,
  cmd: string,
  args: Record<string, unknown> | undefined,
  what: string,
  report: (message: string) => void
): Promise<DesktopStepResult<T>> {
  try {
    return { ok: true, value: await invoke(cmd, args) };
  } catch (err) {
    const error = describeDesktopError(err);
    report(`Could not ${what}: ${error}`);
    return { ok: false, error };
  }
}
