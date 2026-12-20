import {
  appendThreadResponseHashText,
  createThreadResponseHashState,
  finishThreadResponseHash,
  type ThreadResponseHashState,
} from "../common/getThreadResponseHash.ts";

const THREAD_LAYOUT_ESTIMATE_SNAPSHOT_MEMORY_LIMIT = 4;
/** 永続化と復元に共通の初期行高の件数上限。 */
export const THREAD_LAYOUT_ESTIMATE_SNAPSHOT_MAX_ITEMS = 12_000;
const MARKER_BEFORE_SUFFIX = ":marker-before";
const MARKER_AFTER_SUFFIX = ":marker-after";
const NORMAL_MARKER_SUFFIX = ":normal";

export type ThreadLayoutEstimateSnapshot = Readonly<{
  heights: readonly number[];
  identity: string;
}>;

const snapshotByThreadUrl = new Map<string, ThreadLayoutEstimateSnapshot>();
const identitySequenceByThreadUrl = new Map<
  string,
  Readonly<{
    cacheKeys: readonly string[];
    identity: string;
    state: Readonly<{ first: number; second: number }>;
  }>
>();

/** 未走査のキー列から互換状態を返す処理。未対応時はnullでJavaScriptへ戻す。 */
export type ThreadLayoutKeyHashAppender = (
  cacheKeys: readonly string[],
  startingIndex: number,
  state: Readonly<ThreadResponseHashState>,
) => ThreadResponseHashState | null;

/** 既読線だけを通常表示へ揃えた厳密比較用キーを返す。 */
function normalizeLayoutCacheKeyMarker(cacheKey: string) {
  const markerSuffix = cacheKey.endsWith(MARKER_BEFORE_SUFFIX)
    ? MARKER_BEFORE_SUFFIX
    : cacheKey.endsWith(MARKER_AFTER_SUFFIX)
      ? MARKER_AFTER_SUFFIX
      : null;
  return markerSuffix ? `${cacheKey.slice(0, -markerSuffix.length)}${NORMAL_MARKER_SUFFIX}` : cacheKey;
}

/**
 * 全レスの厳密なレイアウトキーから、保存スナップショットの照合IDを生成する。
 * @param cacheKeys 表示条件とレス固有状態を含むレイアウトキー列。
 * @param threadUrl 同一スレッドの末尾追加を増分計算するためのURL。
 * @param appendKeysHash 大量キーの追加走査を置換する処理。省略・未対応時はJavaScriptで計算する。
 * @returns 既読線の移動だけを除外した、順序依存の照合ID。
 */
export function createThreadLayoutEstimateSnapshotIdentity(
  cacheKeys: readonly string[],
  threadUrl?: string,
  appendKeysHash?: ThreadLayoutKeyHashAppender,
) {
  const cachedSequence = threadUrl ? identitySequenceByThreadUrl.get(threadUrl) : undefined;
  let reusablePrefixLength = 0;
  if (cachedSequence && cachedSequence.cacheKeys.length <= cacheKeys.length) {
    while (reusablePrefixLength < cachedSequence.cacheKeys.length) {
      const previousKey = cachedSequence.cacheKeys[reusablePrefixLength] ?? "";
      const currentKey = cacheKeys[reusablePrefixLength] ?? "";
      if (
        previousKey !== currentKey &&
        normalizeLayoutCacheKeyMarker(previousKey) !== normalizeLayoutCacheKeyMarker(currentKey)
      ) {
        break;
      }
      reusablePrefixLength += 1;
    }
    if (reusablePrefixLength === cacheKeys.length) return cachedSequence.identity;
  }

  const canAppend = cachedSequence && reusablePrefixLength === cachedSequence.cacheKeys.length;
  const state = canAppend ? { ...cachedSequence.state } : createThreadResponseHashState();
  const startIndex = canAppend ? reusablePrefixLength : 0;
  if (startIndex > 0) appendThreadResponseHashText(state, "\n");
  let appendedState: ThreadResponseHashState | null = null;
  try {
    appendedState = appendKeysHash?.(cacheKeys, startIndex, { ...state }) ?? null;
  } catch {
    // 追加処理が利用できなくても、保存済みIDと互換の走査を続ける。
  }
  if (appendedState) {
    state.first = appendedState.first;
    state.second = appendedState.second;
  }
  for (let index = appendedState ? cacheKeys.length : startIndex; index < cacheKeys.length; index += 1) {
    const cacheKey = cacheKeys[index] ?? "";
    const markerSuffix = cacheKey.endsWith(MARKER_BEFORE_SUFFIX)
      ? MARKER_BEFORE_SUFFIX
      : cacheKey.endsWith(MARKER_AFTER_SUFFIX)
        ? MARKER_AFTER_SUFFIX
        : null;
    appendThreadResponseHashText(state, cacheKey, markerSuffix ? cacheKey.length - markerSuffix.length : undefined);
    if (markerSuffix) appendThreadResponseHashText(state, NORMAL_MARKER_SUFFIX);
    if (index + 1 < cacheKeys.length) appendThreadResponseHashText(state, "\n");
  }
  const identity = finishThreadResponseHash(state);
  if (threadUrl) {
    identitySequenceByThreadUrl.delete(threadUrl);
    identitySequenceByThreadUrl.set(threadUrl, { cacheKeys, identity, state: { ...state } });
    while (identitySequenceByThreadUrl.size > THREAD_LAYOUT_ESTIMATE_SNAPSHOT_MEMORY_LIMIT) {
      const oldestUrl = identitySequenceByThreadUrl.keys().next().value;
      if (oldestUrl === undefined) break;
      identitySequenceByThreadUrl.delete(oldestUrl);
    }
  }
  return identity;
}

