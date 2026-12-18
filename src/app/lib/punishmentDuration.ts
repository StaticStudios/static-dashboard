/**
 * Helpers for the ISO-8601 durations the punishment API speaks (Java `Duration#toString`, e.g.
 * "PT720H"). Java's parser only accepts days and smaller units, so weeks/months/years are expressed
 * in days.
 */

const ISO_RE = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/;

export function isoDurationSeconds(iso: string): number | null {
  const m = ISO_RE.exec(iso);
  if (!m) return null;
  const [, d, h, min, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0);
}

/** "PT720H" → "30d", "PT90M" → "1h 30m"; null (permanent) → "Permanent". */
export function formatIsoDuration(iso: string | null): string {
  if (iso === null) return "Permanent";
  const total = isoDurationSeconds(iso);
  if (total === null) return iso;
  if (total === 0) return "—";
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return [days && `${days}d`, hours && `${hours}h`, minutes && `${minutes}m`].filter(Boolean).join(" ") || `${total}s`;
}

/** Duration choices for directly issued bans and mutes. */
export const DURATION_PRESETS: { value: string; label: string }[] = [
  { value: "PT1H", label: "1 hour" },
  { value: "PT6H", label: "6 hours" },
  { value: "PT12H", label: "12 hours" },
  { value: "P1D", label: "1 day" },
  { value: "P3D", label: "3 days" },
  { value: "P7D", label: "7 days" },
  { value: "P14D", label: "14 days" },
  { value: "P30D", label: "30 days" },
  { value: "P90D", label: "90 days" },
  { value: "P365D", label: "1 year" },
  { value: "permanent", label: "Permanent" },
];
