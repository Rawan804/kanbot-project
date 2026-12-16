/**
 * Mock-backend switch.
 *
 *   VITE_USE_MOCK=true   -> every request is answered in the browser from fake data
 *   VITE_USE_MOCK=false  -> requests go to the real server (VITE_API_URL)
 *
 * Set it in `.env` (or in your hosting provider's environment variables) and
 * restart `vite`. Nothing else in the app needs to change.
 */
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

/** Artificial delay so spinners / skeletons are visible in the demo. */
export const MOCK_LATENCY = { min: 120, max: 320, ai: 900 } as const;
