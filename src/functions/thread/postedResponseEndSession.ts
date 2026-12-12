/** 投稿完了後の取得・既読線の反映・末尾追従を管理する。 */
/** 投稿レス取得後に、現在モデルのレス末尾へ追従する段階。 */
export type PostedResponseEndPhase = "boundary" | "following" | "observed" | "waiting";

/** 1回以上の連続投稿を、取得から末尾到達まで追跡するセッション。 */
export type PostedResponseEndSession = Readonly<{
  /** 「ここまで読んだ」の更新が描画へ反映されたか。 */
  boundaryApplied: boolean;
  /** この投稿より前に存在するとみなすレス数。 */
  baselineResponseCount: number;
  /** 子リストが発行した末尾要求ID。発行待ちはnull。 */
  endRequestId: number | null;
  /** 古い非同期通知を除外する投稿世代ID。 */
  id: number;
  /** 投稿後DATの専用取得が実行中か。 */
  postRefreshActive: boolean;
  /** 通常更新との競合により、専用取得を再開待ちにしているか。 */
  postRefreshPaused: boolean;
  /** 現在の進行段階。 */
  phase: PostedResponseEndPhase;
  /** 投稿レスを初めて観測した時点以降の最新レス数。 */
  responseCount: number | null;
  /** 投稿先スレッドURL。 */
  url: string;
}>;

/** 投稿後末尾追従reducerが保持する全状態。 */
export type PostedResponseEndSessionState = Readonly<{
  /** 投稿待ち・追従中に開始した指操作が継続中か。 */
  gestureActive: boolean;
  /** 次に採番する投稿世代ID。 */
  nextSessionId: number;
  /** 通常更新中は末尾移動を保留する。 */
  refreshPaused: boolean;
  /** 検索表示・検索位置復元中は末尾移動を保留する。 */
  searchPaused: boolean;
  /** 現在処理中の投稿。終端後はnull。 */
  session: PostedResponseEndSession | null;
}>;

/** セッションの遷移に応じて、画面側が実行する副作用。 */
export type PostedResponseEndSessionEffect =
  | Readonly<{ sessionId: number; type: "interrupt-content-end"; requestId: number }>
  | Readonly<{ responseCount: number; sessionId: number; type: "prepare-content-end" }>
  | Readonly<{ sessionId: number; type: "request-content-end" }>
  | Readonly<{ responseCount: number; sessionId: number; type: "set-read-boundary" }>
  | Readonly<{
      outcome: "cancelled" | "completed" | "interrupted" | "stalled" | "superseded";
      sessionId: number;
      type: "session-ended";
    }>
  | Readonly<{ sessionId: number; type: "start-post-refresh"; url: string }>
  | Readonly<{ sessionId: number; type: "stop-post-refresh" }>;

/** 画面・取得処理・子リストからreducerへ渡す出来事。 */
export type PostedResponseEndSessionEvent =
  | Readonly<{ currentResponseCount: number; type: "post-accepted"; url: string }>
  | Readonly<{ responseCount: number; sessionId: number; type: "response-observed"; url: string }>
  | Readonly<{ requestId: number; sessionId: number; type: "end-request-started" }>
  | Readonly<{ sessionId: number; type: "end-request-unavailable" }>
  | Readonly<{ requestId: number; type: "child-settled"; readBoundaryResponseNumber: number | null }>
  | Readonly<{
      reason: "anchor-request" | "refresh" | "user-drag" | "other";
      requestId: number;
      type: "child-interrupted";
    }>
  | Readonly<{ requestId: number; type: "child-stalled" }>
  | Readonly<{ responseCount: number; sessionId: number; type: "read-boundary-applied" }>
  | Readonly<{ sessionId: number; type: "post-refresh-ended" }>
  | Readonly<{ type: "user-interrupted" }>
  | Readonly<{ type: "gesture-started" }>
  | Readonly<{ type: "gesture-released" }>
  | Readonly<{ paused: boolean; type: "search-pause-changed" }>
  | Readonly<{ paused: boolean; type: "refresh-pause-changed" }>
  | Readonly<{ type: "cancelled" }>;

/** reducer適用後の状態と、画面側で順番に実行する副作用。 */
export type PostedResponseEndSessionTransition = Readonly<{
  effects: readonly PostedResponseEndSessionEffect[];
  state: PostedResponseEndSessionState;
}>;

/** 投稿後末尾追従の初期状態を作る。 */
export function createPostedResponseEndSessionState(): PostedResponseEndSessionState {
  return {
    gestureActive: false,
    nextSessionId: 1,
    refreshPaused: false,
    searchPaused: false,
    session: null,
  };
}

