export const RESPONSE_END_PULL_UP_DISTANCE = 64;
export const RESPONSE_END_OFFSET_TOLERANCE = 1;

/** 末尾追従要求の発行元。 */
export type ResponseEndNavigationOwner =
  | "initial-restore"
  | "posted-response"
  | "latest-jump"
  | "scrollbar"
  | "pull-up-recovery"
  | "refresh-latest";

/** 進行中の末尾要求を終了する理由。 */
export type ResponseEndNavigationInterruptionReason =
  | "anchor-request"
  | "content-empty"
  | "navigation"
  | "owner-cancelled"
  | "refresh"
  | "scope-change"
  | "superseded"
  | "user-drag";

/** 末尾追従要求の状態。settledは後続世代を追従できる有効な要求を表す。 */
export type ResponseEndNavigationStatus = "idle" | "seeking" | "settled" | "interrupted" | "stalled";

/** レス末尾と引っ張り更新領域について、nativeで到達できる寸法。 */
export type ResponseEndGeometry = Readonly<{
  endOffset: number;
  endReachable: boolean;
  footerHeight: number;
  maximumOffset: number;
  pullUpReady: boolean;
}>;

/** レス末尾寸法の入力値。 */
export type ResponseEndGeometryInput = Readonly<{
  correctionPending: boolean;
  endOffset: number;
  footerHeight: number;
  layoutReady: boolean;
  maximumOffset: number;
  pullUpDistance?: number;
}>;

/** 末尾追従状態機械の調整値。 */
export type ResponseEndNavigationConfig = Readonly<{
  maximumScrollAttempts: number;
  maximumWatchdogs: number;
  offsetTolerance: number;
}>;

/** 末尾追従を一元管理する状態。 */
export type ResponseEndNavigationState = Readonly<{
  awaitingNativeScrollRevision: number | null;
  config: ResponseEndNavigationConfig;
  geometry: ResponseEndGeometry | null;
  modelRevision: number;
  nativeObservationFresh: boolean;
  nativeOffset: number;
  nativeScrollRevision: number;
  owner: ResponseEndNavigationOwner | null;
  requestId: number | null;
  scrollAttempts: number;
  status: ResponseEndNavigationStatus;
  targetRevision: number;
  watchdogs: number;
}>;

/** 末尾追従状態機械へ渡すイベント。 */
export type ResponseEndNavigationEvent =
  | Readonly<{
      geometry?: ResponseEndGeometryInput;
      modelRevision: number;
      nativeObservationFresh: boolean;
      nativeOffset: number;
      nativeScrollRevision: number;
      owner: ResponseEndNavigationOwner;
      requestId: number;
      type: "REQUEST";
    }>
  | Readonly<{ modelRevision: number; type: "MODEL_CHANGED" }>
  | Readonly<{ modelRevision: number; type: "LAYOUT_INVALIDATED" }>
  | Readonly<{
      geometry: ResponseEndGeometryInput;
      modelRevision: number;
      nativeObservationFresh: boolean;
      nativeOffset: number;
      nativeScrollRevision: number;
      type: "LAYOUT_CHANGED";
    }>
  | Readonly<{
      modelRevision: number;
      nativeOffset: number;
      nativeScrollRevision: number;
      type: "NATIVE_SCROLL";
    }>
  | Readonly<{
      reason: ResponseEndNavigationInterruptionReason;
      requestId: number;
      type: "USER_INTERRUPT";
    }>
  | Readonly<{ modelRevision: number; requestId: number; type: "WATCHDOG" }>;

/** 呼び出し側が実行する末尾追従の副作用。 */
export type ResponseEndNavigationEffect =
  | Readonly<{
      modelRevision: number;
      offset: number;
      owner: ResponseEndNavigationOwner;
      requestId: number;
      type: "SCROLL_TO_END";
    }>
  | Readonly<{
      modelRevision: number;
      outcome: "settled" | "interrupted" | "stalled";
      owner: ResponseEndNavigationOwner;
      reason?: ResponseEndNavigationInterruptionReason | "watchdog";
      requestId: number;
      type: "TERMINAL";
    }>;

/** 1イベント適用後の状態と副作用。 */
export type ResponseEndNavigationTransition = Readonly<{
  effects: readonly ResponseEndNavigationEffect[];
  state: ResponseEndNavigationState;
}>;

const DEFAULT_CONFIG: ResponseEndNavigationConfig = {
  maximumScrollAttempts: 4,
  maximumWatchdogs: 8,
  offsetTolerance: RESPONSE_END_OFFSET_TOLERANCE,
};

