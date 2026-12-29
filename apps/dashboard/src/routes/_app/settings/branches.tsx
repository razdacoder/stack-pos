import { corePermissions } from '@stackpos/core';
import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useChecked } from '../../../auth/use-checked';
import { getBranchDetails, updateBranch } from '../../../branches/branches-api';
import { BranchesPage, type BranchesActions } from '../../../branches/BranchesPage';

const root = getRouteApi('__root__');

export const Route = createFileRoute('/_app/settings/branches')({
  staticData: { permission: corePermissions.branchesManage },
  head: () => ({ meta: [{ title: 'Branches · Stackpos' }] }),
  loader: () => getBranchDetails().catch(() => null),
  component: BranchesRoute,
});

function BranchesRoute() {
  const branches = Route.useLoaderData();
  const { branding } = root.useLoaderData();
  const router = useRouter();
  const checked = useChecked();
  const actions = useMemo<BranchesActions>(
    () => ({
      save: (form) => checked(updateBranch({ data: form })),
      refresh: () => router.invalidate(),
    }),
    [router, checked],
  );
  return <BranchesPage branches={branches} businessName={branding.name} actions={actions} />;
}
