/** Navigation entries this module adds to the dashboard. Paths start with `/retail`. */
export const retailNav = [{ to: '/retail', label: 'Retail' }] as const;

/** The retail dashboard home. Later features fill it. */
export function RetailDashboardHome() {
  return (
    <section aria-labelledby="retail-home-title">
      <h1 id="retail-home-title" className="text-2xl font-semibold">
        Retail
      </h1>
      <p className="mt-1 text-sm text-neutral-600">Retail reports and settings arrive with later features.</p>
    </section>
  );
}
