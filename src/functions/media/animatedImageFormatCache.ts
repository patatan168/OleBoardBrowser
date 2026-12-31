/** Androidの画像形式判定とキャッシュ削除で共有する、URL単位の判定結果。 */
import { createCacheReadTracker } from "../common/cacheReadTracker.ts";
import { setRecentEntry } from "../common/setRecentEntry.ts";
import type { AnimatedImageFormat } from "./animatedImageFormat";

const FORMAT_LIMIT = 512;
const formats = new Map<string, AnimatedImageFormat | null>();
const reads = createCacheReadTracker<AnimatedImageFormat>();

/** 静止画の判定も保持する。判定失敗は記録せず、同じURLへの並行要求は一度で処理する。 */
export function readAnimatedImageFormat(
  url: string,
  detect: () => Promise<AnimatedImageFormat | null>,
  onError: (reason: unknown) => void,
) {
  const cached = formats.get(url);
  if (cached !== undefined) return Promise.resolve(cached);
  return reads.read(url, async (canRemember) => {
    try {
      const format = await detect();
      if (canRemember()) setRecentEntry(formats, url, format, FORMAT_LIMIT);
      return format;
    } catch (reason) {
      if (canRemember()) onError(reason);
      return null;
    }
  });
}

/** 修復または削除した画像について、変更前の判定と遅れて届く結果を無効にする。 */
export function invalidateAnimatedImageFormats(url?: string) {
  reads.invalidate(url);
  if (url === undefined) formats.clear();
  else formats.delete(url);
}
