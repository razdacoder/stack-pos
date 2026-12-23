import { AppShell, BrandMark, SideNav, StackposUiProvider, type ColorMode } from '@stackpos/ui';
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { getBranding, getThemeMode } from '../branding/branding-api';
import { htmlModeAttributes } from '../branding/theme-mode';
import { ThemeToggle } from '../branding/ThemeToggle';
import { enabledModuleKeys } from '../module-host/enabled';
import { getModules } from '../module-host/modules-api';
import { ModuleNav } from '../module-host/ModuleNav';
import appCss from '../styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Stackpos' },
    ],
    links: [{ rel: 'stylesheet', href: appCss }],
  }),
  // HTML carries the business brand and the reader's mode, so it is never shared from a cache.
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  // Modules business wide until the dashboard has branch selection (features 10 and 14). Branding falls
  // back to the defaults inside getBranding, so the render never fails on it (spec 0005, AC-20).
  loader: async () => {
    const [modules, branding, mode] = await Promise.all([
      getModules().catch(() => null),
      getBranding(),
      getThemeMode().catch((): ColorMode => 'system'),
    ]);
    return { enabled: enabledModuleKeys(modules, null), branding, mode };
  },
  component: RootComponent,
});

function RootComponent() {
  const { enabled, branding, mode: savedMode } = Route.useLoaderData();
  // The toggle writes the cookie too, so the reader's pick in this tab and the saved mode agree.
  const [picked, setPicked] = useState<ColorMode | null>(null);
  const mode = picked ?? savedMode;
  return (
    <RootDocument mode={mode} branding={branding}>
      <AppShell
        variant="section"
        sideNav={
          <SideNav
            aria-label="Main"
            header={
              <div className="px-3 py-2">
                <BrandMark size="small" />
              </div>
            }
            footer={<ThemeToggle mode={mode} onChange={setPicked} />}
          >
            <ModuleNav enabled={enabled} />
          </SideNav>
        }
      >
        <Outlet />
      </AppShell>
    </RootDocument>
  );
}

function RootDocument({
  mode,
  branding,
  children,
}: {
  mode: ColorMode;
  branding: Parameters<typeof StackposUiProvider>[0]['branding'];
  children: ReactNode;
}) {
  return (
    <html lang="en" data-astryx-theme="stackpos" {...htmlModeAttributes(mode)}>
      <head>
        <HeadContent />
      </head>
      <body className="bg-body text-primary antialiased">
        <StackposUiProvider density="compact" mode={mode} branding={branding}>
          {children}
        </StackposUiProvider>
        <Scripts />
      </body>
    </html>
  );
}
