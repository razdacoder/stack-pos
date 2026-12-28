import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { useCallback, useMemo, useState } from 'react';
import { restartSystem } from '../module-host/modules-api';
import { unreachable } from '../server/answer';
import { checkSetupCode, createShop, getSetup } from '../setup/setup-api';
import { SetupWizard, type SetupActions } from '../setup/SetupWizard';
import { StartingPage } from '../setup/StartingPage';
import { RetryPage } from '../shared/RetryPage';

export const Route = createFileRoute('/setup')({
  head: () => ({ meta: [{ title: 'Set up your shop · Stackpos' }] }),
  loader: async () => {
    const setup = await getSetup().catch(() => null);
    // Home decides what comes next: it opens for whoever setup signed in, and leads anyone else to sign in.
    if (setup?.done && setup.ready) throw redirect({ to: '/' });
    return setup;
  },
  component: SetupRoute,
});

const read = () => getSetup();

function SetupRoute() {
  const setup = Route.useLoaderData();
  const router = useRouter();
  const [isCreated, setCreated] = useState(false);
  // Reading everything again brings the shop's name in, and the loader above then opens the home page.
  const retry = useCallback(() => router.invalidate(), [router]);
  const actions = useMemo<SetupActions>(
    () => ({
      checkCode: (code) => checkSetupCode({ data: { code } }).catch(unreachable),
      create: (request) => createShop({ data: request }).catch(unreachable),
      status: read,
    }),
    [],
  );
  if (isCreated || setup?.done) {
    return <StartingPage check={read} onReady={retry} restart={() => restartSystem().catch(unreachable)} />;
  }
  if (!setup) return <RetryPage retry={retry} />;
  return <SetupWizard setup={setup} actions={actions} onCreated={() => setCreated(true)} />;
}
