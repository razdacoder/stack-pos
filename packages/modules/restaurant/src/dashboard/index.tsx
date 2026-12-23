/** Navigation entries this module adds to the dashboard. Paths start with `/restaurant`. */
export const restaurantNav = [{ to: '/restaurant', label: 'Restaurant' }] as const;

/** The restaurant dashboard home. Later features fill it. */
export function RestaurantDashboardHome() {
  return (
    <section aria-labelledby="restaurant-home-title">
      <h1 id="restaurant-home-title" className="text-2xl font-semibold">
        Restaurant
      </h1>
      <p className="mt-1 text-sm text-neutral-600">Restaurant reports and settings arrive with later features.</p>
    </section>
  );
}
