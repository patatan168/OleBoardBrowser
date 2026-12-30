/** 行幅・並び・フォント設定の世代を照合し、古い非同期計測を一覧へ反映しない。 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";

type Options<Item> = {
  items: readonly Item[];
  modelId: number;
  width: number;
  fontScale: number;
  ready: boolean;
  prepare?: (width: number) => Promise<ReadonlyMap<string, number> | null>;
  getHeightIdentity?: (item: Item) => string;
  onPrepared: (heights: ReadonlyMap<string, number>) => boolean;
};
type Prepared<Item> = Pick<Options<Item>, "items" | "modelId" | "width" | "fontScale"> & {
  heights: ReadonlyMap<string, number>;
};

/**
 * 確定した行幅でだけ事前計測を行い、実測値は描画側の観測値で上書きできる推定として返す。
 * @param options データ世代、行幅、背景計測と表示中の位置を維持する反映処理。
 * @returns 現在の高さと操作終了時の反映関数。未準備・非対応の高さはnull。
 */
export function usePreparedHomeHeights<Item extends { key: string }>({
  items,
  modelId,
  width,
  fontScale,
  ready,
  prepare,
  getHeightIdentity,
  onPrepared,
}: Options<Item>) {
  const [prepared, setPrepared] = useState<Prepared<Item> | null>(null);
  const pendingRef = useRef<Prepared<Item> | null>(null);
  const currentRef = useRef({ items, modelId, width, fontScale });
  const onPreparedRef = useRef(onPrepared);
  useLayoutEffect(() => {
    onPreparedRef.current = onPrepared;
    currentRef.current = { items, modelId, width, fontScale };
  });
  /** 操作終了時に保留した結果を反映する。旧世代と破棄後の結果は使わない。 */
  const flush = useCallback(() => {
    const pending = pendingRef.current;
    if (!pending) return;
    const current = currentRef.current;
    if (
      pending.items !== current.items ||
      pending.modelId !== current.modelId ||
      pending.width !== current.width ||
      pending.fontScale !== current.fontScale
    ) {
      pendingRef.current = null;
      return;
    }
    if (!onPreparedRef.current(pending.heights)) return;
    pendingRef.current = null;
    setPrepared(pending);
  }, []);
  useLayoutEffect(flush);
  const heights = useMemo(() => {
    if (!prepared || prepared.width !== width || prepared.fontScale !== fontScale) return null;
    if (prepared.items === items && prepared.modelId === modelId) return prepared.heights;
    if (!getHeightIdentity) return null;
    // 新しい計測を待つ間も、同じ題名の行は確定済みの高さで置き換える。
    const previousIdentities = new Map<string, string>();
    for (const item of prepared.items) previousIdentities.set(item.key, getHeightIdentity(item));
    const reusable = new Map<string, number>();
    for (const item of items) {
      const height = prepared.heights.get(item.key);
      if (height !== undefined && previousIdentities.get(item.key) === getHeightIdentity(item)) {
        reusable.set(item.key, height);
      }
    }
    return reusable;
  }, [fontScale, getHeightIdentity, items, modelId, prepared, width]);
  // レス数や順序だけが変わったときは、全行をAndroidへ送り直さない。
  const fullyMeasured = heights?.size === items.length;
  useEffect(() => {
    if (fullyMeasured || !ready || !prepare || width <= 0) return;
    let active = true;
    const started = performance.now();
    void prepare(width)
      .then((heights) => {
        if (!active || heights === null) return;
        pendingRef.current = { items, modelId, width, fontScale, heights };
        flush();
        traceThreadLayout("home-premeasure-complete", {
          count: heights.size,
          width,
          fontScale,
          elapsedMs: performance.now() - started,
        });
      })
      .catch(() => {
        if (active) traceThreadLayout("home-premeasure-failed", { modelId, width });
      });
    return () => {
      active = false;
      pendingRef.current = null;
    };
  }, [flush, fullyMeasured, fontScale, items, modelId, prepare, ready, width]);
  return { heights, flush };
}
