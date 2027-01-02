import type { SearchFallbackReason } from "./intent";

export type SearchCacheMode = "fast" | "ai";

export function buildSearchCacheKey({
  mode,
  query,
  category,
  latitude,
  longitude,
  offset,
}: {
  mode: SearchCacheMode;
  query: string;
  category: string;
  latitude?: number | null;
  longitude?: number | null;
  offset: number;
}): string {
  const coordKey =
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    typeof longitude === "number" &&
    Number.isFinite(longitude)
      ? `${latitude.toFixed(3)},${longitude.toFixed(3)}`
      : "";
  return `${mode}::${query.trim().toLocaleLowerCase()}::${category}::${coordKey}::${offset}`;
}

/**
 * Decides whether to trigger a non-blocking background AI refinement request
 * after instant Fast Search results have already painted.
 */
export function shouldRunBackgroundAi({
  aiEnabled,
  query,
  fastTotal,
  isNaturalLanguage,
}: {
  aiEnabled: boolean;
  query: string;
  fastTotal: number;
  isNaturalLanguage: boolean;
}): boolean {
  if (!aiEnabled) return false;
  const trimmed = query.trim();
  if (trimmed.length < 3) return false;
  return isNaturalLanguage || fastTotal === 0;
}

export function shouldAutoSwitchToFast(
  aiFallback: boolean | undefined,
  aiFallbackReason: SearchFallbackReason | undefined,
): boolean {
  if (!aiFallback) return false;
  return (
    aiFallbackReason === "quota" ||
    aiFallbackReason === "rate_limit" ||
    aiFallbackReason === "config" ||
    aiFallbackReason === "unavailable" ||
    aiFallbackReason === "timeout"
  );
}

export function mergeUniqueById<T extends { id: string }>(
  existing: readonly T[],
  incoming: readonly T[],
): T[] {
  const seen = new Set(existing.map((item) => item.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}
