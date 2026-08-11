/**
 * Shared parsing for employer / location fields across heterogeneous job APIs.
 */

/** First label of a hostname, e.g. `jobs.acme.com` → `Acme`. */
export function hostnameLabelToDisplayName(hostname: string): string {
  const h = hostname.replace(/^www\./, "").toLowerCase();
  const first = h.split(".")[0] || h;
  return slugTokenToDisplayName(first);
}

/** Turn API slugs like "ethereum-foundation" or "uniswaplabs" into readable labels. */
export function slugTokenToDisplayName(slug: string): string {
  const s = slug.trim();
  if (!s) return "—";
  return s
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => {
      const lower = w.toLowerCase();
      if (lower === "ai") return "AI";
      if (lower === "api") return "API";
      if (lower === "defi") return "DeFi";
      if (lower === "nft") return "NFT";
      if (lower === "eth") return "ETH";
      if (lower === "ux") return "UX";
      if (lower === "ui") return "UI";
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(" ");
}

/**
 * APIs return location as a string, `{ name: "..." }`, or nested objects.
 * Returns a single display line or undefined.
 */
export function normalizeGeoLocation(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value === "string") {
    const t = value.trim();
    return t || undefined;
  }
  if (typeof value !== "object") return undefined;
  const o = value as Record<string, unknown>;
  if (o.address != null && typeof o.address === "object") {
    const nested = normalizeGeoLocation(o.address);
    if (nested) return nested;
  }
  const direct = o.name ?? o.label ?? o.title ?? o.city;
  if (typeof direct === "string" && direct.trim()) return direct.trim();
  const city =
    typeof o.city === "string"
      ? o.city.trim()
      : typeof o.addressLocality === "string"
        ? o.addressLocality.trim()
        : "";
  const region =
    typeof o.region === "string"
      ? o.region.trim()
      : typeof o.addressRegion === "string"
        ? o.addressRegion.trim()
        : "";
  const country =
    typeof o.country === "string"
      ? o.country.trim()
      : typeof o.addressCountry === "string"
        ? o.addressCountry.trim()
        : "";
  const parts = [city, region, country].filter(Boolean);
  if (parts.length) return parts.join(", ");
  return undefined;
}

/** Join secondary Ashby-style location entries into one line. */
export function normalizeAshbyLocation(job: {
  location?: unknown;
  secondaryLocations?: unknown;
  isRemote?: boolean;
  workplaceType?: unknown;
}): string | undefined {
  const primary = normalizeGeoLocation(job.location);
  const bits: string[] = [];
  if (primary) bits.push(primary);
  const sec = job.secondaryLocations;
  if (Array.isArray(sec)) {
    for (const item of sec) {
      const line = normalizeGeoLocation(item);
      if (line && !bits.includes(line)) bits.push(line);
    }
  }
  if (job.isRemote === true) bits.push("Remote");
  else {
    const wt = job.workplaceType;
    if (typeof wt === "string" && wt.trim() && wt.toLowerCase() !== "unspecified") {
      bits.push(wt.trim());
    }
  }
  if (bits.length === 0) return undefined;
  return bits.join(" · ");
}
