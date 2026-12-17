// Times and money. Everything stored is UTC; everything shown is in the visitor's own zone, with the zone named.
const dtf = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
export const zoneId = new Intl.DateTimeFormat().resolvedOptions().timeZone || "your time zone";

export function when(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "time unknown" : dtf.format(d);
}
export function zoneShort(now = new Date()) {
  return dtf.formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";
}
/** The next 00:00 UTC, when the daily counts reset. */
export function nextResetIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1)).toISOString();
}
export function usd(n) {
  return typeof n === "number" && Number.isFinite(n) ? `US$${Math.round(n).toLocaleString()}` : null;
}
export const sameEmail = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
