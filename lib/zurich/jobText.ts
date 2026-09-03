export const DESCRIPTION_MAX = 16_000;

/** Listing stubs and title-only strings are not useful job descriptions. */
export function isThinDescription(description: string | undefined, title = ""): boolean {
  const d = (description || "").replace(/\s+/g, " ").trim();
  if (d.length < 120) return true;
  const t = title.replace(/\s+/g, " ").trim();
  if (t && (d === t || d.toLowerCase() === t.toLowerCase())) return true;
  if (t && d.length <= t.length + 48 && d.toLowerCase().includes(t.toLowerCase())) return true;
  if (/^location:\s*/i.test(d) && d.length < 160) return true;
  if (/^[A-Za-z0-9 .&'/-]+ — /.test(d) && d.length < t.length + 60) return true;
  return false;
}

export function mergeJobDescription(
  incoming: string | undefined,
  existing: string | undefined,
  title: string,
): string {
  const next = (incoming || "").trim();
  const prev = (existing || "").trim();
  const nextThin = isThinDescription(next, title);
  const prevThin = isThinDescription(prev, title);

  if (!nextThin && (prevThin || next.length >= prev.length)) return next.slice(0, DESCRIPTION_MAX);
  if (!prevThin) return prev.slice(0, DESCRIPTION_MAX);
  return (next || prev).slice(0, DESCRIPTION_MAX);
}

export function previewDescription(text: string, max = 220): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 80 ? lastSpace : max).trim()}…`;
}
