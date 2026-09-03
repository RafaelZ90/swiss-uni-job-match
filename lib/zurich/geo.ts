import type { Location } from "./types";

/** Reference point: Zurich city centre */
export const ZURICH_CENTER: Location = {
  label: "Zurich",
  city: "Zurich",
  canton: "ZH",
  country: "CH",
  latitude: 47.3769,
  longitude: 8.5417,
};

/** Known coordinates for Greater Zurich area locations */
const KNOWN_COORDS: Record<string, { lat: number; lng: number }> = {
  zurich: { lat: 47.3769, lng: 8.5417 },
  zürich: { lat: 47.3769, lng: 8.5417 },
  zug: { lat: 47.1662, lng: 8.5155 },
  winterthur: { lat: 47.4999, lng: 8.7374 },
  baden: { lat: 47.4733, lng: 8.3056 },
  rüschlikon: { lat: 47.3067, lng: 8.5567 },
  ruschlikon: { lat: 47.3067, lng: 8.5567 },
  wallisellen: { lat: 47.4122, lng: 8.5967 },
  dübendorf: { lat: 47.3972, lng: 8.6186 },
  dubendorf: { lat: 47.3972, lng: 8.6186 },
  schlieren: { lat: 47.3967, lng: 8.4478 },
  opfikon: { lat: 47.4317, lng: 8.5756 },
  dietlikon: { lat: 47.4189, lng: 8.6206 },
  kloten: { lat: 47.4517, lng: 8.585 },
  baar: { lat: 47.1962, lng: 8.5294 },
  rümlang: { lat: 47.4511, lng: 8.5319 },
  rummelang: { lat: 47.4511, lng: 8.5319 },
  greifensee: { lat: 47.3667, lng: 8.6833 },
  stäfa: { lat: 47.2406, lng: 8.7236 },
  stafa: { lat: 47.2406, lng: 8.7236 },
  schaffhausen: { lat: 47.6973, lng: 8.6347 },
  "st gallen": { lat: 47.4245, lng: 9.3767 },
  stgallen: { lat: 47.4245, lng: 9.3767 },
  basel: { lat: 47.5596, lng: 7.5886 },
  bern: { lat: 46.948, lng: 7.4474 },
};

const EARTH_RADIUS_MILES = 3958.8;

export function getTargetRadiusMiles(): number {
  const raw = process.env.TARGET_RADIUS_MILES;
  const n = raw ? Number(raw) : 50;
  return Number.isFinite(n) && n > 0 ? n : 50;
}

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Haversine distance in miles */
export function distanceMiles(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLng = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.sqrt(h));
}

export function resolveCoordinates(location: Location): Location {
  if (location.latitude != null && location.longitude != null) return location;

  const key = (location.city || location.label || "").toLowerCase().trim();
  const coords = KNOWN_COORDS[key];
  if (coords) {
    return { ...location, latitude: coords.lat, longitude: coords.lng };
  }
  return location;
}

export function isWithinRadius(
  jobLocation: Location,
  reference: Location = ZURICH_CENTER,
  radiusMiles = getTargetRadiusMiles(),
): boolean {
  const resolved = resolveCoordinates(jobLocation);
  const ref = resolveCoordinates(reference);
  if (resolved.latitude == null || resolved.longitude == null) return false;
  if (ref.latitude == null || ref.longitude == null) return false;
  return distanceMiles(
    { latitude: ref.latitude, longitude: ref.longitude },
    { latitude: resolved.latitude, longitude: resolved.longitude },
  ) <= radiusMiles;
}

export function locationScore(
  locationText: string | undefined,
  locations: Location[] = [],
): number {
  const text = (locationText || "").toLowerCase();

  if (/remote.*switzerland|switzerland.*remote|100\s*%\s*remote/i.test(text)) return 6;
  if (/\bremote\b/i.test(text) && !/onsite|office required/i.test(text)) return 6;

  const allLocs = locations.length
    ? locations
    : text
      ? [{ label: text, city: text }]
      : [];

  for (const loc of allLocs) {
    const city = (loc.city || loc.label || "").toLowerCase();
    if (["zurich", "zürich", "zug", "winterthur", "baden"].some((c) => city.includes(c))) return 10;
    if (isWithinRadius(resolveCoordinates(loc))) return 8;
  }

  if (/zurich|zürich|zug|winterthur|baden|schlieren|opfikon|dübendorf|dubendorf|wallisellen|kloten/i.test(text)) {
    if (/zurich|zürich|zug|winterthur|baden/i.test(text)) return 10;
    return 8;
  }

  if (/switzerland|schweiz|suisse|svizzera/i.test(text)) return 4;
  return 0;
}
