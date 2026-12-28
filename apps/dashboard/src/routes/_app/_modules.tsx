import { Outlet, createFileRoute } from '@tanstack/react-router';
import { enabledModuleKeys } from '../../module-host/enabled';
import { getModules } from '../../module-host/modules-api';
import { moduleKeyOf } from '../../module-host/modules';
import { ModuleOff } from '../../module-host/ModuleOff';

/** Pathless layout for every module route: renders "module is off" when its module is not on. */
export const Route = createFileRoute('/_app/_modules')({
  beforeLoad: async ({ location }) => {
    const moduleKey = moduleKeyOf(location.pathname);
    const enabled = enabledModuleKeys(await getModules().catch(() => null), null);
    return { moduleKey, moduleOn: enabled.includes(moduleKey) };
  },
  component: ModulesLayout,
});

function ModulesLayout() {
  const { moduleKey, moduleOn } = Route.useRouteContext();
  return moduleOn ? <Outlet /> : <ModuleOff moduleKey={moduleKey} />;
}
