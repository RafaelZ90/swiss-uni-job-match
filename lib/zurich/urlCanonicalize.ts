const STRIP_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "source",
  "ref",
  "referrer",
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "sessionid",
  "session_id",
  "locale",
  "lang",
  "language",
]);

export function canonicalizeUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return raw.trim();
  }

  url.hash = "";

  const toDelete: string[] = [];
  url.searchParams.forEach((_, key) => {
    if (STRIP_PARAMS.has(key.toLowerCase())) toDelete.push(key);
  });
  for (const key of toDelete) url.searchParams.delete(key);

  url.pathname = url.pathname.replace(/\/+$/, "") || "/";

  return url.toString();
}

export function jobDedupKey(employerId: string, externalId: string | undefined, url: string): string {
  if (externalId?.trim()) return `${employerId}:${externalId.trim()}`;
  return `${employerId}:${canonicalizeUrl(url)}`;
}

export function contentHash(title: string, url: string, description: string): string {
  const payload = `${title.trim().toLowerCase()}|${canonicalizeUrl(url)}|${description.trim().slice(0, 5000)}`;
  let hash = 0;
  for (let i = 0; i < payload.length; i++) {
    hash = (hash << 5) - hash + payload.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}
