/** スクロールの実測値から閲覧位置を取得し、操作の停止後に保存する。 */
import { useCallback, useRef } from "react";
import { isPostedResponseEndSessionLocked } from "@/functions/thread/postedResponseEndSession";
import { resolveLastVisibleResponseBodyNumber } from "@/functions/thread/responseBodyVisibility";
import { resolveResponseRelativeReadOffset, saveThreadReadPosition } from "@/functions/thread/threadReadPosition";
import type { ThreadCoreRuntimeDependencies } from "./threadScreenDependencies";
import {
  clearTimer,
  type IdleCallbackCanceller,
  type IdleCallbackScheduler,
  READ_POSITION_END_TOLERANCE,
  READ_POSITION_IDLE_TIMEOUT,
  READ_POSITION_SAVE_DELAY,
} from "./threadScreenTiming";

type ReadPositionSaveDependencies = Pick<
  ThreadCoreRuntimeDependencies,
  | "ephemeral"
  | "contentEndNavigationSnapshotRef"
  | "displayedDatRef"
  | "firstVisibleListIndexRef"
  | "genericContentEndRuntimeRef"
  | "initialEndRestoreRuntimeRef"
  | "lastVisibleListIndexRef"
  | "listContentHeightRef"
  | "listRef"
  | "listScrollActiveRef"
  | "listViewportHeightRef"
  | "parsedDatRef"
  | "pendingReadPositionRef"
  | "postedResponseEndSessionRef"
  | "rawSearchActiveRef"
  | "readBoundaryMarkerLayoutRef"
  | "readMarkerResponseNumberRef"
  | "renderedSearchActiveRef"
  | "responseBodyLayoutsRef"
  | "restoreCompletedRef"
  | "scrollOffsetRef"
  | "searchRestorePendingRef"
  | "searchReturnPositionRef"
  | "urlRef"
  | "viewportWidthRef"
>;

