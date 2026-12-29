import { corePermissions } from '@stackpos/core';
import { SideNavItem, SideNavSection } from '@stackpos/ui';
import { useLocation } from '@tanstack/react-router';
import { dashboardModules } from '../modules/registry';
import { RouterLink } from '../shared/RouterLink';

interface CoreLink {
  readonly to: string;
  readonly label: string;
  /** Left out: everyone signed in may open it. */
  readonly permission?: string;
}

const CORE_SECTIONS: readonly { readonly title: string; readonly links: readonly CoreLink[] }[] = [
  {
    title: 'Every day',
    links: [
      { to: '/', label: 'Home' },
      { to: '/orders', label: 'Orders', permission: corePermissions.ordersView },
      { to: '/products', label: 'Products', permission: corePermissions.catalogManage },
      { to: '/staff', label: 'Staff', permission: corePermissions.staffManage },
    ],
  },
  {
    title: 'Business',
    links: [
      { to: '/settings/branches', label: 'Branches', permission: corePermissions.branchesManage },
      { to: '/settings/tills', label: 'Tills', permission: corePermissions.tillsManage },
      { to: '/settings/modules', label: 'Modules', permission: corePermissions.modulesManage },
      { to: '/settings/branding', label: 'Branding & region', permission: corePermissions.brandingManage },
      { to: '/settings/status', label: 'Status' },
    ],
  },
];

/** The page itself, or one below it. Home is only itself. */
const isHere = (pathname: string, to: string) => pathname === to || (to !== '/' && pathname.startsWith(`${to}/`));

/**
 * The shell's navigation, rendered inside `SideNav`: the core pages this person may open, then each
 * enabled module's links (spec 0004, AC-13; spec 0009, AC-8). The item for the current page carries `aria-current="page"`.
 */
export function ModuleNav({ enabled, permissions }: { enabled: readonly string[]; permissions: readonly string[] }) {
  const { pathname } = useLocation();
  const items = enabled.flatMap((key) => dashboardModules[key]?.nav ?? []);
  return (
    <>
      {CORE_SECTIONS.map(({ title, links }) => (
        <SideNavSection key={title} title={title}>
          {links
            .filter(({ permission }) => permission === undefined || permissions.includes(permission))
            .map((link) => (
              <SideNavItem
                key={link.to}
                as={RouterLink}
                href={link.to}
                label={link.label}
                isSelected={isHere(pathname, link.to)}
              />
            ))}
        </SideNavSection>
      ))}
      {items.length > 0 && (
        <SideNavSection title="Modules">
          {items.map((item) => (
            <SideNavItem
              key={item.to}
              as={RouterLink}
              href={item.to}
              label={item.label}
              isSelected={pathname === item.to}
            />
          ))}
        </SideNavSection>
      )}
    </>
  );
}
