import { Link } from '@tanstack/react-router';
import { dashboardModules } from '../modules/registry';

/** Core links, then each enabled module's links. */
export function ModuleNav({ enabled }: { enabled: readonly string[] }) {
  const items = enabled.flatMap((key) => dashboardModules[key]?.nav ?? []);
  return (
    <nav aria-label="Main">
      <ul className="mx-auto flex max-w-5xl gap-4 px-8 py-3 text-sm">
        <li>
          <Link to="/" className="font-medium hover:underline" activeProps={{ 'aria-current': 'page' }}>
            Status
          </Link>
        </li>
        <li>
          <Link to="/settings/modules" className="font-medium hover:underline" activeProps={{ 'aria-current': 'page' }}>
            Modules
          </Link>
        </li>
        <li>
          <Link
            to="/settings/branding"
            className="font-medium hover:underline"
            activeProps={{ 'aria-current': 'page' }}
          >
            Branding & region
          </Link>
        </li>
        {items.map((item) => (
          <li key={item.to}>
            <a href={item.to} className="font-medium hover:underline">
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