/** 投稿後の末尾追従が、既読位置保存や通常の引っ張り更新を占有しているか返す。 */
export function isPostedResponseEndSessionLocked(state: PostedResponseEndSessionState): boolean {
  return state.gestureActive || (state.session !== null && state.session.phase !== "waiting");
}

function unchanged(state: PostedResponseEndSessionState): PostedResponseEndSessionTransition {
  return { effects: [], state };
}

function normalizeResponseCount(responseCount: number): number {
  return Number.isFinite(responseCount) ? Math.max(0, Math.trunc(responseCount)) : 0;
}

function isPaused(state: PostedResponseEndSessionState): boolean {
  return state.gestureActive || state.searchPaused || state.refreshPaused;
}

/** pauseがなければ、既存IDのfollowingまたは新しい末尾要求effectへ進める。 */
function requestFollowingIfPossible(
  state: PostedResponseEndSessionState,
  session: PostedResponseEndSession,
  effects: readonly PostedResponseEndSessionEffect[],
): PostedResponseEndSessionTransition {
  if (isPaused(state)) return { effects, state: { ...state, session } };
  if (session.endRequestId !== null) {
    // 子リストはsettled後も同じ要求を保持し、境界挿入によるモデル変更を同じIDで追い直す。
    return { effects, state: { ...state, session: { ...session, phase: "following" } } };
  }
  // 末尾へ到達してから線を付け替えると、再配置が別フレームになり線と周辺レスが揺れる。
  // pause解除後、既読線を含む最終モデルをDAT追加と同時に反映してから移動を開始する。
  const boundaryEffects: PostedResponseEndSessionEffect[] =
    !session.boundaryApplied && session.responseCount !== null
      ? [{ responseCount: session.responseCount, sessionId: session.id, type: "set-read-boundary" }]
      : [];
  return {
    effects: [...effects, ...boundaryEffects, { sessionId: session.id, type: "request-content-end" }],
    state: { ...state, session },
  };
}

/** 現在セッションを終端し、残っている専用取得・子要求の停止effectを組み立てる。 */
function endSession(
  state: PostedResponseEndSessionState,
  outcome: Extract<PostedResponseEndSessionEffect, { type: "session-ended" }>["outcome"],
  options: Readonly<{ interruptContentEnd?: boolean }> = {},
): PostedResponseEndSessionTransition {
  const session = state.session;
  if (!session) return unchanged(state);

  const effects: PostedResponseEndSessionEffect[] = [];
  if (session.postRefreshActive) effects.push({ sessionId: session.id, type: "stop-post-refresh" });
  if (options.interruptContentEnd && session.endRequestId !== null) {
    effects.push({ requestId: session.endRequestId, sessionId: session.id, type: "interrupt-content-end" });
  }
  effects.push({ outcome, sessionId: session.id, type: "session-ended" });
  return { effects, state: { ...state, gestureActive: false, session: null } };
}

/** 連続投稿を含むbaselineを確定し、新しい投稿世代へ置き換える。 */
function acceptPost(
  state: PostedResponseEndSessionState,
  event: Extract<PostedResponseEndSessionEvent, { type: "post-accepted" }>,
): PostedResponseEndSessionTransition {
  const previous = state.session;
  const currentResponseCount = normalizeResponseCount(event.currentResponseCount);
  const baselineResponseCount =
    previous?.url === event.url
      ? Math.max(currentResponseCount, previous.responseCount ?? 0, previous.baselineResponseCount + 1)
      : currentResponseCount;
  const sessionId = state.nextSessionId;
  const postRefreshPaused = state.refreshPaused;
  const session: PostedResponseEndSession = {
    boundaryApplied: false,
    baselineResponseCount,
    endRequestId: null,
    id: sessionId,
    phase: "waiting",
    postRefreshActive: !postRefreshPaused,
    postRefreshPaused,
    responseCount: null,
    url: event.url,
  };
  const effects: PostedResponseEndSessionEffect[] = [];
  if (previous?.postRefreshActive) effects.push({ sessionId: previous.id, type: "stop-post-refresh" });
  if (previous?.endRequestId !== null && previous?.endRequestId !== undefined) {
    effects.push({ requestId: previous.endRequestId, sessionId: previous.id, type: "interrupt-content-end" });
  }
  if (previous) effects.push({ outcome: "superseded", sessionId: previous.id, type: "session-ended" });
  if (!postRefreshPaused) effects.push({ sessionId, type: "start-post-refresh", url: event.url });
  return {
    effects,
    state: { ...state, gestureActive: false, nextSessionId: sessionId + 1, session },
  };
}

