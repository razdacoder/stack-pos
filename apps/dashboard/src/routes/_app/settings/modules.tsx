import { corePermissions } from '@stackpos/core';
import { useSessionCheck } from '../../../auth/use-checked';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { getModules, restartSystem, updateModule } from '../../../module-host/modules-api';
import { ModuleSettingsPage } from '../../../module-host/ModuleSettingsPage';

export const Route = createFileRoute('/_app/settings/modules')({
  staticData: { permission: corePermissions.modulesManage },
  head: () => ({ meta: [{ title: 'Modules · Stackpos' }] }),
  loader: () => getModules().catch(() => null),
  component: ModulesSettingsRoute,
});

function ModulesSettingsRoute() {
  const modules = Route.useLoaderData();
  const router = useRouter();
  const check = useSessionCheck();
  return (
    <ModuleSettingsPage
      modules={modules}
      actions={{
        update: (change) => updateModule({ data: change }).then(check),
        restart: () => restartSystem().then(check),
        load: () => getModules(),
        refresh: () => router.invalidate(),
      }}
    />
  );
}
