/** Date helpers. Everything is relative to "today" so the demo never looks stale. */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local YYYY-MM-DD for today + offset days (matches how the UI compares dates). */
export function dayKey(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ISO timestamp for today + offset days at the given hour. */
export function isoAt(offsetDays = 0, hour = 10): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

export function nowIso(): string {
  return new Date().toISOString();
}