/** 閲覧位置の採取、保留、破棄と、同じ末尾状態への保存を管理する。 */
export function useThreadReadPositionSave({
  ephemeral,
  contentEndNavigationSnapshotRef,
  displayedDatRef,
  firstVisibleListIndexRef,
  genericContentEndRuntimeRef,
  initialEndRestoreRuntimeRef,
  lastVisibleListIndexRef,
  listContentHeightRef,
  listRef,
  listScrollActiveRef,
  listViewportHeightRef,
  parsedDatRef,
  pendingReadPositionRef,
  postedResponseEndSessionRef,
  rawSearchActiveRef,
  readBoundaryMarkerLayoutRef,
  readMarkerResponseNumberRef,
  renderedSearchActiveRef,
  responseBodyLayoutsRef,
  restoreCompletedRef,
  scrollOffsetRef,
  searchRestorePendingRef,
  searchReturnPositionRef,
  urlRef,
  viewportWidthRef,
}: ReadPositionSaveDependencies) {
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleSaveHandleRef = useRef<number | null>(null);
  const readPositionActivityAtRef = useRef(0);

  /** 現在の実測値から、本文が表示領域へ入っている最大レス番号を返す。 */
  const getLastBodyVisibleResponseNumber = useCallback(() => {
    const metrics = listRef.current?.getScrollbarMetrics();
    const markerLayout = readBoundaryMarkerLayoutRef.current;
    const markerResponseNumber = readMarkerResponseNumberRef.current;
    const markerHeight =
      markerLayout?.url === urlRef.current && markerLayout.responseNumber === markerResponseNumber
        ? markerLayout.height
        : 0;
    return resolveLastVisibleResponseBodyNumber({
      bodyLayouts:
        responseBodyLayoutsRef.current.url === urlRef.current ? responseBodyLayoutsRef.current.layouts : new Map(),
      firstVisibleListIndex: metrics?.firstVisibleIndex ?? firstVisibleListIndexRef.current,
      getItemLayout: (index) => listRef.current?.getLayout(index),
      items: displayedDatRef.current,
      lastVisibleListIndex: metrics?.lastVisibleIndex ?? lastVisibleListIndexRef.current,
      readMarkerHeight: markerHeight,
      readMarkerResponseNumber: markerResponseNumber,
      scrollOffset: metrics?.scrollOffset ?? scrollOffsetRef.current,
      viewportHeight: metrics?.viewportHeight ?? listViewportHeightRef.current,
    });
  }, [
    displayedDatRef,
    firstVisibleListIndexRef,
    lastVisibleListIndexRef,
    listRef,
    listViewportHeightRef,
    readBoundaryMarkerLayoutRef,
    readMarkerResponseNumberRef,
    responseBodyLayoutsRef,
    scrollOffsetRef,
    urlRef,
  ]);

  /** 待機中のアイドル保存を取り消す。 */
  const cancelIdleReadPositionFlush = useCallback(() => {
    if (idleSaveHandleRef.current === null) return;
    const cancelIdleCallback = (globalThis as typeof globalThis & { cancelIdleCallback?: IdleCallbackCanceller })
      .cancelIdleCallback;
    if (cancelIdleCallback) cancelIdleCallback(idleSaveHandleRef.current);
    idleSaveHandleRef.current = null;
  }, []);

  /** 保存待ちになっている最終閲覧レス番号を直ちに永続化する。 */
  const flushReadPosition = useCallback(() => {
    clearTimer(saveTimerRef);
    cancelIdleReadPositionFlush();
    const pending = pendingReadPositionRef.current;
    pendingReadPositionRef.current = null;
    if (!pending || ephemeral) return;
    const currentContentEndSnapshot =
      listRef.current?.getContentEndNavigationSnapshot() ?? contentEndNavigationSnapshotRef.current;
    const requiresSettledTarget = pending.contentEndSnapshot.status === "settled";
    const targetUnchanged =
      currentContentEndSnapshot !== null &&
      (!requiresSettledTarget ||
        (currentContentEndSnapshot.geometryRevision === pending.contentEndSnapshot.geometryRevision &&
          currentContentEndSnapshot.modelRevision === pending.contentEndSnapshot.modelRevision &&
          currentContentEndSnapshot.requestId === pending.contentEndSnapshot.requestId &&
          currentContentEndSnapshot.targetRevision === pending.contentEndSnapshot.targetRevision));
    const status = currentContentEndSnapshot?.status;
    if (!targetUnchanged || (requiresSettledTarget ? status !== "settled" : status === "seeking")) {
      return;
    }
    void saveThreadReadPosition(pending.url, pending.position).catch(() => undefined);
  }, [cancelIdleReadPositionFlush, contentEndNavigationSnapshotRef, ephemeral, listRef, pendingReadPositionRef]);

  /** 描画が空いた時点まで永続化を遅らせ、停止直後のフレームを塞がない。 */
  const queueIdleReadPositionFlush = useCallback(() => {
    if (idleSaveHandleRef.current !== null) return;
    const requestIdleCallback = (globalThis as typeof globalThis & { requestIdleCallback?: IdleCallbackScheduler })
      .requestIdleCallback;
    if (!requestIdleCallback) {
      flushReadPosition();
      return;
    }
    idleSaveHandleRef.current = requestIdleCallback(
      () => {
        idleSaveHandleRef.current = null;
        flushReadPosition();
      },
      { timeout: READ_POSITION_IDLE_TIMEOUT },
    );
  }, [flushReadPosition]);

  /** 慣性開始などで保存を延期し、最後に採取した位置は保持する。 */
  const pauseReadPositionSave = useCallback(() => {
    clearTimer(saveTimerRef);
    cancelIdleReadPositionFlush();
  }, [cancelIdleReadPositionFlush]);

  /** 投稿や末尾移動が位置を確定するまで、保存予約と直前の候補を破棄する。 */
  const discardReadPositionSave = useCallback(() => {
    pauseReadPositionSave();
    pendingReadPositionRef.current = null;
  }, [pauseReadPositionSave, pendingReadPositionRef]);

  /**
   * 移動中も最新の既読候補を保持し、通常のストレージ書き込みだけを停止後へ遅らせる。
   *
   * @param firstVisibleResponseNumber 保存する先頭のレス番号。
   */
  const scheduleReadPositionSave = useCallback(
    (firstVisibleResponseNumber: number | null = null) => {
      if (
        !restoreCompletedRef.current ||
        rawSearchActiveRef.current ||
        renderedSearchActiveRef.current ||
        searchReturnPositionRef.current !== null ||
        searchRestorePendingRef.current ||
        initialEndRestoreRuntimeRef.current !== null ||
        genericContentEndRuntimeRef.current !== null ||
        listRef.current?.isContentEndNavigationPending() === true ||
        isPostedResponseEndSessionLocked(postedResponseEndSessionRef.current)
      )
        return;
      const responseNumber = getLastBodyVisibleResponseNumber();
      if (responseNumber <= 0) return;
      const anchor = listRef.current?.getScrollAnchor() ?? null;
      const scrollOffset = anchor?.offset ?? scrollOffsetRef.current;
      const firstVisibleResponse = anchor ? displayedDatRef.current[anchor.index] : undefined;
      const markerLayout = readBoundaryMarkerLayoutRef.current;
      const markerResponseNumber = readMarkerResponseNumberRef.current;
      const markerHeight =
        markerLayout?.url === urlRef.current && markerLayout.responseNumber === markerResponseNumber
          ? markerLayout.height
          : null;
      const items = displayedDatRef.current;
      // 通常の連番なら次レスの配列位置は既読番号と同じ。ツリーや非表示でずれた場合のみ探す。
      let nextBoundaryIndex = responseNumber;
      if (items[nextBoundaryIndex]?.index !== responseNumber + 1) {
        nextBoundaryIndex = -1;
        let nextBoundaryResponseNumber = Number.POSITIVE_INFINITY;
        for (let index = 0; index < items.length; index += 1) {
          const item = items[index];
          if (item && item.index > responseNumber && item.index < nextBoundaryResponseNumber) {
            nextBoundaryIndex = index;
            nextBoundaryResponseNumber = item.index;
            if (item.index === responseNumber + 1) break;
          }
        }
      }
      const nextBoundaryLayout = nextBoundaryIndex >= 0 ? listRef.current?.getLayout(nextBoundaryIndex) : undefined;
      const maximumOffset = Math.max(0, listContentHeightRef.current - listViewportHeightRef.current);
      const contentEndSnapshot = listRef.current?.getContentEndNavigationSnapshot();
      if (!contentEndSnapshot || contentEndSnapshot.status === "seeking") return;
      contentEndNavigationSnapshotRef.current = contentEndSnapshot;
      pendingReadPositionRef.current = {
        contentEndSnapshot,
        url: urlRef.current,
        position: {
          responseNumber,
          firstVisibleResponseNumber: firstVisibleResponse?.index ?? firstVisibleResponseNumber,
          offsetWithinResponse: resolveResponseRelativeReadOffset(
            firstVisibleResponse ? (anchor?.offsetWithinItem ?? null) : null,
            firstVisibleResponse?.index ?? null,
            markerResponseNumber,
            markerHeight,
          ),
          offsetIsResponseRelative: true,
          readBoundaryViewportOffset: anchor && nextBoundaryLayout ? nextBoundaryLayout.y - anchor.offset : null,
          scrollOffset,
          viewportWidth: viewportWidthRef.current || null,
          atEnd: listContentHeightRef.current > 0 && scrollOffset >= maximumOffset - READ_POSITION_END_TOLERANCE,
          responseCount: parsedDatRef.current.length,
        },
      };
      readPositionActivityAtRef.current = Date.now();
      if (listScrollActiveRef.current) return;
      if (saveTimerRef.current || idleSaveHandleRef.current !== null) return;

      const flushAfterSettling = () => {
        saveTimerRef.current = null;
        const remainingDelay = READ_POSITION_SAVE_DELAY - (Date.now() - readPositionActivityAtRef.current);
        if (remainingDelay > 0) {
          saveTimerRef.current = setTimeout(flushAfterSettling, remainingDelay);
          return;
        }
        queueIdleReadPositionFlush();
      };
      saveTimerRef.current = setTimeout(flushAfterSettling, READ_POSITION_SAVE_DELAY);
    },
    [
      contentEndNavigationSnapshotRef,
      displayedDatRef,
      genericContentEndRuntimeRef,
      getLastBodyVisibleResponseNumber,
      initialEndRestoreRuntimeRef,
      listContentHeightRef,
      listRef,
      listScrollActiveRef,
      listViewportHeightRef,
      parsedDatRef,
      pendingReadPositionRef,
      postedResponseEndSessionRef,
      queueIdleReadPositionFlush,
      rawSearchActiveRef,
      readBoundaryMarkerLayoutRef,
      readMarkerResponseNumberRef,
      renderedSearchActiveRef,
      restoreCompletedRef,
      scrollOffsetRef,
      searchRestorePendingRef,
      searchReturnPositionRef,
      urlRef,
      viewportWidthRef,
    ],
  );

  return {
    getLastBodyVisibleResponseNumber,
    scheduleReadPositionSave,
    flushReadPosition,
    cancelIdleReadPositionFlush,
    pauseReadPositionSave,
    discardReadPositionSave,
  };
}
