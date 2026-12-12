/** 大きなジャンプでも可視セルを先読みセルの一括生成から切り離す。 */
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type MountPreparationBudget, prioritizeMountRanges } from "@/functions/thread/prioritizedMountRange";
import { collectLaidOutRenderRanges, findContiguousLaidOutRange } from "@/functions/thread/virtualizedPreparation";
import {
  isVirtualizedRangeLaidOut,
  mergeVirtualizedRenderRanges,
  retainCommittedRangesUntilReady,
  type VirtualizedRenderRange,
} from "@/functions/thread/virtualizedRenderRange";

/**
 * 既存セルを維持し、先読みセルをフレーム単位で追加する。
 * @param immediateRange 通常フリックで予約待ちを避ける近傍。budgetがある場合だけ予算内で即時追加する。
 * @param urgent 実配置が不足している間、予算付きの後続追加も通常優先度で進める。
 * @param deferExpansion 初回の可視レスが安定するまで画面外の追加予約を止める。可視帯の変更は即時反映する。
 */
export function usePrioritizedMountRanges(
  desired: VirtualizedRenderRange[],
  visible: VirtualizedRenderRange,
  itemCount: number,
  modelId: number,
  enabled: boolean,
  initialVisibleCount = Number.POSITIVE_INFINITY,
  direction: -1 | 0 | 1 = 0,
  budget?: MountPreparationBudget,
  immediateRange?: VirtualizedRenderRange,
  urgent = false,
  deferExpansion = false,
) {
  const committed = useRef({ modelId, ranges: [] as VirtualizedRenderRange[] });
  const [expansion, setExpansion] = useState(committed.current);
  const previous = expansion.modelId === modelId ? expansion.ranges : [];
  const mounted = committed.current.modelId === modelId ? committed.current.ranges : [];
  const immediateDesired = immediateRange
    ? desired
        .map(({ start, end }) => ({
          start: Math.max(start, immediateRange.start),
          end: Math.min(end, immediateRange.end),
        }))
        .filter(({ start, end }) => start <= end)
    : [];
  // 遠い先読みを一括生成せず、進行先の近傍だけを既存の高さ・生成コスト予算で守る。
  const immediate =
    enabled && budget && immediateRange
      ? prioritizeMountRanges(
          immediateDesired,
          [...mounted, ...previous],
          visible,
          itemCount,
          16,
          initialVisibleCount,
          direction,
          budget,
        )
      : [];
  const ranges = enabled
    ? prioritizeMountRanges(
        desired,
        [...mounted, ...previous, ...immediate],
        visible,
        itemCount,
        0,
        deferExpansion ? Number.POSITIVE_INFINITY : initialVisibleCount,
        direction,
      )
    : desired;
  const pending =
    ranges.reduce((count, range) => count + range.end - range.start + 1, 0) <
    desired.reduce((count, range) => count + range.end - range.start + 1, 0);
  const latest = useRef({ desired, ranges, visible, itemCount, initialVisibleCount, direction, budget, urgent });
  useLayoutEffect(() => {
    committed.current = { modelId, ranges };
    latest.current = { desired, ranges, visible, itemCount, initialVisibleCount, direction, budget, urgent };
  });
  useEffect(() => {
    if (!enabled || !pending || deferExpansion) return;
    const frame = requestAnimationFrame(() => {
      const current = latest.current;
      const expand = () => {
        setExpansion((previousExpansion) => {
          // より新しい追加処理が反映済みなら、遅れて届いたtransitionで巻き戻さない。
          if (previousExpansion !== expansion) return previousExpansion;
          return {
            modelId,
            ranges: prioritizeMountRanges(
              current.desired,
              current.ranges,
              current.visible,
              current.itemCount,
              current.budget ? 16 : 8,
              current.initialVisibleCount,
              current.direction,
              current.budget,
            ),
          };
        });
      };
      // 実配置帯が不足している間は、同じ予算の補充を通常優先度で進める。
      if (urgent || current.urgent) expand();
      else startTransition(expand);
    });
    return () => cancelAnimationFrame(frame);
    // 同じ予約をスクロールや配置通知のたびに取り消さず、実行時に最新commitの範囲を使う。
  }, [deferExpansion, enabled, expansion, modelId, pending, urgent]);
  return ranges;
}

/** nativeの配置通知を受けたセルだけを仮表示の解除範囲へ含める。 */
export function useLaidOutRenderRanges(ranges: VirtualizedRenderRange[], modelId: number, enabled: boolean) {
  const ready = useRef({ modelId, indices: new Set<number>(), ranges });
  const [, setRevision] = useState(0);
  const contains = (index: number) => ranges.some((range) => index >= range.start && index <= range.end);
  useLayoutEffect(() => {
    const indices = enabled
      ? new Set(ready.current.modelId === modelId ? [...ready.current.indices].filter(contains) : [])
      : new Set(
          ranges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, offset) => start + offset)),
        );
    ready.current = {
      modelId,
      indices,
      ranges,
    };
  });
  const onLayout = useCallback(
    (index: number) => {
      if (
        ready.current.modelId !== modelId ||
        !ready.current.ranges.some((range) => index >= range.start && index <= range.end)
      )
        return;
      if (ready.current.indices.has(index)) return;
      ready.current.indices.add(index);
      if (enabled) setRevision((current) => current + 1);
    },
    [enabled, modelId],
  );
  const laidOutRanges = enabled
    ? mergeVirtualizedRenderRanges(
        ready.current.modelId === modelId
          ? [...ready.current.indices].filter(contains).map((index) => ({ start: index, end: index }))
          : [],
        Number.MAX_SAFE_INTEGER,
      )
    : ranges;
  return { laidOutRanges, onLayout };
}

