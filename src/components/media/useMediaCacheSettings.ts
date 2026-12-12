/** 容量設定の読込・直列保存・削除と、画面終了後や古い処理の結果を管理する。 */
import { useEffect, useRef, useState } from "react";
import { createLoadedSettingsQueue } from "@/functions/common/loadedSettingsQueue";
import {
  DEFAULT_MEDIA_CACHE_LIMITS,
  type EditableMediaCacheKey,
  type MediaCacheLimits,
  normalizeMediaCacheLimits,
} from "@/functions/media/mediaCacheLimits";
import { getMediaCacheErrorMessage } from "@/functions/media/mediaCacheOperations";
import { loadMediaCacheLimits, saveMediaCacheLimits } from "@/functions/media/mediaCacheSettings";
import {
  clearMediaPreviewCache,
  getMediaPreviewCacheInfo,
  type MediaPreviewCacheInfo,
} from "@/functions/media/mediaPreviewCache";

/** 表示処理から非同期操作を分離し、最新操作の結果だけを画面へ反映する。 */
export function useMediaCacheSettings() {
  const active = useRef(false);
  const revision = useRef(0);
  const clearingOperation = useRef<Promise<void> | null>(null);
  const [limits, setLimits] = useState<Readonly<MediaCacheLimits>>(DEFAULT_MEDIA_CACHE_LIMITS);
  const [info, setInfo] = useState<MediaPreviewCacheInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [queue] = useState(() =>
    createLoadedSettingsQueue<Readonly<MediaCacheLimits>>(
      DEFAULT_MEDIA_CACHE_LIMITS,
      loadMediaCacheLimits,
      saveMediaCacheLimits,
      (next) => {
        if (active.current) setLimits(next);
      },
    ),
  );

  useEffect(() => {
    let current = true;
    active.current = true;
    void getMediaPreviewCacheInfo()
      .then(async (value) => {
        if (value.managed) await queue.reload();
        if (!current) return;
        setInfo(value);
        setLoaded(true);
      })
      .catch(() => {
        if (current) setError("キャッシュ設定を読み込めませんでした。画面を開き直してください。");
      });
    return () => {
      current = false;
      active.current = false;
      revision.current += 1;
    };
  }, [queue]);

  /** 次の操作を開始し、それ以前のエラー・成功メッセージを破棄する。 */
  const beginOperation = () => {
    setError(null);
    setMessage(null);
    return ++revision.current;
  };
  /** 読込済みの設定だけを保存し、古い保存失敗は画面に再表示しない。 */
  const save = async (next: Readonly<MediaCacheLimits>) => {
    if (!loaded || !info?.managed) return;
    const request = beginOperation();
    try {
      await queue.update(normalizeMediaCacheLimits(next));
    } catch (reason) {
      if (active.current && revision.current === request)
        setError(getMediaCacheErrorMessage(reason, "キャッシュ容量を保存できませんでした"));
    }
  };
  /** 同じ削除を共有し、閉じた画面や別の操作へ結果を上書きしない。 */
  const clear = () => {
    if (clearingOperation.current) return clearingOperation.current;
    if (!loaded || !info?.managed) return Promise.resolve();
    const request = beginOperation();
    setClearing(true);
    const operation = (async () => {
      try {
        await clearMediaPreviewCache();
        if (active.current && revision.current === request) setMessage("画像・動画キャッシュを削除しました");
      } catch (reason) {
        if (active.current && revision.current === request)
          setError(getMediaCacheErrorMessage(reason, "キャッシュを削除できませんでした"));
      } finally {
        clearingOperation.current = null;
        if (active.current) setClearing(false);
      }
    })();
    clearingOperation.current = operation;
    return operation;
  };

  return {
    limits,
    info,
    loaded,
    clearing,
    message,
    error,
    clear,
    update: (key: EditableMediaCacheKey, value: number) => save({ ...queue.getCurrent(), [key]: value }),
    reset: () => save(DEFAULT_MEDIA_CACHE_LIMITS),
  };
}
