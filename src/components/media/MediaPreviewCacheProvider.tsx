import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import {
  checkMediaPreviewCache,
  configureMediaPreviewCache,
  hasMediaPreviewCache,
} from "@/functions/media/mediaPreviewCache";

const MediaPreviewCacheReadyContext = createContext(false);
const EMPTY_CACHED_MEDIA_PREVIEW_URLS: ReadonlySet<string> = new Set();

/** 2つのURL集合が同じ内容かを判定し、不要な購読側の再描画を避ける。 */
function areUrlSetsEqual(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  if (left.size !== right.size) return false;
  for (const url of left) {
    if (!right.has(url)) return false;
  }
  return true;
}

/** ネイティブ画像キャッシュを一度だけ設定し、確認可能な状態を全画面へ共有する。 */
export function MediaPreviewCacheProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void configureMediaPreviewCache()
      .catch(() => undefined)
      .then(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return <MediaPreviewCacheReadyContext.Provider value={ready}>{children}</MediaPreviewCacheReadyContext.Provider>;
}

/** ネイティブキャッシュ設定の準備状態を返す。 */
export function useMediaPreviewCacheReady() {
  return useContext(MediaPreviewCacheReadyContext);
}

/**
 * 指定URL群について、ネイティブディスクキャッシュ済みのものを非同期で返す。
 * @param urls 確認する画像URL。
 * @param enabled falseの場合はネイティブキャッシュを照会しない。
 * @returns この実行中またはディスク上でキャッシュ済みと確認できたURL集合。
 */
export function useCachedMediaPreviewUrls(urls: readonly string[], enabled: boolean) {
  const ready = useMediaPreviewCacheReady();
  const [cachedUrls, setCachedUrls] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let active = true;
    if (!enabled) {
      return () => {
        active = false;
      };
    }
    const knownUrls = new Set(urls.filter(hasMediaPreviewCache));
    setCachedUrls((current) => (areUrlSetsEqual(current, knownUrls) ? current : knownUrls));
    if (!ready || knownUrls.size === urls.length) {
      return () => {
        active = false;
      };
    }
    void Promise.all(
      urls.map(async (url) => ({ url, cached: knownUrls.has(url) || (await checkMediaPreviewCache(url)) })),
    ).then((results) => {
      if (!active) return;
      const nextCachedUrls = new Set(results.filter((result) => result.cached).map((result) => result.url));
      setCachedUrls((current) => (areUrlSetsEqual(current, nextCachedUrls) ? current : nextCachedUrls));
    });
    return () => {
      active = false;
    };
  }, [enabled, ready, urls]);

  return enabled ? cachedUrls : EMPTY_CACHED_MEDIA_PREVIEW_URLS;
}