const sanitizeNonNegative = (value: number): number => (Number.isFinite(value) ? Math.max(0, value) : 0);

/**
 * nativeの実可動域から、レス末尾と64px更新領域の双方へ到達できるか解決する。
 * 端末のピクセル丸めは、末尾追従・引っ張り開始・更新成立で同じ1pxだけ許容する。
 *
 * @param input レイアウトとnative可動域の実測値。
 * @returns 正規化した末尾寸法。
 */
export function resolveResponseEndGeometry(input: ResponseEndGeometryInput): ResponseEndGeometry {
  const endOffset = sanitizeNonNegative(input.endOffset);
  const footerHeight = sanitizeNonNegative(input.footerHeight);
  const maximumOffset = sanitizeNonNegative(input.maximumOffset);
  const pullUpDistance = Math.max(
    RESPONSE_END_PULL_UP_DISTANCE,
    sanitizeNonNegative(input.pullUpDistance ?? RESPONSE_END_PULL_UP_DISTANCE),
  );
  const endReachable =
    input.layoutReady && !input.correctionPending && maximumOffset + RESPONSE_END_OFFSET_TOLERANCE >= endOffset;
  const pullUpReady =
    endReachable &&
    footerHeight + RESPONSE_END_OFFSET_TOLERANCE >= pullUpDistance &&
    maximumOffset + RESPONSE_END_OFFSET_TOLERANCE >= endOffset + pullUpDistance;
  return { endOffset, endReachable, footerHeight, maximumOffset, pullUpReady };
}

/**
 * 新しい末尾追従状態機械を作る。
 *
 * @param config watchdog回数、再送回数、到達許容値の上書き。
 * @returns 要求を持たない初期状態。
 */
export function createResponseEndNavigationState(
  config: Partial<ResponseEndNavigationConfig> = {},
): ResponseEndNavigationState {
  return {
    awaitingNativeScrollRevision: null,
    config: {
      maximumScrollAttempts: Math.max(
        1,
        Math.floor(config.maximumScrollAttempts ?? DEFAULT_CONFIG.maximumScrollAttempts),
      ),
      maximumWatchdogs: Math.max(1, Math.floor(config.maximumWatchdogs ?? DEFAULT_CONFIG.maximumWatchdogs)),
      offsetTolerance: sanitizeNonNegative(config.offsetTolerance ?? DEFAULT_CONFIG.offsetTolerance),
    },
    geometry: null,
    modelRevision: 0,
    nativeObservationFresh: true,
    nativeOffset: 0,
    nativeScrollRevision: 0,
    owner: null,
    requestId: null,
    scrollAttempts: 0,
    status: "idle",
    targetRevision: 0,
    watchdogs: 0,
  };
}

const hasActiveRequest = (state: ResponseEndNavigationState): boolean =>
  state.owner !== null && state.requestId !== null && (state.status === "seeking" || state.status === "settled");

const terminalEffect = (
  state: ResponseEndNavigationState,
  outcome: "settled" | "interrupted" | "stalled",
  reason?: ResponseEndNavigationInterruptionReason | "watchdog",
): ResponseEndNavigationEffect | null => {
  if (state.owner === null || state.requestId === null) return null;
  return {
    modelRevision: state.modelRevision,
    outcome,
    owner: state.owner,
    ...(reason ? { reason } : {}),
    requestId: state.requestId,
    type: "TERMINAL",
  };
};

const finish = (
  state: ResponseEndNavigationState,
  outcome: "settled" | "interrupted" | "stalled",
  reason?: ResponseEndNavigationInterruptionReason | "watchdog",
): ResponseEndNavigationTransition => {
  const effect = terminalEffect(state, outcome, reason);
  return {
    effects: effect ? [effect] : [],
    state: {
      ...state,
      status: outcome,
    },
  };
};

const issueScrollToEnd = (state: ResponseEndNavigationState): ResponseEndNavigationTransition => {
  if (!state.geometry?.endReachable || state.owner === null || state.requestId === null) return { effects: [], state };
  if (state.scrollAttempts >= state.config.maximumScrollAttempts) return { effects: [], state };
  return {
    effects: [
      {
        modelRevision: state.modelRevision,
        offset: state.geometry.endOffset,
        owner: state.owner,
        requestId: state.requestId,
        type: "SCROLL_TO_END",
      },
    ],
    state: {
      ...state,
      awaitingNativeScrollRevision: state.awaitingNativeScrollRevision ?? state.nativeScrollRevision + 1,
      nativeObservationFresh: false,
      scrollAttempts: state.scrollAttempts + 1,
    },
  };
};

