import { SideNavItem, SideNavSection } from '@stackpos/ui';
import { Link, useLocation } from '@tanstack/react-router';
import type { ComponentPropsWithRef } from 'react';
import { dashboardModules } from '../modules/registry';

/** Astryx hands a nav item its `href`; the router's Link wants `to`, so client side navigation keeps working. */
function RouterLink({ href = '/', ...rest }: ComponentPropsWithRef<'a'>) {
  return <Link to={href} {...rest} />;
}

const CORE_LINKS = [
  { to: '/', label: 'Status' },
  { to: '/settings/tills', label: 'Tills' },
  { to: '/settings/modules', label: 'Modules' },
  { to: '/settings/branding', label: 'Branding & region' },
] as const;

/**
 * The shell's navigation, rendered inside `SideNav`: core links, then each enabled module's links
 * (spec 0004, AC-13). The item for the current page carries `aria-current="page"`.
 */
export function ModuleNav({ enabled }: { enabled: readonly string[] }) {
  const { pathname } = useLocation();
  const items = enabled.flatMap((key) => dashboardModules[key]?.nav ?? []);
  return (
    <>
      <SideNavSection title="Business">
        {CORE_LINKS.map((link) => (
          <SideNavItem
            key={link.to}
            as={RouterLink}
            href={link.to}
            label={link.label}
            isSelected={pathname === link.to}
          />
        ))}
      </SideNavSection>
      {items.length > 0 && (
        <SideNavSection title="Modules">
          {items.map((item) => (
            <SideNavItem key={item.to} href={item.to} label={item.label} isSelected={pathname === item.to} />
          ))}
        </SideNavSection>
      )}
    </>
  );
}
