import { corePermissions } from '@stackpos/core';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useChecked } from '../../../auth/use-checked';
import { addTill, allowFinalUpload, getTills, newPairingCode, retryParked, revokeTill } from '../../../tills/tills-api';
import { TillsPage, type TillsActions } from '../../../tills/TillsPage';

export const Route = createFileRoute('/_app/settings/tills')({
  staticData: { permission: corePermissions.tillsManage },
  head: () => ({ meta: [{ title: 'Tills · Stackpos' }] }),
  loader: () => getTills().catch(() => null),
  component: TillsRoute,
});

function TillsRoute() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const checked = useChecked();
  const actions = useMemo<TillsActions>(
    () => ({
      add: (till) => checked(addTill({ data: till })),
      newCode: (id) => checked(newPairingCode({ data: { id } })),
      revoke: (id) => checked(revokeTill({ data: { id } })),
      allowUpload: (id) => checked(allowFinalUpload({ data: { id } })),
      retryParked: (id) => checked(retryParked({ data: { id } })),
      refresh: () => router.invalidate(),
    }),
    [router, checked],
  );
  return <TillsPage data={data} actions={actions} />;
}
