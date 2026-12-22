/** Shown for a direct URL to a module that is off (spec 0004, AC-13). */
export function ModuleOff({ moduleKey }: { moduleKey: string }) {
  return (
    <main className="mx-auto max-w-xl p-8">
      <h1 className="text-2xl font-semibold">This module is off</h1>
      <p className="mt-2 text-sm text-neutral-600">
        The “{moduleKey}” module is not switched on for this business or branch. An owner can turn it on in settings.
      </p>
    </main>
  );
}
