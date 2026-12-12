/** 既読位置の永続化と、表示条件に合わせた復帰位置の決定を行う。 */
import AsyncStorage from "@react-native-async-storage/async-storage";

import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { findResponseRestoreIndex } from "./responsePosition.ts";

const STORAGE_KEY_PREFIX = "thread-read-position-v2:";
const VIEWPORT_WIDTH_TOLERANCE = 1;
const READ_POSITION_MEMORY_CACHE_LIMIT = 32;
type CachedReadPosition = { position: ThreadReadPosition | null };
const readPositionMemoryCache = new Map<string, CachedReadPosition>();
const readPositionLoadRequests = new Map<string, Promise<ThreadReadPosition | null>>();
const enqueueReadPositionMutation = createSerialTaskQueue();

/** スレッドのレスを並べる表示方式。 */
export type ThreadViewMode = "normal" | "tree";

/** スレッドごとに永続化する最終閲覧位置。 */
export type ThreadReadPosition = {
  responseNumber: number;
  firstVisibleResponseNumber: number | null;
  offsetWithinResponse: number | null;
  offsetIsResponseRelative: true;
  readBoundaryViewportOffset: number | null;
  scrollOffset: number | null;
  viewportWidth: number | null;
  viewMode: ThreadViewMode;
  atEnd: boolean;
  responseCount: number;
};

/** スレッド再表示時に適用するレス内位置と、既読境界を基準にした補助アンカー。 */
export type ThreadReadRestoreTarget = {
  offsetWithinResponse: number;
  readBoundaryResponseNumber: number | null;
  readBoundaryViewportOffset: number | null;
  responseNumber: number;
  viewPosition: 0 | 1;
};

/** 直近の閲覧位置をLRU順で保持し、再表示時のネイティブストレージ待ちを避ける。 */
function rememberThreadReadPosition(threadUrl: string, entry: CachedReadPosition) {
  readPositionMemoryCache.delete(threadUrl);
  readPositionMemoryCache.set(threadUrl, entry);
  while (readPositionMemoryCache.size > READ_POSITION_MEMORY_CACHE_LIMIT) {
    const oldestUrl = readPositionMemoryCache.keys().next().value;
    if (oldestUrl === undefined) break;
    readPositionMemoryCache.delete(oldestUrl);
  }
  return entry.position;
}

/**
 * 保存完了を待つ間も直近の位置を返し、失敗時はその操作のキャッシュだけを破棄する。
 * 次の読込は端末値を確認する。後続の保存や削除が先に作った位置は維持する。
 */
async function persistThreadReadPositions(
  threadUrls: readonly string[],
  position: ThreadReadPosition | null,
  write: () => Promise<void>,
) {
  const entry = { position };
  for (const url of threadUrls) {
    readPositionLoadRequests.delete(url);
    rememberThreadReadPosition(url, entry);
  }
  await enqueueReadPositionMutation(async () => {
    try {
      await write();
    } catch (reason) {
      for (const url of threadUrls) {
        if (readPositionMemoryCache.get(url) === entry) readPositionMemoryCache.delete(url);
      }
      throw reason;
    }
  });
}

/**
 * 現在の表示順から、保存レス番号に対応する復帰先インデックスを求める。
 *
 * @remarks ツリーの並びが変わっても、保存した配列インデックスではなくレス番号の完全一致を優先する。
 * @param items 現在の表示順に並んだレス。
 * @param responseNumber 保存した復帰対象レス番号。
 * @param viewPosition 末尾復帰なら1、それ以外は0。
 * @returns 復帰先の配列インデックス。一覧が空なら-1。
 */
export function resolveThreadReadRestoreIndex(
  items: readonly { index: number }[],
  responseNumber: number,
  viewPosition: 0 | 1,
) {
  if (items.length === 0) return -1;
  if (viewPosition === 1) return items.length - 1;
  return findResponseRestoreIndex(items, responseNumber);
}

/**
 * 項目内位置から、先頭に付く既読境界を除いたレス本文基準の位置を求める。
 *
 * @param offsetWithinItem 仮想リスト項目の先頭からの位置。
 * @param responseNumber 位置を保存するレス番号。
 * @param markerResponseNumber 既読境界が付いているレス番号。
 * @param markerHeight 実測した既読境界の高さ。
 * @returns レス本文先頭からの位置。境界高を実測できない場合はnull。
 */
export function resolveResponseRelativeReadOffset(
  offsetWithinItem: number | null,
  responseNumber: number | null,
  markerResponseNumber: number | null,
  markerHeight: number | null,
) {
  if (offsetWithinItem === null || !Number.isFinite(offsetWithinItem)) return null;
  const normalizedOffset = Math.max(0, offsetWithinItem);
  if (responseNumber === null || responseNumber !== markerResponseNumber) return normalizedOffset;
  if (markerHeight === null || !Number.isFinite(markerHeight) || markerHeight < 0) return null;
  return Math.max(0, normalizedOffset - markerHeight);
}

