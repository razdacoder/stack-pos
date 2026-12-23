import { DEFAULT_BRANDING, type Branding } from '@stackpos/core';
import { createContext, useContext, type ReactNode } from 'react';

const BrandingContext = createContext<Branding>(DEFAULT_BRANDING);

/** Supplies the business branding (name, locale, currency, accent, logo) to every Stackpos component. */
export function BrandingProvider({ branding, children }: { branding: Branding; children: ReactNode }) {
  return <BrandingContext value={branding}>{children}</BrandingContext>;
}

/** The current business branding, or `DEFAULT_BRANDING` outside a provider. */
export function useBranding(): Branding {
  return useContext(BrandingContext);
}
