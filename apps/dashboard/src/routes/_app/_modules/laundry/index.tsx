import { LaundryDashboardHome } from '@stackpos/module-laundry/dashboard';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/_modules/laundry/')({
  component: () => (
    <div className="mx-auto max-w-5xl p-8">
      <LaundryDashboardHome />
    </div>
  ),
});
