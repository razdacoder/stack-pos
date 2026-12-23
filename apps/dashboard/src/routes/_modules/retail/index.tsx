import { RetailDashboardHome } from '@stackpos/module-retail/dashboard';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_modules/retail/')({
  component: () => (
    <main className="mx-auto max-w-5xl p-8">
      <RetailDashboardHome />
    </main>
  ),
});
