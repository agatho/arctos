// [OP-540] Between an ISO timestamp and the value of an
// <input type="datetime-local">.
//
// The AI incident page showed `detected_at.slice(0, 16)` — the UTC digits of
// the stored timestamp, read by the browser as local time — and sent the
// field back as typed ("2026-01-15T09:30", no offset), which the server would
// have read in its own time zone. Both directions now go through the
// browser's time zone explicitly.

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-01-15T08:30:00Z" → "2026-01-15T09:30" in a CET browser; "" if unset. */
export function toDateTimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

/** The input's local value as an ISO timestamp (UTC), or null when empty. */
export function fromDateTimeLocalValue(value: string): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