const driveSeeking = (state: ResponseEndNavigationState): ResponseEndNavigationTransition => {
  if (!hasActiveRequest(state) || state.status !== "seeking" || !state.geometry?.endReachable) {
    return { effects: [], state };
  }
  const matches = Math.abs(state.nativeOffset - state.geometry.endOffset) <= state.config.offsetTolerance;
  if (matches && state.nativeObservationFresh && state.awaitingNativeScrollRevision === null) {
    return finish(state, "settled");
  }
  if (state.awaitingNativeScrollRevision !== null) return { effects: [], state };
  return issueScrollToEnd(state);
};

const request = (
  state: ResponseEndNavigationState,
  event: Extract<ResponseEndNavigationEvent, { type: "REQUEST" }>,
): ResponseEndNavigationTransition => {
  if (state.requestId === event.requestId && state.owner === event.owner && hasActiveRequest(state)) {
    return { effects: [], state };
  }
  const interrupted = hasActiveRequest(state) ? terminalEffect(state, "interrupted", "superseded") : null;
  const requested: ResponseEndNavigationState = {
    ...state,
    awaitingNativeScrollRevision: null,
    geometry: event.geometry ? resolveResponseEndGeometry(event.geometry) : null,
    modelRevision: Math.max(0, Math.floor(event.modelRevision)),
    nativeObservationFresh: event.nativeObservationFresh,
    nativeOffset: sanitizeNonNegative(event.nativeOffset),
    nativeScrollRevision: Math.max(state.nativeScrollRevision, event.nativeScrollRevision),
    owner: event.owner,
    requestId: event.requestId,
    scrollAttempts: 0,
    status: "seeking",
    targetRevision: state.targetRevision + 1,
    watchdogs: 0,
  };
  const driven = driveSeeking(requested);
  return { effects: interrupted ? [interrupted, ...driven.effects] : driven.effects, state: driven.state };
};

const modelChanged = (
  state: ResponseEndNavigationState,
  event: Extract<ResponseEndNavigationEvent, { type: "MODEL_CHANGED" }>,
): ResponseEndNavigationTransition => {
  if (event.modelRevision <= state.modelRevision) return { effects: [], state };
  const next: ResponseEndNavigationState = {
    ...state,
    awaitingNativeScrollRevision: null,
    geometry: null,
    modelRevision: event.modelRevision,
    nativeObservationFresh: false,
    scrollAttempts: 0,
    status: hasActiveRequest(state) ? "seeking" : state.status,
    targetRevision: hasActiveRequest(state) ? state.targetRevision + 1 : state.targetRevision,
    watchdogs: 0,
  };
  return { effects: [], state: next };
};

const layoutChanged = (
  state: ResponseEndNavigationState,
  event: Extract<ResponseEndNavigationEvent, { type: "LAYOUT_CHANGED" }>,
): ResponseEndNavigationTransition => {
  if (event.modelRevision !== state.modelRevision) return { effects: [], state };
  const geometry = resolveResponseEndGeometry(event.geometry);
  if (!hasActiveRequest(state)) return { effects: [], state: { ...state, geometry } };
  const targetChanged =
    state.geometry !== null &&
    (state.geometry.endOffset !== geometry.endOffset || state.geometry.endReachable !== geometry.endReachable);
  const needsVerification = targetChanged || (state.nativeObservationFresh && !event.nativeObservationFresh);
  const next: ResponseEndNavigationState = {
    ...state,
    awaitingNativeScrollRevision: needsVerification ? null : state.awaitingNativeScrollRevision,
    geometry,
    nativeObservationFresh: event.nativeObservationFresh,
    nativeOffset: sanitizeNonNegative(event.nativeOffset),
    nativeScrollRevision: Math.max(state.nativeScrollRevision, event.nativeScrollRevision),
    scrollAttempts: needsVerification ? 0 : state.scrollAttempts,
    status: needsVerification ? "seeking" : state.status,
    targetRevision: needsVerification ? state.targetRevision + 1 : state.targetRevision,
    watchdogs: needsVerification ? 0 : state.watchdogs,
  };
  return driveSeeking(next);
};

const layoutInvalidated = (
  state: ResponseEndNavigationState,
  event: Extract<ResponseEndNavigationEvent, { type: "LAYOUT_INVALIDATED" }>,
): ResponseEndNavigationTransition => {
  if (event.modelRevision !== state.modelRevision || !hasActiveRequest(state)) return { effects: [], state };
  if (state.status === "seeking" && state.geometry === null) return { effects: [], state };
  return {
    effects: [],
    state: {
      ...state,
      awaitingNativeScrollRevision: null,
      geometry: null,
      scrollAttempts: 0,
      status: "seeking",
      targetRevision: state.targetRevision + 1,
      watchdogs: 0,
    },
  };
};