type TwoPhaseRenderWindow = {
  itemCount: number;
  committed: VirtualizedRenderRange[];
  coverageDirty: boolean;
  enabled: boolean;
  indices: Set<number>;
  modelId: unknown;
  mounted: VirtualizedRenderRange[];
  requested: VirtualizedRenderRange[];
  required: VirtualizedRenderRange;
  getVisibleRange?: () => VirtualizedRenderRange;
};

/** 配置情報だけを購読し、セルの一覧を再生成しない外部ストア。 */
export type LaidOutCoverageSource = {
  getSnapshot: () => VirtualizedRenderRange[];
  subscribe: (listener: () => void) => () => void;
  /** 公開待ちも含む最新の実配置帯を読む。旧モデルや可視帯の穴はnull。 */
  getLaidOutRange: (visible: VirtualizedRenderRange, modelId: unknown) => VirtualizedRenderRange | null;
};

/** 配置済み範囲が変わったときだけ、解除表示の購読者へ通知する。 */
function createCoverageSource(getLaidOutRange: LaidOutCoverageSource["getLaidOutRange"]) {
  let snapshot: VirtualizedRenderRange[] = [];
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => snapshot,
    getLaidOutRange,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(ranges: VirtualizedRenderRange[]) {
      if (areRenderRangeListsEqual(snapshot, ranges)) return;
      snapshot = ranges;
      for (const listener of listeners) listener();
    },
  };
}

function areRenderRangeListsEqual(left: readonly VirtualizedRenderRange[], right: readonly VirtualizedRenderRange[]) {
  return (
    left.length === right.length &&
    left.every((range, index) => range.start === right[index]?.start && range.end === right[index]?.end)
  );
}

/**
 * 新範囲のnative配置完了を待ってから旧commitを外す二段階描画窓を管理する。
 * @param requested index順に並ぶ、重複のない要求範囲。
 * @param getVisibleRange 配置を急いで公開する範囲。通知時に照会し、その範囲だけRAFを待たず公開する。
 * @param includeLaidOutRanges 現在の描画中に配置済み範囲を参照する呼び出し元だけ有効にする。
 * @param deferCommittedRangeCleanup 次の移動または先読み再開まで、旧窓を外す専用の再描画を省く。
 */
