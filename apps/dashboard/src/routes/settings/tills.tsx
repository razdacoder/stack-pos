import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { addTill, allowFinalUpload, getTills, newPairingCode, retryParked, revokeTill } from '../../tills/tills-api';
import { TillsPage, type TillsActions } from '../../tills/TillsPage';

export const Route = createFileRoute('/settings/tills')({
  head: () => ({ meta: [{ title: 'Tills · Stackpos' }] }),
  loader: () => getTills().catch(() => null),
  component: TillsRoute,
});

/** A server function that never got an answer reads like any other refusal. */
const unreachable = () => ({ ok: false, code: 'unreachable', message: 'The API did not answer' }) as const;

function TillsRoute() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const actions = useMemo<TillsActions>(
    () => ({
      add: (till) => addTill({ data: till }).catch(unreachable),
      newCode: (id) => newPairingCode({ data: { id } }).catch(unreachable),
      revoke: (id) => revokeTill({ data: { id } }).catch(unreachable),
      allowUpload: (id) => allowFinalUpload({ data: { id } }).catch(unreachable),
      retryParked: (id) => retryParked({ data: { id } }).catch(unreachable),
      refresh: () => router.invalidate(),
    }),
    [router],
  );
  return <TillsPage data={data} actions={actions} />;
}
