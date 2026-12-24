/** スレッドのスクロールバーを表示する間だけ、勢い・被参照数・リンクを集計する。 */
import { type ComponentProps, useEffect, useMemo, useRef, useState } from "react";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { yieldDatNativeControl } from "@/functions/dat/yieldDatNativeControl";
import type { NgMatch } from "@/functions/ng/ngRules";
import {
  getScrollbarResponseHighlightLevels,
  type ResponseHighlightLevel,
  resolveResponseHighlightLevel,
} from "@/functions/settings/interactionSettings";
import { getOrCreateThreadActivityBins, type ThreadActivityBinsCache } from "@/functions/thread/threadActivity";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import {
  createThreadLinkMarkers,
  createThreadLinkMarkerVisibility,
  getVisibleThreadLinkMarkers,
  hasSameThreadLinkMarkerRequest,
  projectThreadLinkMarkers,
  type ThreadLinkMarkerRequest,
  type ThreadLinkMarkerResult,
} from "@/functions/thread/threadLinkMarkers";
import type { ThreadReferenceMarker } from "./ThreadActivityGraph";
import { ThreadActivityScrollbar } from "./ThreadActivityScrollbar";

type Source = {
  displayedDat: readonly typeParseDat[];
  responseReferenceCounts: ReadonlyMap<number, number>;
  highlightLevels: readonly ResponseHighlightLevel[];
  knownBoardUrlSet: ReadonlySet<string>;
  ngMatchesByIndex: ReadonlyMap<number, NgMatch>;
  revealedNgIndexes: ReadonlySet<number>;
  classifyLinks: boolean;
};

type Props = Omit<
  ComponentProps<typeof ThreadActivityScrollbar>,
  "activityBins" | "linkMarkers" | "referenceMarkers"
> & { source: Source };

/** 分類途中の通知や検索結果の切り替えによる更新をスクロールバー内に閉じ込める。 */
function useThreadLinkMarkers(
  threadUrl: string,
  { displayedDat, knownBoardUrlSet, ngMatchesByIndex, revealedNgIndexes, classifyLinks }: Source,
) {
  const isContentVisible = useMemo(
    () => createThreadLinkMarkerVisibility(ngMatchesByIndex, revealedNgIndexes),
    [ngMatchesByIndex, revealedNgIndexes],
  );
  const linkMarkerRequest = useMemo<ThreadLinkMarkerRequest | null>(
    () =>
      classifyLinks && displayedDat.length
        ? { threadUrl, items: displayedDat, knownBoardUrls: knownBoardUrlSet, isContentVisible }
        : null,
    [classifyLinks, displayedDat, knownBoardUrlSet, isContentVisible, threadUrl],
  );
  const runningLinkMarkers = useRef<{ request: ThreadLinkMarkerRequest; controller: AbortController } | null>(null);
  const [linkMarkerResult, setLinkMarkerResult] = useState<ThreadLinkMarkerResult | null>(null);
  const projectedMarkers = useMemo(
    () => projectThreadLinkMarkers(linkMarkerResult, linkMarkerRequest),
    [linkMarkerResult, linkMarkerRequest],
  );
  const scrollbarLinkMarkers = useMemo(
    () => projectedMarkers ?? getVisibleThreadLinkMarkers(linkMarkerResult, linkMarkerRequest),
    [linkMarkerResult, linkMarkerRequest, projectedMarkers],
  );
  useEffect(() => {
    const running = runningLinkMarkers.current;
    if (hasSameThreadLinkMarkerRequest(running?.request ?? null, linkMarkerRequest)) return;
    running?.controller.abort();
    runningLinkMarkers.current = null;
    if (!linkMarkerRequest || projectedMarkers) return;
    const { items, knownBoardUrls, isContentVisible } = linkMarkerRequest;
    const controller = new AbortController();
    runningLinkMarkers.current = { request: linkMarkerRequest, controller };
    const startedAt = performance.now();
    /** 再分類が続く場合は、この一覧で確定した丸印を先に表示する。 */
    const publishMarkers = (markers: ThreadLinkMarkerResult["markers"], partial = false) => {
      if (!controller.signal.aborted) setLinkMarkerResult({ request: linkMarkerRequest, markers, partial });
    };
    void createThreadLinkMarkers(
      items,
      knownBoardUrls,
      isContentVisible,
      controller.signal,
      yieldDatNativeControl,
      scrollbarLinkMarkers === undefined
        ? undefined
        : { reusableMarkers: scrollbarLinkMarkers, onPartial: (markers) => publishMarkers(markers, true) },
    ).then((markers) => {
      if (!markers || controller.signal.aborted) return;
      publishMarkers(markers);
      traceThreadLayout("scrollbar-link-markers-ready", {
        durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
        itemCount: items.length,
        markerCount: markers.length,
      });
    });
  }, [linkMarkerRequest, projectedMarkers, scrollbarLinkMarkers]);
  useEffect(
    () => () => {
      runningLinkMarkers.current?.controller.abort();
      runningLinkMarkers.current = null;
    },
    [],
  );
  return scrollbarLinkMarkers;
}

/** スレッド固有の集計結果と操作用のrefを共通スクロールバーへ渡す。 */
export function ThreadResponseScrollbar({ source, ...props }: Props) {
  const { displayedDat, responseReferenceCounts, highlightLevels } = source;
  const linkMarkers = useThreadLinkMarkers(props.positionKey, source);
  const [binsCache] = useState<ThreadActivityBinsCache>(() => new WeakMap());
  const activityBins = useMemo(() => {
    const startedAt = performance.now();
    const bins = getOrCreateThreadActivityBins(binsCache, displayedDat);
    traceThreadLayout("activity-bins-build", {
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      itemCount: displayedDat.length,
    });
    return bins;
  }, [binsCache, displayedDat]);
  const scrollbarReferenceMarkers = useMemo<ThreadReferenceMarker[]>(() => {
    const maximumIndex = Math.max(1, displayedDat.length - 1);
    const scrollbarHighlightLevels = getScrollbarResponseHighlightLevels(highlightLevels);
    const markers: ThreadReferenceMarker[] = [];
    for (let index = 0; index < displayedDat.length; index += 1) {
      const item = displayedDat[index];
      if (!item) continue;
      const referenceCount = responseReferenceCounts.get(item.index) ?? 0;
      const level = resolveResponseHighlightLevel(scrollbarHighlightLevels, referenceCount);
      if (!level) continue;
      markers.push({
        responseNumber: item.index,
        position: index / maximumIndex,
        referenceCount,
        color: level.color,
      });
    }
    return markers;
  }, [displayedDat, highlightLevels, responseReferenceCounts]);
  return (
    <ThreadActivityScrollbar
      {...props}
      activityBins={activityBins}
      referenceMarkers={scrollbarReferenceMarkers}
      linkMarkers={linkMarkers}
    />
  );
}