/** JSONから復元した値を検証し、安全な高さスナップショットだけを返す。 */
export function normalizeStoredThreadLayoutEstimateSnapshot(value: unknown): ThreadLayoutEstimateSnapshot | null {
  if (!value || typeof value !== "object") return null;
  const snapshot = value as { formatVersion?: unknown; heights?: unknown; identity?: unknown };
  if (snapshot.formatVersion !== 1 || typeof snapshot.identity !== "string" || !Array.isArray(snapshot.heights)) {
    return null;
  }
  if (
    snapshot.heights.length === 0 ||
    snapshot.heights.length > THREAD_LAYOUT_ESTIMATE_SNAPSHOT_MAX_ITEMS ||
    !snapshot.heights.every((height) => typeof height === "number" && Number.isFinite(height) && height >= 1)
  ) {
    return null;
  }
  return { heights: snapshot.heights, identity: snapshot.identity };
}

/** 遅れて届いた永続データを復元する前に、LRU順を変えずメモリ上の候補を確認する。 */
export function hasThreadLayoutEstimateSnapshot(threadUrl: string): boolean {
  return snapshotByThreadUrl.has(threadUrl);
}

/** 指定スレッドの最新スナップショットをプロセスメモリへ保持する。 */
export function rememberThreadLayoutEstimateSnapshot(threadUrl: string, snapshot: ThreadLayoutEstimateSnapshot) {
  snapshotByThreadUrl.delete(threadUrl);
  snapshotByThreadUrl.set(threadUrl, snapshot);
  while (snapshotByThreadUrl.size > THREAD_LAYOUT_ESTIMATE_SNAPSHOT_MEMORY_LIMIT) {
    const oldestUrl = snapshotByThreadUrl.keys().next().value;
    if (oldestUrl === undefined) break;
    snapshotByThreadUrl.delete(oldestUrl);
  }
}

/**
 * URL・照合ID・件数が一致する場合だけ、初期高さを再利用する。
 * @param identity 照合ID、または同じURL・件数の保存候補がある場合だけIDを計算する関数。
 */
export function getThreadLayoutEstimateSnapshot(
  threadUrl: string,
  identity: string | (() => string),
  itemCount: number,
): ThreadLayoutEstimateSnapshot | null {
  const snapshot = snapshotByThreadUrl.get(threadUrl);
  if (!snapshot || snapshot.heights.length !== itemCount) return null;
  if (snapshot.identity !== (typeof identity === "function" ? identity() : identity)) return null;
  rememberThreadLayoutEstimateSnapshot(threadUrl, snapshot);
  return snapshot;
}

/** 指定スレッドの高さスナップショットをプロセスメモリから破棄する。 */
export function forgetThreadLayoutEstimateSnapshot(threadUrl: string) {
  snapshotByThreadUrl.delete(threadUrl);
  identitySequenceByThreadUrl.delete(threadUrl);
}

/** すべての高さスナップショットをプロセスメモリから破棄する。 */
export function clearThreadLayoutEstimateSnapshots() {
  snapshotByThreadUrl.clear();
  identitySequenceByThreadUrl.clear();
}
