export interface GeoCoordinates {
  latitude: number;
  longitude: number;
}

export interface GeoAddressInput {
  country?: string | null;
  city?: string | null;
  town?: string | null;
  village?: string | null;
  suburb?: string | null;
}

export const EARTH_RADIUS_METERS = 6_371_000;

export function isValidCoordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined,
): boolean {
  return (
    typeof latitude === "number" &&
    typeof longitude === "number" &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

/**
 * Great-circle distance in meters using the Haversine formula.
 */
export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const clampedA = Math.min(1, Math.max(0, a));
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(clampedA), Math.sqrt(1 - clampedA));
}

/**
 * Returns a consistent distance in meters between the viewer and a project.
 * Always computes directly from coordinates when both sets are valid so
 * RPC results and fallback directory rows share the exact same calculation.
 */
export function resolveDistanceMeters(
  userLatitude: number | null | undefined,
  userLongitude: number | null | undefined,
  projectLatitude: number | null | undefined,
  projectLongitude: number | null | undefined,
  fallbackDistanceMeters?: number | null,
): number | null {
  if (
    isValidCoordinates(userLatitude, userLongitude) &&
    isValidCoordinates(projectLatitude, projectLongitude)
  ) {
    return haversineMeters(
      userLatitude as number,
      userLongitude as number,
      projectLatitude as number,
      projectLongitude as number,
    );
  }

  if (
    typeof fallbackDistanceMeters === "number" &&
    Number.isFinite(fallbackDistanceMeters) &&
    fallbackDistanceMeters >= 0
  ) {
    return fallbackDistanceMeters;
  }

  return null;
}

export function sortByDistance<T>(
  items: readonly T[],
  getDistanceMeters: (item: T) => number | null,
): T[] {
  return [...items].sort((a, b) => {
    const distA = getDistanceMeters(a);
    const distB = getDistanceMeters(b);
    const normA =
      typeof distA === "number" && Number.isFinite(distA) && distA >= 0
        ? distA
        : Number.POSITIVE_INFINITY;
    const normB =
      typeof distB === "number" && Number.isFinite(distB) && distB >= 0
        ? distB
        : Number.POSITIVE_INFINITY;
    return normA - normB;
  });
}

export function formatDistance(distanceMeters: number): string {
  if (!Number.isFinite(distanceMeters) || distanceMeters < 0) {
    return "";
  }
  return distanceMeters < 1000
    ? `${Math.round(distanceMeters)} m away`
    : `${(distanceMeters / 1000).toFixed(1)} km away`;
}

function normalizePart(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

function uniqueParts(parts: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of parts) {
    const part = normalizePart(raw);
    if (!part) continue;
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(part);
  }
  return result;
}

export function normalizeAddressInput(address: GeoAddressInput): {
  country: string;
  city: string;
  town: string;
  village: string;
  suburb: string;
} {
  return {
    country: normalizePart(address.country),
    city: normalizePart(address.city),
    town: normalizePart(address.town),
    village: normalizePart(address.village),
    suburb: normalizePart(address.suburb),
  };
}

export function hasAddressContent(address: GeoAddressInput): boolean {
  const normalized = normalizeAddressInput(address);
  return Boolean(
    normalized.country ||
      normalized.city ||
      normalized.town ||
      normalized.village ||
      normalized.suburb,
  );
}

export function addressSignature(address: GeoAddressInput): string {
  const n = normalizeAddressInput(address);
  return [n.country, n.city, n.town, n.village, n.suburb]
    .map((part) => part.toLowerCase())
    .join("|");
}

/**
 * Builds an ordered list of geocoding queries from most specific to broader
 * fallback so local towns/villages/suburbs resolve accurately without falling
 * back to an overly coarse country centroid when a locality was supplied.
 */
export function buildAddressQueries(address: GeoAddressInput): string[] {
  const { country, city, town, village, suburb } = normalizeAddressInput(address);
  const queries: string[] = [];
  const seen = new Set<string>();

  const pushQuery = (parts: Array<string | null | undefined>) => {
    const cleaned = uniqueParts(parts);
    if (cleaned.length === 0) return;
    const query = cleaned.join(", ");
    const key = query.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(query);
  };

  const hasSpecificLocality = Boolean(suburb || village || town || city);

  if (hasSpecificLocality) {
    pushQuery([suburb, village, town, city, country]);
    pushQuery([village, town, city, country]);
    pushQuery([suburb, town, city, country]);
    pushQuery([suburb, village, city, country]);
    pushQuery([town, city, country]);
    pushQuery([village, city, country]);
    pushQuery([suburb, city, country]);
    if (town && country) pushQuery([town, country]);
    if (village && country) pushQuery([village, country]);
    if (suburb && country) pushQuery([suburb, country]);
    if (city) pushQuery([city, country]);
  } else if (country) {
    pushQuery([country]);
  }

  return queries;
}

/**
 * Determines whether keeping the user's raw device GPS coordinates would
 * misrepresent their business location after they edited the address fields
 * and forward geocoding could not resolve the new address.
 */
export function shouldClearStaleGpsCoords(
  detectedAddress: GeoAddressInput | null,
  currentAddress: GeoAddressInput,
): boolean {
  if (!detectedAddress) return false;
  const detected = normalizeAddressInput(detectedAddress);
  const current = normalizeAddressInput(currentAddress);

  const countryChanged =
    Boolean(current.country) &&
    current.country.toLowerCase() !== detected.country.toLowerCase();
  const cityChanged =
    Boolean(current.city) &&
    current.city.toLowerCase() !== detected.city.toLowerCase();
  const townChanged =
    Boolean(current.town) &&
    current.town.toLowerCase() !== detected.town.toLowerCase();
  const villageChanged =
    Boolean(current.village) &&
    current.village.toLowerCase() !== detected.village.toLowerCase();

  return countryChanged || cityChanged || townChanged || villageChanged;
}

export interface DistanceEnrichable {
  id: string;
  latitude: number | null;
  longitude: number | null;
  distance_meters: number | null;
  distance_km: number | null;
}

/**
 * Computes consistent distances and closest-first order for a list of projects.
 * Returns `changed: false` when every distance and item position matches, so
 * background passes never trigger redundant UI re-renders.
 */
export function enrichProjectsWithDistances<T extends DistanceEnrichable>(
  projects: readonly T[],
  userLatitude: number | null | undefined,
  userLongitude: number | null | undefined,
): { projects: T[]; changed: boolean } {
  if (projects.length === 0) {
    return { projects: projects as T[], changed: false };
  }

  let anyDistanceChanged = false;
  const withDistances = projects.map((project) => {
    const nextMeters = resolveDistanceMeters(
      userLatitude,
      userLongitude,
      project.latitude,
      project.longitude,
      project.distance_meters,
    );
    const nextKm = nextMeters !== null ? nextMeters / 1000 : null;
    if (nextMeters !== project.distance_meters || nextKm !== project.distance_km) {
      anyDistanceChanged = true;
      return {
        ...project,
        distance_meters: nextMeters,
        distance_km: nextKm,
      };
    }
    return project;
  });

  const sorted = isValidCoordinates(userLatitude, userLongitude)
    ? sortByDistance(withDistances, (project) => project.distance_meters)
    : withDistances;

  const orderChanged = sorted.some((project, index) => project.id !== projects[index]?.id);

  if (!anyDistanceChanged && !orderChanged) {
    return { projects: projects as T[], changed: false };
  }

  return { projects: sorted, changed: true };
}