const nativeScroll = (
  state: ResponseEndNavigationState,
  event: Extract<ResponseEndNavigationEvent, { type: "NATIVE_SCROLL" }>,
): ResponseEndNavigationTransition => {
  if (event.modelRevision !== state.modelRevision || event.nativeScrollRevision <= state.nativeScrollRevision) {
    return { effects: [], state };
  }
  const acknowledged =
    state.awaitingNativeScrollRevision === null || event.nativeScrollRevision >= state.awaitingNativeScrollRevision;
  const previousDistance = state.geometry
    ? Math.abs(state.nativeOffset - state.geometry.endOffset)
    : Number.POSITIVE_INFINITY;
  const nextNativeOffset = sanitizeNonNegative(event.nativeOffset);
  const nextDistance = state.geometry
    ? Math.abs(nextNativeOffset - state.geometry.endOffset)
    : Number.POSITIVE_INFINITY;
  const next: ResponseEndNavigationState = {
    ...state,
    awaitingNativeScrollRevision: acknowledged ? null : state.awaitingNativeScrollRevision,
    nativeOffset: nextNativeOffset,
    nativeObservationFresh: true,
    nativeScrollRevision: event.nativeScrollRevision,
    watchdogs: nextDistance + state.config.offsetTolerance < previousDistance ? 0 : state.watchdogs,
  };
  return state.status === "seeking" ? driveSeeking(next) : { effects: [], state: next };
};

const watchdog = (
  state: ResponseEndNavigationState,
  event: Extract<ResponseEndNavigationEvent, { type: "WATCHDOG" }>,
): ResponseEndNavigationTransition => {
  if (
    state.status !== "seeking" ||
    state.requestId !== event.requestId ||
    state.modelRevision !== event.modelRevision
  ) {
    return { effects: [], state };
  }
  const watchdogs = state.watchdogs + 1;
  const commandReachedConfirmedOffset =
    state.awaitingNativeScrollRevision !== null &&
    state.scrollAttempts > 0 &&
    state.geometry?.endReachable === true &&
    Math.abs(state.nativeOffset - state.geometry.endOffset) <= state.config.offsetTolerance;
  if (commandReachedConfirmedOffset) {
    // React Nativeは同じ座標へのscrollToでonScrollを通知しない場合がある。
    // 旧命令より後に最新命令をnativeキューへ積んだwatchdog境界では、既知の実座標と同じ移動先を確定できる。
    return driveSeeking({
      ...state,
      awaitingNativeScrollRevision: null,
      nativeObservationFresh: true,
      watchdogs,
    });
  }
  if (watchdogs >= state.config.maximumWatchdogs) return finish({ ...state, watchdogs }, "stalled", "watchdog");
  const retryable: ResponseEndNavigationState = {
    ...state,
    watchdogs,
  };
  return retryable.awaitingNativeScrollRevision === null ? driveSeeking(retryable) : issueScrollToEnd(retryable);
};

/**
 * 末尾移動、投稿追従、末尾更新回復を同じ要求ライフサイクルで進める純粋reducer。
 * settledは要求を保持し、後続MODEL_CHANGEDで同じowner/requestIdのまま再追従する。
 * USER_INTERRUPTまたは有限WATCHDOG超過では必ず終端通知を返す。
 *
 * @param state 現在の末尾追従状態。
 * @param event モデル、レイアウト、native観測、利用者操作のイベント。
 * @returns 次状態と呼び出し側が実行する副作用。
 */
export function reduceResponseEndNavigation(
  state: ResponseEndNavigationState,
  event: ResponseEndNavigationEvent,
): ResponseEndNavigationTransition {
  switch (event.type) {
    case "REQUEST":
      return request(state, event);
    case "MODEL_CHANGED":
      return modelChanged(state, event);
    case "LAYOUT_INVALIDATED":
      return layoutInvalidated(state, event);
    case "LAYOUT_CHANGED":
      return layoutChanged(state, event);
    case "NATIVE_SCROLL":
      return nativeScroll(state, event);
    case "USER_INTERRUPT":
      return hasActiveRequest(state) && state.requestId === event.requestId
        ? finish(state, "interrupted", event.reason)
        : { effects: [], state };
    case "WATCHDOG":
      return watchdog(state, event);
  }
}
