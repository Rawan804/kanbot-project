import { USE_MOCK } from './config';

/**
 * Small "Demo data" pill in the corner with a reset button.
 * Renders nothing unless VITE_USE_MOCK is "true".
 */
export function MockBadge() {
  if (!USE_MOCK) return null;

  const reset = async () => {
    const { resetDb } = await import('./store');
    resetDb();
    window.location.reload();
  };

  return (
    <div className="fixed bottom-3 left-3 z-50 flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50/95 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-sm backdrop-blur dark:border-amber-800 dark:bg-amber-950/90 dark:text-amber-200">
      <span aria-hidden="true">●</span>
      <span>Demo data</span>
      <button
        type="button"
        onClick={reset}
        className="rounded px-1.5 py-0.5 font-semibold underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-kanbot-primary"
      >
        Reset
      </button>
    </div>
  );
}
