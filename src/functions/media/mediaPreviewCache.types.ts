/** 管理対象のキャッシュには必ず適用中の容量を持たせ、未対応環境と型で区別する。 */
import type { MediaCacheLimits } from "@/functions/media/mediaCacheLimits";

export type MediaPreviewCacheInfo = { managed: true; limits: Readonly<MediaCacheLimits> } | { managed: false };
