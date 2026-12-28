import { RetailDashboardHome } from '@stackpos/module-retail/dashboard';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/_modules/retail/')({
  component: () => (
    <div className="mx-auto max-w-5xl p-8">
      <RetailDashboardHome />
    </div>
  ),
});
