import { corePermissions } from '@stackpos/core';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useChecked } from '../../auth/use-checked';
import { addCashier, archiveStaff, getStaff, resetPin } from '../../staff/staff-api';
import { StaffPage, type StaffActions } from '../../staff/StaffPage';

export const Route = createFileRoute('/_app/staff')({
  staticData: { permission: corePermissions.staffManage },
  head: () => ({ meta: [{ title: 'Staff · Stackpos' }] }),
  loader: () => getStaff().catch(() => null),
  component: StaffRoute,
});

function StaffRoute() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const checked = useChecked();
  const actions = useMemo<StaffActions>(
    () => ({
      add: (cashier) => checked(addCashier({ data: cashier })),
      resetPin: (id, pin) => checked(resetPin({ data: { id, pin } })),
      archive: (id) => checked(archiveStaff({ data: { id } })),
      refresh: () => router.invalidate(),
    }),
    [router, checked],
  );
  return <StaffPage data={data} actions={actions} />;
}
