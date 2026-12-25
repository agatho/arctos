// Month grid of the compliance calendar (moved from calendar/page.tsx so the
// day keys can be tested; a page module may export only the page).

// ──────────────────────────────────────────────────────────────
// Helper: get days in month grid (includes prev/next padding)
// ──────────────────────────────────────────────────────────────
export function getMonthDays(year: number, month: number) {
  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);
  const startPadding = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1; // Monday start
  const days: Date[] = [];

  // Padding from previous month
  for (let i = startPadding - 1; i >= 0; i--) {
    days.push(new Date(year, month, -i));
  }
  // Current month days
  for (let i = 1; i <= lastDay.getDate(); i++) {
    days.push(new Date(year, month, i));
  }
  // Padding for next month
  while (days.length % 7 !== 0) {
    days.push(
      new Date(
        year,
        month + 1,
        days.length - startPadding - lastDay.getDate() + 1,
      ),
    );
  }
  return days;
}

// [OP-508] The local calendar day of a grid cell. toISOString() gave the UTC
// day, so east of UTC every cell carried the previous day's key and showed
// the previous day's events.
export function formatDateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
