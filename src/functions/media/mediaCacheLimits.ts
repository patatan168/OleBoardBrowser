/** メディア別のディスク容量をMB単位で検証する。 */
import policy from "@/constants/mediaCachePolicy.json";

type Definitions = typeof policy.caches;
export type MediaCacheKey = keyof Definitions;
export type EditableMediaCacheKey = {
  [K in MediaCacheKey]: Definitions[K] extends { fixed: boolean } ? never : K;
}[MediaCacheKey];
export type MediaCacheLimits = { [K in MediaCacheKey]: number };
export type MediaCacheField = Readonly<{
  key: MediaCacheKey;
  label: string;
  fixed: boolean;
  defaultMb: number;
}>;
export const MEDIA_CACHE_FIELDS: readonly MediaCacheField[] = Object.freeze(
  Object.entries(policy.caches).map(([key, spec]) =>
    Object.freeze({
      key: key as MediaCacheKey,
      label: spec.label,
      defaultMb: spec.defaultMb,
      fixed: "fixed" in spec && spec.fixed,
    }),
  ),
);
export const EDITABLE_MEDIA_CACHE_FIELDS = Object.freeze(
  MEDIA_CACHE_FIELDS.filter((field): field is MediaCacheField & { key: EditableMediaCacheKey } => !field.fixed),
);
export const DEFAULT_MEDIA_CACHE_LIMITS: Readonly<MediaCacheLimits> = Object.freeze(
  Object.fromEntries(MEDIA_CACHE_FIELDS.map(({ key, defaultMb }) => [key, defaultMb])) as MediaCacheLimits,
);
export const MIN_MEDIA_CACHE_CAPACITY_MB = policy.range.minimumMb;
export const MAX_MEDIA_CACHE_CAPACITY_MB = policy.range.maximumMb;
export const MEDIA_CACHE_STORAGE = Object.freeze(policy.storage);
export const AUXILIARY_MEDIA_CACHE_ITEM_LIMITS = Object.freeze({
  animatedOriginal: policy.caches.animatedOriginalMb.maximumEntries,
  videoThumbnail: policy.caches.videoThumbnailMb.maximumEntries,
});

/** 調整可能な画像・動画・アニメ原本は200MB以上、動画サムネイルは64MB固定とする。 */
export function getMinimumMediaCacheCapacityMb(key: MediaCacheKey): number {
  return "fixed" in policy.caches[key] ? DEFAULT_MEDIA_CACHE_LIMITS[key] : MIN_MEDIA_CACHE_CAPACITY_MB;
}

/** 未保存・破損値は種類ごとの既定値へ戻し、数値は保存可能な整数MBへ収める。 */
export function normalizeMediaCacheLimits(value: unknown): MediaCacheLimits {
  const source = value && typeof value === "object" ? (value as Partial<MediaCacheLimits>) : {};
  const capacity = (key: MediaCacheKey) => {
    if ("fixed" in policy.caches[key]) return DEFAULT_MEDIA_CACHE_LIMITS[key];
    const raw = source[key];
    return typeof raw === "number" && Number.isFinite(raw)
      ? Math.min(MAX_MEDIA_CACHE_CAPACITY_MB, Math.max(getMinimumMediaCacheCapacityMb(key), Math.round(raw)))
      : DEFAULT_MEDIA_CACHE_LIMITS[key];
  };
  return Object.fromEntries(MEDIA_CACHE_FIELDS.map(({ key }) => [key, capacity(key)])) as MediaCacheLimits;
}