export function useTwoPhaseRenderRanges(
  requested: VirtualizedRenderRange[],
  required: VirtualizedRenderRange,
  itemCount: number,
  modelId: unknown,
  enabled: boolean,
  getVisibleRange?: () => VirtualizedRenderRange,
  includeLaidOutRanges = true,
  deferCommittedRangeCleanup = false,
) {
  const windowRef = useRef<TwoPhaseRenderWindow>({
    itemCount,
    committed: [],
    coverageDirty: true,
    enabled,
    indices: new Set(),
    modelId,
    mounted: [],
    requested: [],
    required,
  });
  const [, setRevision] = useState(0);
  const coverageSourceRef = useRef<ReturnType<typeof createCoverageSource> | null>(null);
  if (coverageSourceRef.current === null) {
    coverageSourceRef.current = createCoverageSource((visible, expectedModelId) => {
      const current = windowRef.current;
      if (current.modelId !== expectedModelId) return null;
      return findContiguousLaidOutRange(current.indices, visible, current.itemCount);
    });
  }
  const coverageSource = coverageSourceRef.current;
  if (windowRef.current.modelId !== modelId) {
    windowRef.current = {
      itemCount,
      committed: [],
      coverageDirty: true,
      enabled,
      indices: new Set(),
      modelId,
      mounted: [],
      requested: [],
      required,
    };
  }
  const coverageFrameRef = useRef<number | null>(null);
  const coverageMicrotaskRef = useRef<object | null>(null);
  /** 現在commitの配置済みindexだけを公開し、未配置セルの解除を防ぐ。 */
  const publishCoverage = useCallback(() => {
    const current = windowRef.current;
    if (!current.coverageDirty) return;
    current.coverageDirty = false;
    coverageSource.publish(collectLaidOutRenderRanges(current.mounted, current.indices));
  }, [coverageSource]);
  /** 配置情報の公開が済んだ場合や破棄時に、予約済みの再描画を取り消す。 */
  const cancelCoverageFrame = useCallback(() => {
    coverageMicrotaskRef.current = null;
    if (coverageFrameRef.current === null) return;
    cancelAnimationFrame(coverageFrameRef.current);
    coverageFrameRef.current = null;
  }, []);
  const activeRef = useRef(true);
  useLayoutEffect(() => {
    activeRef.current = true;
    return () => {
      activeRef.current = false;
      cancelCoverageFrame();
    };
  }, [cancelCoverageFrame]);
  // 別の更新で配置情報を公開できた場合も予約を取り消し、二重の再描画を避ける。
  useLayoutEffect(() => cancelCoverageFrame);
  const requestedReady = isVirtualizedRangeLaidOut(required, windowRef.current.indices);
  const mountRanges = enabled
    ? retainCommittedRangesUntilReady(windowRef.current.committed, requested, requestedReady, itemCount)
    : requested;
  const containsMountedIndex = (index: number) =>
    mountRanges.some((range) => index >= range.start && index <= range.end);

  useLayoutEffect(() => {
    const current = windowRef.current;
    if (current.modelId !== modelId) return;
    const mountedChanged = !areRenderRangeListsEqual(current.mounted, mountRanges);
    if (enabled) {
      if (mountedChanged) {
        for (const index of current.indices) {
          if (!containsMountedIndex(index)) {
            current.indices.delete(index);
            current.coverageDirty = true;
          }
        }
      }
    } else if (current.enabled || mountedChanged) {
      current.indices = new Set(
        mountRanges.flatMap(({ start, end }) => Array.from({ length: end - start + 1 }, (_, offset) => start + offset)),
      );
      current.coverageDirty = true;
    }
    current.enabled = enabled;
    current.mounted = mountRanges;
    current.requested = requested;
    current.required = required;
    current.getVisibleRange = getVisibleRange;
    current.itemCount = itemCount;
    publishCoverage();
    const nextCommitted =
      !enabled || isVirtualizedRangeLaidOut(required, current.indices) ? requested : current.committed;
    if (!areRenderRangeListsEqual(current.committed, nextCommitted)) {
      current.committed = nextCommitted;
      // 既に要求範囲だけを返しているcommitでは追加のReact更新は不要。
      if (!deferCommittedRangeCleanup && !areRenderRangeListsEqual(mountRanges, nextCommitted))
        setRevision((revision) => revision + 1);
    }
  });

  /** 画面内セルの配置確認は次の描画フレームまで待たず、同じJS処理の末尾でまとめて公開する。 */
  const scheduleVisibleCoverage = useCallback(() => {
    if (coverageFrameRef.current !== null) cancelAnimationFrame(coverageFrameRef.current);
    coverageFrameRef.current = null;
    if (coverageMicrotaskRef.current !== null) return;
    const request = {};
    const current = windowRef.current;
    coverageMicrotaskRef.current = request;
    queueMicrotask(() => {
      if (coverageMicrotaskRef.current !== request) return;
      coverageMicrotaskRef.current = null;
      if (activeRef.current && windowRef.current === current) publishCoverage();
    });
  }, [publishCoverage]);

  const onLayout = useCallback(
    (index: number) => {
      const current = windowRef.current;
      if (
        !activeRef.current ||
        current.modelId !== modelId ||
        !current.mounted.some((range) => index >= range.start && index <= range.end) ||
        current.indices.has(index)
      )
        return;
      const wasRequiredReady = isVirtualizedRangeLaidOut(current.required, current.indices);
      current.indices.add(index);
      current.coverageDirty = true;
      const requiredReady = isVirtualizedRangeLaidOut(current.required, current.indices);
      if (enabled && requiredReady) {
        current.committed = current.requested;
      }
      if (!enabled) return;
      const visible = current.getVisibleRange?.();
      const visibleItem = visible !== undefined && index >= visible.start && index <= visible.end;
      if (requiredReady && !wasRequiredReady) {
        cancelCoverageFrame();
        publishCoverage();
        // 旧窓を解放する必要がある場合だけ、セル一覧へ更新を要求する。
        if (!deferCommittedRangeCleanup && !areRenderRangeListsEqual(current.mounted, current.requested)) {
          setRevision((revision) => revision + 1);
        }
      } else if (visibleItem) {
        scheduleVisibleCoverage();
      } else if (coverageFrameRef.current === null && coverageMicrotaskRef.current === null) {
        // 可視範囲の一部と先読みセルも配置済みとして公開し、通知の連発は1フレームへ集約する。
        coverageFrameRef.current = requestAnimationFrame(() => {
          coverageFrameRef.current = null;
          if (windowRef.current === current) publishCoverage();
        });
      }
    },
    [cancelCoverageFrame, deferCommittedRangeCleanup, enabled, modelId, publishCoverage, scheduleVisibleCoverage],
  );
  const laidOutRanges = includeLaidOutRanges
    ? enabled
      ? collectLaidOutRenderRanges(mountRanges, windowRef.current.indices)
      : mountRanges
    : [];
  return { coverageSource, laidOutRanges, mountRanges, onLayout };
}
