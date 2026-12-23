import { createFileRoute, useRouter } from '@tanstack/react-router';
import { getModules, restartSystem, updateModule } from '../../module-host/modules-api';
import { ModuleSettingsPage } from '../../module-host/ModuleSettingsPage';

export const Route = createFileRoute('/settings/modules')({
  head: () => ({ meta: [{ title: 'Modules · Stackpos' }] }),
  loader: () => getModules().catch(() => null),
  component: ModulesSettingsRoute,
});

function ModulesSettingsRoute() {
  const modules = Route.useLoaderData();
  const router = useRouter();
  return (
    <ModuleSettingsPage
      modules={modules}
      actions={{
        update: (change) => updateModule({ data: change }),
        restart: () => restartSystem(),
        load: () => getModules(),
        refresh: () => router.invalidate(),
      }}
    />
  );
}
