import { RestaurantDashboardHome } from '@stackpos/module-restaurant/dashboard';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/_modules/restaurant/')({
  component: () => (
    <div className="mx-auto max-w-5xl p-8">
      <RestaurantDashboardHome />
    </div>
  ),
});
