import {
  RESPONSE_END_OFFSET_TOLERANCE,
  RESPONSE_END_PULL_UP_DISTANCE,
  type ResponseEndGeometryInput,
  resolveResponseEndGeometry,
} from "./responseEndNavigation.ts";

export const PULL_UP_REFRESH_DISTANCE = RESPONSE_END_PULL_UP_DISTANCE;
export const PULL_UP_FOOTER_EXTRA_HEIGHT = 24;
/** nativeのピクセル丸めを、到達可能性・通過・更新成立で共通に扱う許容値。 */
export const PULL_UP_RESPONSE_END_TOLERANCE = RESPONSE_END_OFFSET_TOLERANCE;

/**
 * レス一覧の末尾を引いて更新できる状態か判定する。
 * @param platform 現在のReact Nativeプラットフォーム。
 * @param offline オフラインDAT表示中か。
 * @returns ネイティブのレス一覧で更新可能ならtrue。
 */
export function shouldEnablePullUpRefresh(platform: string, offline: boolean) {
  return platform !== "web" && !offline;
}

type RefreshPosition = "stay" | "latest";

type PullUpScrollMetricsParams = {
  contentOffsetY: number;
  responseEndOffset: number;
};

/** 投稿後に取得・末尾追従しているレスの状態。 */
export type PostedResponseEndPhase = "boundary" | "following" | "observed" | "waiting";

type PostedResponsePullUpActionParams = {
  currentPhase: PostedResponseEndPhase | null;
  retryActive: boolean;
  startedWithIntent: boolean;
};

/** 投稿後の同一ドラッグを、通常更新・待機・末尾再追従のどれとして扱うか。 */
export type PostedResponsePullUpAction = "allow" | "resume-end" | "suppress";

/** 引っ張り開始時と終了時で共有する、レス本文末尾の一覧モデル世代付き境界。 */
export type PullUpResponseEndSnapshot = {
  offset: number;
  ready: boolean;
  /** レス追加・並べ替え・表示条件の変更で進む世代。単なる再レイアウトでは進めない。 */
  revision: number;
};

/** nativeが現在のレス末尾と更新領域へ到達できるか判定するための寸法。 */
export type PullUpResponseEndGeometryParams = Readonly<{
  correctionPending: boolean;
  footerHeight: number;
  logicalCorrection: number;
  nativeContentHeight: number;
  pullUpDistance?: number;
  responseContentHeight: number;
  tailLayoutReady: boolean;
  viewportHeight: number;
}>;

/** レス末尾と更新領域について、nativeで実際に到達できる範囲。 */
export type PullUpResponseEndGeometry = Readonly<{
  maximumOffset: number;
  offset: number;
  pullUpReady: boolean;
  responseEndReachable: boolean;
}>;

/** 実寸の末尾と一覧モデルを組にし、再レイアウト通知だけで引っ張り更新を取り消さない。 */
export function createPullUpResponseEndSnapshot({
  geometry,
  itemCount,
  modelRevision,
}: {
  geometry: PullUpResponseEndGeometry;
  itemCount: number;
  modelRevision: number;
}): PullUpResponseEndSnapshot {
  return {
    offset: geometry.offset,
    ready: itemCount > 0 && geometry.pullUpReady,
    revision: modelRevision,
  };
}

/** 1回のドラッグ中に、実測済みレス末尾を通過した世代を保持する。 */
export type PullUpRefreshGesture = Readonly<{
  pendingResponseEnd: PullUpResponseEndSnapshot | null;
  responseEnd: PullUpResponseEndSnapshot | null;
  /** 前回の引き残しを除く基準位置。同じドラッグ内の引き直しに合わせて更新する。 */
  startOffset?: number;
}>;

/** ドラッグ終了時に行う処理。 */
export type PullUpRefreshRelease = Readonly<{
  baselineOffset: number;
  outcome: "recover" | "refresh" | "settle";
  revealDistance: number;
}>;

/**
 * リストが確定したレス本文末尾から、更新領域を引き出した距離を計算する。
 * @param params 現在位置とレス本文末尾のスクロール位置。
 * @returns 通常末尾の位置と更新領域の表示距離。
 */
export function getPullUpScrollMetrics({ contentOffsetY, responseEndOffset }: PullUpScrollMetricsParams): {
  baselineOffset: number;
  revealDistance: number;
} {
  const baselineOffset = Math.max(0, responseEndOffset);
  return {
    baselineOffset,
    revealDistance: Math.max(0, contentOffsetY - baselineOffset),
  };
}

/**
 * JSの期待コンテンツ高との完全一致ではなく、nativeの実コンテンツ高から末尾への到達可能性を解決する。
 * フォントや境界線のピクセル丸めがあっても、必要なスクロール範囲が実在すれば操作を許可する。
 *
 * @param params レス本文、viewport、nativeコンテンツ、補正量の実測値。
 * @returns レス末尾offset、native最大offset、末尾到達可否、引っ張り更新可否。
 */
