/**
 * Dates for the business are India dates (Asia/Kolkata). Vercel servers run in UTC,
 * so never use the server's local "today": between 00:00 and 05:30 IST it is
 * still yesterday in UTC. (The database computes the trip date the same way.)
 */
export const TZ = 'Asia/Kolkata';

/** "YYYY-MM-DD" for the given moment in India. */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** "Thu, 3 Dec 2026" (or "Thu, 3 Dec, 2026", depending on ICU) for a "YYYY-MM-DD" date. */
export function niceDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-IN', {
    timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}

/** "10:42 am" in India time. */
export function timeIST(ts: string | Date): string {
  return new Date(ts).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}
