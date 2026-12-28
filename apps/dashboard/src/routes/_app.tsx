import { AppShell, Banner, BrandMark, Button, HStack, SideNav, Text, VStack } from '@stackpos/ui';
import { createFileRoute, Outlet, useMatches, useNavigate, useRouter } from '@tanstack/react-router';
import { useCallback, useEffect } from 'react';
import { getAccess, signOut, type Access } from '../auth/auth-api';
import { admit } from '../auth/guard';
import { lastSeen } from '../auth/last-seen';
import { NoAccess } from '../auth/NoAccess';
import { useThemeMode } from '../branding/ThemeModeContext';
import { ThemeToggle } from '../branding/ThemeToggle';
import { enabledModuleKeys } from '../module-host/enabled';
import { ModuleNav } from '../module-host/ModuleNav';
import { getModules } from '../module-host/modules-api';
import { RetryPage, useRetry } from '../shared/RetryPage';

/** The layout of every page that needs a signed in person (spec 0009). Sign in and setup sit outside it. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ location }) => {
    const access = await getAccess().catch((): Access => ({ state: 'unreachable' }));
    if (access.state !== 'unreachable') lastSeen.set(null);
    return admit(access, location.href, lastSeen.get());
  },
  // Modules business wide until the dashboard has branch selection (feature 14).
  loader: async () => ({ enabled: enabledModuleKeys(await getModules().catch(() => null), null) }),
  component: AppLayout,
  errorComponent: Unreachable,
});

function Unreachable() {
  const router = useRouter();
  const retry = useCallback(() => router.invalidate(), [router]);
  return <RetryPage retry={retry} />;
}

function AppLayout() {
  const { enabled } = Route.useLoaderData();
  const { user, reachable } = Route.useRouteContext();
  const router = useRouter();
  const navigate = useNavigate();
  const { mode, onChange } = useThemeMode();
  useEffect(() => lastSeen.set(user), [user]);
  useRetry(
    !reachable,
    useCallback(() => router.invalidate(), [router]),
  );
  const needed = useMatches({ select: (matches) => matches.findLast((match) => match.staticData.permission) })
    ?.staticData.permission;
  const isAllowed = needed === undefined || user.permissions.includes(needed);

  async function leave() {
    const answer = await signOut().catch(() => null);
    if (!answer?.ok) return;
    lastSeen.set(null);
    // What this person loaded must not flash up for the next one.
    router.clearCache();
    await navigate({ to: '/sign-in' });
  }

  return (
    <AppShell
      variant="section"
      {...(reachable
        ? {}
        : {
            banner: (
              <Banner
                container="section"
                status="warning"
                title="The server is not answering"
                description="Trying again every 5 seconds. What you see may be out of date."
              />
            ),
          })}
      sideNav={
        <SideNav
          aria-label="Main"
          header={
            <div className="px-3 py-2">
              <BrandMark size="small" />
            </div>
          }
          footer={
            <VStack gap={2}>
              <HStack gap={2} align="center" justify="between" className="pl-3">
                <Text size="sm" color="secondary" maxLines={1}>
                  {user.name}
                </Text>
                <Button label="Sign out" size="sm" variant="ghost" clickAction={leave} />
              </HStack>
              <ThemeToggle mode={mode} onChange={onChange} />
            </VStack>
          }
        >
          <ModuleNav enabled={enabled} permissions={user.permissions} />
        </SideNav>
      }
    >
      {isAllowed ? <Outlet /> : <NoAccess />}
    </AppShell>
  );
}