export function measureResponseEndGeometry({
  correctionPending,
  footerHeight,
  logicalCorrection,
  nativeContentHeight,
  pullUpDistance,
  responseContentHeight,
  tailLayoutReady,
  viewportHeight,
}: PullUpResponseEndGeometryParams): ResponseEndGeometryInput {
  const safeViewportHeight = Math.max(0, viewportHeight);
  const offset = Math.max(0, responseContentHeight - safeViewportHeight);
  const nativeViewportReady =
    safeViewportHeight > 0 && nativeContentHeight >= safeViewportHeight - PULL_UP_RESPONSE_END_TOLERANCE;
  const maximumOffset = nativeViewportReady
    ? Math.max(0, nativeContentHeight - safeViewportHeight + logicalCorrection)
    : 0;
  return {
    correctionPending,
    endOffset: offset,
    footerHeight: Math.max(0, footerHeight),
    layoutReady: nativeViewportReady && tailLayoutReady,
    maximumOffset,
    pullUpDistance,
  };
}

/** 末尾追従と同じ寸法に基づいて、引っ張り更新に必要な可動域を確認する。 */
export function resolvePullUpResponseEndGeometry(input: ResponseEndGeometryInput): PullUpResponseEndGeometry {
  const geometry = resolveResponseEndGeometry(input);
  return {
    maximumOffset: geometry.maximumOffset,
    offset: geometry.endOffset,
    pullUpReady: geometry.pullUpReady,
    responseEndReachable: geometry.endReachable,
  };
}

/**
 * 新しいドラッグ用の未到達状態を作る。
 * @param contentOffsetY 今回のドラッグ開始時にnativeが通知した位置。
 */
export function createPullUpRefreshGesture(contentOffsetY = 0): PullUpRefreshGesture {
  const startOffset = Number.isFinite(contentOffsetY) ? Math.max(0, contentOffsetY) : 0;
  return { pendingResponseEnd: null, responseEnd: null, startOffset };
}

/**
 * ドラッグ中に現在世代のレス末尾へ実際に到達した時点を記録する。
 * 引き直しでは、末尾が動いた場合は新旧両方の末尾を確認し、引き戻した位置からの距離を測る。
 *
 * @param gesture 現在のドラッグ状態。
 * @param snapshot 仮想リストが返した最新レス末尾。
 * @param contentOffsetY nativeが通知した現在位置。
 * @returns 末尾到達世代を反映したドラッグ状態。
 */
export function observePullUpRefreshGesture(
  gesture: PullUpRefreshGesture,
  snapshot: PullUpResponseEndSnapshot | null,
  contentOffsetY: number,
): PullUpRefreshGesture {
  if (snapshot === null) return gesture;
  const previousEnd = gesture.responseEnd ?? gesture.pendingResponseEnd;
  const sharedEndOffset = Math.min(previousEnd?.offset ?? snapshot.offset, snapshot.offset);
  const returnedToEnd = contentOffsetY <= sharedEndOffset + PULL_UP_RESPONSE_END_TOLERANCE;
  const startOffset = returnedToEnd ? sharedEndOffset : contentOffsetY;
  const beforeEnd = contentOffsetY + PULL_UP_RESPONSE_END_TOLERANCE < snapshot.offset;
  if (
    snapshot.ready &&
    startOffset < (gesture.startOffset ?? 0) &&
    (previousEnd === null || previousEnd.revision === snapshot.revision)
  ) {
    if (returnedToEnd) return { pendingResponseEnd: null, responseEnd: beforeEnd ? null : snapshot, startOffset };
    // 末尾が動いた間の座標差を、指で引き戻した距離に含めない。
    if (previousEnd?.offset === snapshot.offset) return { ...gesture, startOffset };
  }
  if (beforeEnd) {
    // 末尾から通常レス側へ離れた操作は、測定状態にかかわらず末尾回復の所有権を利用者へ返す。
    return gesture.pendingResponseEnd === null && gesture.responseEnd === null
      ? gesture
      : { ...gesture, pendingResponseEnd: null, responseEnd: null };
  }
  if (gesture.responseEnd !== null) return gesture;
  if (!snapshot.ready) return { ...gesture, pendingResponseEnd: snapshot };
  return { ...gesture, pendingResponseEnd: null, responseEnd: snapshot };
}

/** 収納の再確認に使う実測末尾の座標を比較し、既読線などの描画世代は照合しない。 */
export function isPullUpResponseEndGeometryUnchanged(
  start: PullUpResponseEndSnapshot | null,
  current: PullUpResponseEndSnapshot | null,
): boolean {
  return Boolean(start?.ready && current?.ready && Math.abs(start.offset - current.offset) < 0.5);
}

/** 一覧モデルの世代と実測末尾の座標が、ともに同じかを確認する。 */
export function isPullUpResponseEndUnchanged(
  start: PullUpResponseEndSnapshot | null,
  current: PullUpResponseEndSnapshot | null,
): boolean {
  return start?.revision === current?.revision && isPullUpResponseEndGeometryUnchanged(start, current);
}