/** 投稿後レスの観測を反映し、同じ子要求で最新モデルを追う。 */
function observeResponse(
  state: PostedResponseEndSessionState,
  event: Extract<PostedResponseEndSessionEvent, { type: "response-observed" }>,
): PostedResponseEndSessionTransition {
  const session = state.session;
  const responseCount = normalizeResponseCount(event.responseCount);
  if (
    !session ||
    session.id !== event.sessionId ||
    session.url !== event.url ||
    responseCount <= session.baselineResponseCount
  ) {
    return unchanged(state);
  }
  const latestResponseCount = Math.max(session.responseCount ?? 0, responseCount);
  if (session.phase === "following") {
    if (latestResponseCount === session.responseCount) return unchanged(state);
    // 子リストが同じrequestIdのまま最新モデル末尾へ再ターゲットするため、要求を再発行しない。
    return {
      effects: [{ responseCount: latestResponseCount, sessionId: session.id, type: "set-read-boundary" }],
      state: { ...state, session: { ...session, responseCount: latestResponseCount } },
    };
  }
  if (session.phase === "boundary") {
    if (latestResponseCount === session.responseCount) return unchanged(state);
    const nextSession = { ...session, boundaryApplied: false, responseCount: latestResponseCount };
    return {
      effects: [{ responseCount: latestResponseCount, sessionId: session.id, type: "set-read-boundary" }],
      state: { ...state, session: nextSession },
    };
  }
  if (session.phase === "observed") {
    if (latestResponseCount === session.responseCount) return unchanged(state);
    return { effects: [], state: { ...state, session: { ...session, responseCount: latestResponseCount } } };
  }

  const effects: PostedResponseEndSessionEffect[] = [];
  if (session.postRefreshActive) effects.push({ sessionId: session.id, type: "stop-post-refresh" });
  effects.push({ responseCount: latestResponseCount, sessionId: session.id, type: "prepare-content-end" });
  const observedSession: PostedResponseEndSession = {
    ...session,
    phase: "observed",
    postRefreshActive: false,
    postRefreshPaused: false,
    responseCount: latestResponseCount,
  };
  return requestFollowingIfPossible(state, observedSession, effects);
}

/** 末尾要求effectに対する子リストのrequestIdを、対象投稿世代へ関連付ける。 */
function startEndRequest(
  state: PostedResponseEndSessionState,
  event: Extract<PostedResponseEndSessionEvent, { type: "end-request-started" }>,
): PostedResponseEndSessionTransition {
  const session = state.session;
  if (
    session?.id === event.sessionId &&
    session.endRequestId === null &&
    !isPaused(state) &&
    (session.phase === "observed" || (session.phase === "boundary" && session.boundaryApplied))
  ) {
    return {
      effects: [],
      state: { ...state, session: { ...session, endRequestId: event.requestId, phase: "following" } },
    };
  }
  // effect実行前に投稿世代やpauseが変わった場合は、追跡不能な子要求を残さない。
  return {
    effects: [{ requestId: event.requestId, sessionId: event.sessionId, type: "interrupt-content-end" }],
    state,
  };
}

/** 現在の末尾要求だけを確定し、既読境界の更新またはセッション完了へ進める。 */
function settleChild(
  state: PostedResponseEndSessionState,
  event: Extract<PostedResponseEndSessionEvent, { type: "child-settled" }>,
): PostedResponseEndSessionTransition {
  const session = state.session;
  if (session?.phase !== "following" || session.endRequestId !== event.requestId) return unchanged(state);
  if (session.responseCount === null) return endSession(state, "stalled", { interruptContentEnd: true });
  if (event.readBoundaryResponseNumber === session.responseCount) {
    // 投稿セッションの保存ロックだけを解放し、子の末尾要求は遅延メディアの高さ変化へ追従させる。
    return endSession(state, "completed");
  }

  return {
    effects: [{ responseCount: session.responseCount, sessionId: session.id, type: "set-read-boundary" }],
    state: {
      ...state,
      session: { ...session, boundaryApplied: false, phase: "boundary" },
    },
  };
}

/** 最新レス数と一致する既読境界の描画完了だけを受け付け、二度目の末尾追従へ進める。 */
function applyReadBoundary(
  state: PostedResponseEndSessionState,
  event: Extract<PostedResponseEndSessionEvent, { type: "read-boundary-applied" }>,
): PostedResponseEndSessionTransition {
  const session = state.session;
  const responseCount = normalizeResponseCount(event.responseCount);
  if (session?.phase !== "boundary" || session.id !== event.sessionId || session.responseCount !== responseCount) {
    return unchanged(state);
  }
  return requestFollowingIfPossible(state, { ...session, boundaryApplied: true }, []);
}

