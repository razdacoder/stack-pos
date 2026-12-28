import { corePermissions } from '@stackpos/core';
import { useSessionCheck } from '../../../auth/use-checked';
import { createFileRoute, getRouteApi, useRouter } from '@tanstack/react-router';
import { removeLogo, updateBranding, uploadLogo } from '../../../branding/branding-api';
import { BrandingSettingsPage } from '../../../branding/BrandingSettingsPage';

const root = getRouteApi('__root__');

export const Route = createFileRoute('/_app/settings/branding')({
  staticData: { permission: corePermissions.brandingManage },
  head: () => ({ meta: [{ title: 'Branding & region · Stackpos' }] }),
  component: BrandingSettingsRoute,
});

function BrandingSettingsRoute() {
  const { branding } = root.useLoaderData();
  const router = useRouter();
  const check = useSessionCheck();
  return (
    <BrandingSettingsPage
      branding={branding}
      actions={{
        update: (change) => updateBranding({ data: change }).then(check),
        uploadLogo: (file) => uploadLogo(file).then(check),
        removeLogo: () => removeLogo().then(check),
        refresh: () => router.invalidate(),
      }}
    />
  );
}