/**
 * 同じレス一覧の実測末尾を基準に、再計測で生じた余白や前回の引き残しを今回の引き量から除く。
 *
 * @param gesture ドラッグ中に観測したレス末尾。
 * @param currentSnapshot ドラッグ終了時の最新レス末尾。
 * @param contentOffsetY ドラッグ終了時のnative位置。
 * @param pullUpDistance 更新を成立させる引き出し距離。
 * @returns 更新、最新末尾への回復、通常収納のいずれかと距離。
 */
export function resolvePullUpRefreshRelease(
  gesture: PullUpRefreshGesture,
  currentSnapshot: PullUpResponseEndSnapshot | null,
  contentOffsetY: number,
  pullUpDistance = PULL_UP_REFRESH_DISTANCE,
): PullUpRefreshRelease {
  const observedGesture = observePullUpRefreshGesture(gesture, currentSnapshot, contentOffsetY);
  const observedEnd = observedGesture.responseEnd;
  const responseEndOffset = currentSnapshot?.offset ?? observedEnd?.offset ?? Math.max(0, contentOffsetY);
  const metrics = getPullUpScrollMetrics({ contentOffsetY, responseEndOffset });
  if (observedEnd?.ready && currentSnapshot?.ready && observedEnd.revision === currentSnapshot.revision) {
    const requiredDistance = Math.max(PULL_UP_REFRESH_DISTANCE, pullUpDistance);
    const startReveal = Math.max(0, (observedGesture.startOffset ?? observedEnd.offset) - observedEnd.offset);
    const measuredEnd = Math.max(observedEnd.offset, metrics.baselineOffset);
    const currentGestureDistance = contentOffsetY - measuredEnd - startReveal;
    if (currentGestureDistance + PULL_UP_RESPONSE_END_TOLERANCE >= requiredDistance) {
      return { ...metrics, outcome: "refresh" };
    }
  }
  if (
    (observedEnd !== null && !isPullUpResponseEndUnchanged(observedEnd, currentSnapshot)) ||
    (observedEnd === null && observedGesture.pendingResponseEnd !== null)
  ) {
    return { ...metrics, outcome: "recover" };
  }
  return { ...metrics, outcome: "settle" };
}

/**
 * 投稿後の取得・末尾追従中に始まったドラッグを、通常の引っ張り更新へ誤って渡さない。
 * ドラッグ中に投稿レスが観測された場合も、開始時のintentを引き継いで末尾へ戻す。
 *
 * @param params ドラッグ開始時のintent有無と、現在の投稿追従状態。
 * @returns 通常更新を許可するか、待機するか、レス末尾を再適用するか。
 */
export function resolvePostedResponsePullUpAction({
  currentPhase,
  retryActive,
  startedWithIntent,
}: PostedResponsePullUpActionParams): PostedResponsePullUpAction {
  if (retryActive) return "suppress";
  if (!startedWithIntent) return "allow";
  if (currentPhase !== null && currentPhase !== "waiting") return "resume-end";
  return "allow";
}

/**
 * 更新後の移動方法とレス数から、「ここまで読んだ」の新しい境界を決める。
 *
 * @param position 更新後に現在位置を保つか、末尾へ移動するか。
 * @param responseCountBeforeRefresh 更新前のレス数。
 * @param responseCountAfterRefresh 更新後のレス数。
 * @param currentReadBoundary 更新開始時点で読んでいたレス番号。
 * @param pullUpReadBoundary 引っ張りが成立した時点の末尾レス番号。収納待ち中に増えた新着を含めない。
 * @returns 更新後の既読境界。レスがなければ0。
 */
export function resolveRefreshReadBoundary(
  position: RefreshPosition,
  responseCountBeforeRefresh: number,
  responseCountAfterRefresh: number,
  currentReadBoundary: number,
  pullUpReadBoundary?: number,
): number {
  const responseCount = Math.max(0, responseCountAfterRefresh);
  if (responseCount === 0) return 0;
  if (pullUpReadBoundary !== undefined) return Math.min(responseCount, Math.max(0, pullUpReadBoundary));
  if (position === "latest" || responseCount < responseCountBeforeRefresh) return responseCount;
  return Math.min(responseCount, Math.max(0, currentReadBoundary));
}

/**
 * 通常更新を開始した時点の可視位置から、即時に適用する既読境界を決める。
 *
 * @param responseCount 更新前に存在するレス数。
 * @param lastVisibleResponseNumber 更新開始時に見えている最後のレス番号。
 * @param fallbackReadBoundary 可視情報がまだない場合だけ利用する保存済み境界。
 * @returns 現在の可視位置を優先し、存在するレス範囲へ収めた既読境界。
 */
export function resolveCurrentRefreshReadBoundary(
  responseCount: number,
  lastVisibleResponseNumber: number,
  fallbackReadBoundary: number,
) {
  const candidate = lastVisibleResponseNumber > 0 ? lastVisibleResponseNumber : fallbackReadBoundary;
  return Math.min(Math.max(0, responseCount), Math.max(0, candidate));
}