/** 検索・通常更新のpauseを独立管理し、両方が解除された時だけ追従を再開する。 */
function changePause(
  state: PostedResponseEndSessionState,
  pause: "refresh" | "search",
  paused: boolean,
): PostedResponseEndSessionTransition {
  const stateKey = pause === "refresh" ? "refreshPaused" : "searchPaused";
  if (state[stateKey] === paused) return unchanged(state);
  let nextState: PostedResponseEndSessionState = { ...state, [stateKey]: paused };
  let session = nextState.session;
  const effects: PostedResponseEndSessionEffect[] = [];

  if (pause === "refresh" && session?.phase === "waiting") {
    if (paused && session.postRefreshActive) {
      effects.push({ sessionId: session.id, type: "stop-post-refresh" });
      session = { ...session, postRefreshActive: false, postRefreshPaused: true };
    } else if (!paused && session.postRefreshPaused) {
      effects.push({ sessionId: session.id, type: "start-post-refresh", url: session.url });
      session = { ...session, postRefreshActive: true, postRefreshPaused: false };
    }
    nextState = { ...nextState, session };
  }

  if (paused && session !== null && session.endRequestId !== null) {
    if (session.endRequestId !== null) {
      effects.push({ requestId: session.endRequestId, sessionId: session.id, type: "interrupt-content-end" });
    }
    session = {
      ...session,
      endRequestId: null,
      phase: session.phase === "boundary" ? "boundary" : "observed",
    };
    return { effects, state: { ...nextState, session } };
  }
  if (paused || isPaused(nextState) || !session) return { effects, state: nextState };
  if (session.phase === "observed" || (session.phase === "boundary" && session.boundaryApplied)) {
    return requestFollowingIfPossible(nextState, session, effects);
  }
  return { effects, state: nextState };
}

/**
 * 投稿受付、DAT反映、子リスト終端、競合操作を1件適用する。
 * 入力状態は変更せず、古い投稿世代・古い子要求の通知は副作用なしで無視する。
 *
 * @param state 適用前の投稿後末尾追従状態。
 * @param event 適用する出来事。
 * @returns 次状態と、画面側が記載順に実行する副作用。
 */
export function reducePostedResponseEndSession(
  state: PostedResponseEndSessionState,
  event: PostedResponseEndSessionEvent,
): PostedResponseEndSessionTransition {
  switch (event.type) {
    case "post-accepted":
      return acceptPost(state, event);
    case "response-observed":
      return observeResponse(state, event);
    case "end-request-started":
      return startEndRequest(state, event);
    case "end-request-unavailable":
      return state.session?.id === event.sessionId &&
        state.session.endRequestId === null &&
        (state.session.phase === "observed" || (state.session.phase === "boundary" && state.session.boundaryApplied))
        ? endSession(state, "stalled")
        : unchanged(state);
    case "child-settled":
      return settleChild(state, event);
    case "child-interrupted":
      if (state.session?.endRequestId !== event.requestId) return unchanged(state);
      if (event.reason === "user-drag") {
        return {
          effects: [],
          state: {
            ...state,
            session: { ...state.session, endRequestId: null, phase: "observed" },
          },
        };
      }
      if (event.reason === "anchor-request" || event.reason === "refresh") {
        return {
          effects: [],
          state: {
            ...state,
            session: { ...state.session, endRequestId: null, phase: "observed" },
          },
        };
      }
      return endSession(state, "interrupted");
    case "child-stalled":
      return state.session?.endRequestId === event.requestId ? endSession(state, "stalled") : unchanged(state);
    case "read-boundary-applied":
      return applyReadBoundary(state, event);
    case "post-refresh-ended":
      return state.session?.id === event.sessionId && state.session.postRefreshActive
        ? {
            effects: [],
            state: { ...state, session: { ...state.session, postRefreshActive: false } },
          }
        : unchanged(state);
    case "user-interrupted":
      return state.session?.phase === "waiting"
        ? unchanged(state)
        : endSession(state, "interrupted", {
            interruptContentEnd: true,
          });
    case "gesture-started":
      if (!state.session) return unchanged(state);
      return {
        effects:
          state.session.endRequestId === null
            ? []
            : [
                {
                  requestId: state.session.endRequestId,
                  sessionId: state.session.id,
                  type: "interrupt-content-end",
                },
              ],
        state: {
          ...state,
          gestureActive: true,
          session: {
            ...state.session,
            endRequestId: null,
            phase: state.session.phase === "waiting" ? "waiting" : "observed",
          },
        },
      };
    case "gesture-released":
      if (!state.gestureActive) return unchanged(state);
      if (state.session?.phase === "observed" && state.session.endRequestId === null) {
        const releasedState = { ...state, gestureActive: false };
        return requestFollowingIfPossible(releasedState, state.session, []);
      }
      return { effects: [], state: { ...state, gestureActive: false } };
    case "search-pause-changed":
      return changePause(state, "search", event.paused);
    case "refresh-pause-changed":
      return changePause(state, "refresh", event.paused);
    case "cancelled":
      return endSession(state, "cancelled", { interruptContentEnd: true });
  }
}
