/** 末尾追従・引き上げ更新・ジェスチャーのセッションを画面インスタンス内で所有する。 */

import { useRef, useState } from "react";
import type { ThreadVirtualizedListContentEndNavigationSnapshot } from "@/components/thread/ThreadVirtualizedList";
import type { EdgeNavigationGesturePhase } from "@/functions/thread/edgeNavigationGesture";
import {
  createPostedResponseEndSessionState,
  type PostedResponseEndSessionEffect,
  type PostedResponseEndSessionEvent,
  type PostedResponseEndSessionState,
} from "@/functions/thread/postedResponseEndSession";
import type { PullUpRefreshGesture } from "@/functions/thread/pullUpRefresh";
import type { ResponseEndNavigationOwner } from "@/functions/thread/responseEndNavigation";
import {
  createScrollGestureLifecycleState,
  type ScrollGestureFinishEffect,
  type ScrollGestureLifecycleEffect,
  type ScrollGestureLifecycleEvent,
  type ScrollGestureLifecycleState,
} from "@/functions/thread/scrollGestureLifecycle";
import { createPullUpFooterRecovery } from "./pullUpFooterRecovery";
import type { PostedResponseRefreshContext } from "./threadLoadTypes";
import type { GenericContentEndRuntime, InitialEndRestoreRuntime } from "./threadReadRestore";

/** 末尾追従・引き上げ更新・ジェスチャーのセッションを初期化し、再描画間で同じrefを保持する。 */
export function useThreadNavigationState() {
  const initialEndRestoreRuntimeRef = useRef<InitialEndRestoreRuntime | null>(null);
  const initialEndRestoreSequenceRef = useRef(0);
  const initialEndRestoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const edgeNavigationBlockedRef = useRef(false);
  const edgeNavigationGestureCapturedRef = useRef(false);
  const edgeNavigationGesturePhaseRef = useRef<EdgeNavigationGesturePhase>(null);
  const mediaEdgeNavigationTouchRef = useRef<{
    startX: number;
    startY: number;
    phase: EdgeNavigationGesturePhase;
    blocked: boolean;
    consumed: boolean;
  } | null>(null);
  const mediaGesturePressSuppressedUntilRef = useRef(0);
  const edgeNavigationJumpRef = useRef<Record<"up" | "down", () => void>>({ up: () => {}, down: () => {} });
  const pullUpGestureRef = useRef<PullUpRefreshGesture | null>(null);
  const pullUpRevealDistanceRef = useRef(0);
  const [pullUpFooterRecovery] = useState(createPullUpFooterRecovery);
  const scrollGestureReleaseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollGestureLifecycleRef = useRef<ScrollGestureLifecycleState>(createScrollGestureLifecycleState());
  const postRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshLayoutFrameRef = useRef<number | null>(null);
  const refreshGenerationRef = useRef(0);
  const postedResponseEndSessionRef = useRef<PostedResponseEndSessionState>(createPostedResponseEndSessionState());
  const postedResponseGestureSessionIdRef = useRef<number | null>(null);
  const postedResponseRefreshContextRef = useRef<PostedResponseRefreshContext | null>(null);
  const genericContentEndRuntimeRef = useRef<GenericContentEndRuntime | null>(null);
  const contentEndNavigationSnapshotRef = useRef<ThreadVirtualizedListContentEndNavigationSnapshot | null>(null);
  const postedResponseDispatchRef = useRef<(event: PostedResponseEndSessionEvent) => PostedResponseEndSessionState>(
    () => postedResponseEndSessionRef.current,
  );
  const postedResponseEffectRef = useRef<(effect: PostedResponseEndSessionEffect) => void>(() => undefined);
  const scrollGestureDispatchRef = useRef<(event: ScrollGestureLifecycleEvent) => ScrollGestureLifecycleState>(
    () => scrollGestureLifecycleRef.current,
  );
  const scrollGestureEffectRef = useRef<(effect: ScrollGestureLifecycleEffect) => void>(() => undefined);
  const releasePullUpDisplayRef = useRef<() => void>(() => undefined);
  const finishScrollGestureRef = useRef<(effect: ScrollGestureFinishEffect) => void>(() => undefined);
  const startPostedResponseRefreshRef = useRef<(sessionId: number, attempt?: number) => void>(() => undefined);
  const [postedResponseSessionRevision, setPostedResponseSessionRevision] = useState(0);
  const pendingLatestJumpRef = useRef(false);
  const pendingLatestJumpOwnerRef = useRef<ResponseEndNavigationOwner>("latest-jump");
  const pendingFirstJumpRef = useRef(false);
  const pendingResponseJumpRef = useRef<number | null>(null);
  return {
    initialEndRestoreRuntimeRef,
    initialEndRestoreSequenceRef,
    initialEndRestoreTimerRef,
    edgeNavigationBlockedRef,
    edgeNavigationGestureCapturedRef,
    edgeNavigationGesturePhaseRef,
    mediaEdgeNavigationTouchRef,
    mediaGesturePressSuppressedUntilRef,
    edgeNavigationJumpRef,
    pullUpGestureRef,
    pullUpRevealDistanceRef,
    pullUpFooterRecovery,
    scrollGestureReleaseTimerRef,
    scrollGestureLifecycleRef,
    postRefreshTimerRef,
    refreshLayoutFrameRef,
    refreshGenerationRef,
    postedResponseEndSessionRef,
    postedResponseGestureSessionIdRef,
    postedResponseRefreshContextRef,
    genericContentEndRuntimeRef,
    contentEndNavigationSnapshotRef,
    postedResponseDispatchRef,
    postedResponseEffectRef,
    scrollGestureDispatchRef,
    scrollGestureEffectRef,
    releasePullUpDisplayRef,
    finishScrollGestureRef,
    startPostedResponseRefreshRef,
    postedResponseSessionRevision,
    setPostedResponseSessionRevision,
    pendingLatestJumpRef,
    pendingLatestJumpOwnerRef,
    pendingFirstJumpRef,
    pendingResponseJumpRef,
  };
}
