import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router';
import { removeLogo, updateBranding, uploadLogo } from '../../branding/branding-api';
import { BrandingSettingsPage } from '../../branding/BrandingSettingsPage';

const root = getRouteApi('__root__');

export const Route = createFileRoute('/settings/branding')({
  head: () => ({ meta: [{ title: 'Branding & region · Stackpos' }] }),
  component: BrandingSettingsRoute,
});

function BrandingSettingsRoute() {
  const { branding } = root.useLoaderData();
  const router = useRouter();
  return (
    <BrandingSettingsPage
      branding={branding}
      actions={{
        update: (change) => updateBranding({ data: change }),
        uploadLogo,
        removeLogo,
        refresh: () => router.invalidate(),
      }}
    />
  );
}
