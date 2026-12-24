export { LaundrySettingsForm } from './LaundrySettingsForm.js';

/** Navigation entries this module adds to the dashboard. Paths start with `/laundry`. */
export const laundryNav = [{ to: '/laundry', label: 'Laundry' }] as const;

/** The laundry dashboard home. Later features fill it. */
export function LaundryDashboardHome() {
  return (
    <section aria-labelledby="laundry-home-title">
      <h1 id="laundry-home-title" className="text-2xl font-semibold">
        Laundry
      </h1>
      <p className="mt-1 text-sm text-secondary">Laundry reports and settings arrive with later features.</p>
    </section>
  );
}
