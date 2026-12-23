import { StackposUiProvider } from '@stackpos/ui';
import { HeadContent, Outlet, Scripts, createRootRoute } from '@tanstack/react-router';
import type { ReactNode } from 'react';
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
  // Business wide until the dashboard has branch selection (features 10 and 14).
  loader: async () => enabledModuleKeys(await getModules().catch(() => null), null),
  component: RootComponent,
});

function RootComponent() {
  const enabled = Route.useLoaderData();
  return (
    <RootDocument>
      <ModuleNav enabled={enabled} />
      <Outlet />
    </RootDocument>
  );
}

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="bg-neutral-50 text-neutral-900 antialiased">
        <StackposUiProvider density="compact">{children}</StackposUiProvider>
        <Scripts />
      </body>
    </html>
  );
}