/**
 * 保存した閲覧位置を、現在のレス数と表示幅に適した復元先へ変換する。
 *
 * @param position 端末に保存した閲覧位置。
 * @param responseCount 現在取得できているレス数。
 * @param viewportWidth 現在のレス一覧幅。
 * @returns 復元対象レス、レス内位置、既読境界アンカー、および画面内での配置方法。
 */
export function resolveThreadReadRestoreTarget(
  position: ThreadReadPosition,
  responseCount: number,
  viewportWidth: number,
): ThreadReadRestoreTarget {
  const normalizedResponseCount = Math.max(0, Math.floor(responseCount));
  if (normalizedResponseCount === 0) {
    return {
      offsetWithinResponse: 0,
      readBoundaryResponseNumber: null,
      readBoundaryViewportOffset: null,
      responseNumber: 0,
      viewPosition: 0,
    };
  }

  const savedAtCurrentEnd = position.atEnd && position.responseCount >= normalizedResponseCount;
  const responseNumber = Math.min(
    savedAtCurrentEnd ? position.responseNumber : (position.firstVisibleResponseNumber ?? position.responseNumber),
    normalizedResponseCount,
  );
  const sameViewportWidth =
    position.viewportWidth !== null &&
    viewportWidth > 0 &&
    Math.abs(position.viewportWidth - viewportWidth) <= VIEWPORT_WIDTH_TOLERANCE;
  const readBoundaryViewportOffset =
    !savedAtCurrentEnd &&
    sameViewportWidth &&
    position.responseNumber < normalizedResponseCount &&
    position.readBoundaryViewportOffset !== null &&
    Number.isFinite(position.readBoundaryViewportOffset)
      ? position.readBoundaryViewportOffset
      : null;
  return {
    offsetWithinResponse: !savedAtCurrentEnd && sameViewportWidth ? Math.max(0, position.offsetWithinResponse ?? 0) : 0,
    readBoundaryResponseNumber:
      readBoundaryViewportOffset === null ? null : Math.min(position.responseNumber + 1, normalizedResponseCount),
    readBoundaryViewportOffset,
    responseNumber,
    viewPosition: savedAtCurrentEnd ? 1 : 0,
  };
}

/**
 * 保存レス内位置と「ここまで読んだ」の画面内相対位置から、待機なしの初期論理offsetを求める。
 *
 * @param targetItemOffset 保存した先頭レスの現在モデル上の先頭座標。
 * @param offsetWithinResponse 保存したレス内位置。
 * @param readBoundaryItemOffset 現在モデル上の「ここまで読んだ」先頭座標。
 * @param readBoundaryViewportOffset 保存時の画面上端から「ここまで読んだ」までの距離。
 * @param pixelAlignment Androidの画素密度と保存時の絶対offset。絶対座標の丸め位相が変わっても画面内位置を保つ。
 * @returns 初回描画へ直接適用できる論理スクロール座標。
 */
export function resolveInitialReadLogicalOffset(
  targetItemOffset: number,
  offsetWithinResponse: number,
  readBoundaryItemOffset: number | null,
  readBoundaryViewportOffset: number | null,
  pixelAlignment?: { pixelRatio: number; savedScrollOffset: number | null },
) {
  const normalizedTargetOffset = Number.isFinite(targetItemOffset) ? Math.max(0, targetItemOffset) : 0;
  const directOffset =
    normalizedTargetOffset + (Number.isFinite(offsetWithinResponse) ? Math.max(0, offsetWithinResponse) : 0);
  if (
    readBoundaryItemOffset === null ||
    !Number.isFinite(readBoundaryItemOffset) ||
    readBoundaryViewportOffset === null ||
    !Number.isFinite(readBoundaryViewportOffset) ||
    readBoundaryItemOffset <= normalizedTargetOffset
  ) {
    return directOffset;
  }
  const scale = pixelAlignment?.pixelRatio ?? 0;
  const savedOffset = pixelAlignment?.savedScrollOffset;
  const alignPixels =
    scale > 0 && Number.isFinite(scale) && typeof savedOffset === "number" && Number.isFinite(savedOffset);
  // レス先頭とScrollViewはそれぞれ丸められるため、差だけを丸めると1pxの誤差が残る。
  const referenceOffset = alignPixels ? Math.round(readBoundaryItemOffset * scale) / scale : readBoundaryItemOffset;
  const viewportOffset = alignPixels
    ? (Math.round((savedOffset + readBoundaryViewportOffset) * scale) - Math.round(savedOffset * scale)) / scale
    : readBoundaryViewportOffset;
  return Math.min(referenceOffset - 0.5, Math.max(normalizedTargetOffset, referenceOffset - viewportOffset));
}

/**
 * スレッドURLに対応する既読位置の保存キーを作成する。
 *
 * @param threadUrl - 既読位置を保存するスレッドのURL。
 * @returns AsyncStorageで使用する保存キー。
 */
function createStorageKey(threadUrl: string) {
  return `${STORAGE_KEY_PREFIX}${threadUrl}`;
}

function isValidResponseNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}

function isNullableFiniteNumber(value: unknown, minimum = Number.NEGATIVE_INFINITY): value is number | null {
  return value === null || (typeof value === "number" && Number.isFinite(value) && value >= minimum);
}

/**
 * 現行保存領域のJSONを厳密に検証し、旧形式を復元対象から除外する。
 *
 * @param storedValue 現行キーから読み込んだJSON文字列。
 * @returns 現行形式の閲覧位置。不正値や旧形式ならnull。
 */
export function parseStoredThreadReadPosition(storedValue: string): ThreadReadPosition | null {
  try {
    const raw: unknown = JSON.parse(storedValue);
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
    const parsed = raw as Record<string, unknown>;
    const {
      responseNumber,
      firstVisibleResponseNumber,
      offsetWithinResponse,
      offsetIsResponseRelative,
      readBoundaryViewportOffset,
      scrollOffset,
      viewportWidth,
      viewMode,
      atEnd,
      responseCount,
    } = parsed;
    if (
      !isValidResponseNumber(responseNumber) ||
      !(firstVisibleResponseNumber === null || isValidResponseNumber(firstVisibleResponseNumber)) ||
      !isNullableFiniteNumber(offsetWithinResponse, 0) ||
      offsetIsResponseRelative !== true ||
      !isNullableFiniteNumber(readBoundaryViewportOffset) ||
      !isNullableFiniteNumber(scrollOffset, 0) ||
      !isNullableFiniteNumber(viewportWidth, Number.MIN_VALUE) ||
      (viewMode !== "normal" && viewMode !== "tree") ||
      typeof atEnd !== "boolean" ||
      !isValidResponseNumber(responseCount)
    ) {
      return null;
    }
    return {
      responseNumber,
      firstVisibleResponseNumber,
      offsetWithinResponse,
      offsetIsResponseRelative,
      readBoundaryViewportOffset,
      scrollOffset,
      viewportWidth,
      viewMode,
      atEnd,
      responseCount,
    };
  } catch {
    return null;
  }
}

/**
 * 端末に保存されたスレッドの最終閲覧位置を読み込む。
 *
 * @param threadUrl - 読み込み対象のスレッドURL。
 * @returns 閲覧位置。未保存または保存値が不正な場合はnull。
 */
export async function loadThreadReadPosition(threadUrl: string): Promise<ThreadReadPosition | null> {
  const cached = readPositionMemoryCache.get(threadUrl);
  if (cached) return rememberThreadReadPosition(threadUrl, cached);
  const existingRequest = readPositionLoadRequests.get(threadUrl);
  if (existingRequest) return existingRequest;
  const request = enqueueReadPositionMutation
    .waitForPending()
    .then(() => AsyncStorage.getItem(createStorageKey(threadUrl)))
    .then((storedValue) => {
      if (readPositionLoadRequests.get(threadUrl) !== request) {
        // 古い値は捨て、キャッシュから消えていれば保存・削除後の端末値を読み直す。
        return loadThreadReadPosition(threadUrl);
      }
      return rememberThreadReadPosition(threadUrl, {
        position: storedValue === null ? null : parseStoredThreadReadPosition(storedValue),
      });
    })
    .finally(() => {
      if (readPositionLoadRequests.get(threadUrl) === request) readPositionLoadRequests.delete(threadUrl);
    });
  readPositionLoadRequests.set(threadUrl, request);
  return request;
}

/**
 * スレッドで最後に閲覧したレス番号を端末へ保存する。
 *
 * @param threadUrl - 保存対象のスレッドURL。
 * @param position - 1始まりのレス番号とスクロール位置。
 * @returns 保存処理が完了したときに解決するPromise。
 */
export async function saveThreadReadPosition(threadUrl: string, position: ThreadReadPosition): Promise<void> {
  if (!Number.isSafeInteger(position.responseNumber) || position.responseNumber < 1) return;
  await persistThreadReadPositions([threadUrl], position, () =>
    AsyncStorage.setItem(createStorageKey(threadUrl), JSON.stringify(position)),
  );
}

/**
 * 指定スレッドの保存済み閲覧位置をメモリと端末から削除する。
 *
 * @param threadUrl 削除対象のスレッドURL。
 */
export function deleteThreadReadPosition(threadUrl: string): Promise<void> {
  return deleteThreadReadPositions([threadUrl]);
}

/** 古い読込結果を無効にし、対象スレッドの閲覧位置を一括削除する。 */
export function deleteThreadReadPositions(threadUrls: readonly string[]): Promise<void> {
  if (threadUrls.length === 0) return Promise.resolve();
  const urls = [...threadUrls];
  return persistThreadReadPositions(urls, null, () => AsyncStorage.multiRemove(urls.map(createStorageKey)));
}

/** すべての保存済み閲覧位置をメモリと端末から削除する。 */
export function clearThreadReadPositions(): Promise<void> {
  readPositionLoadRequests.clear();
  readPositionMemoryCache.clear();
  return enqueueReadPositionMutation(async () => {
    const storedKeys = await AsyncStorage.getAllKeys();
    const readPositionKeys = storedKeys.filter((key) => key.startsWith(STORAGE_KEY_PREFIX));
    if (readPositionKeys.length > 0) await AsyncStorage.multiRemove(readPositionKeys);
  });
}
