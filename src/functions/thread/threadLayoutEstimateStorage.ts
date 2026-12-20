/** 初期行高の保存と削除を順序付け、レイアウト計算結果を次回起動へ引き継ぐ。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import {
  clearThreadLayoutEstimateSnapshots,
  forgetThreadLayoutEstimateSnapshot,
  hasThreadLayoutEstimateSnapshot,
  normalizeStoredThreadLayoutEstimateSnapshot,
  rememberThreadLayoutEstimateSnapshot,
  THREAD_LAYOUT_ESTIMATE_SNAPSHOT_MAX_ITEMS,
  type ThreadLayoutEstimateSnapshot,
} from "@/functions/thread/threadLayoutEstimateSnapshot";

export const THREAD_LAYOUT_ESTIMATE_STORAGE_KEY_PREFIX = "thread-layout-estimate-v1:";
const enqueueStorageOperation = createSerialTaskQueue();
const pendingSaveByUrl = new Map<string, symbol>();

/** DATの解析キャッシュとまとめて読み書きする初期高さの保存キーを返す。 */
export function createThreadLayoutEstimateStorageKey(threadUrl: string): string {
  return `${THREAD_LAYOUT_ESTIMATE_STORAGE_KEY_PREFIX}${encodeURIComponent(threadUrl)}`;
}

/** 一括読込の結果を検証してメモリへ取り込む。保存完了後もメモリ上の最新値を優先する。 */
export function restoreThreadLayoutEstimateSnapshot(threadUrl: string, storedValue: string | null | undefined): void {
  if (!storedValue || pendingSaveByUrl.has(threadUrl) || hasThreadLayoutEstimateSnapshot(threadUrl)) return;
  try {
    const snapshot = normalizeStoredThreadLayoutEstimateSnapshot(JSON.parse(storedValue));
    if (snapshot) rememberThreadLayoutEstimateSnapshot(threadUrl, snapshot);
  } catch {
    // 初期高さが壊れていてもDATの復元は続ける。
  }
}

/**
 * 現在の高さをメモリと端末へ反映する。同一URLの未着手の保存は最新の要求に集約する。
 * @param threadUrl スレッドを一意に識別するURL。
 * @param snapshot 表示条件IDと既読線を除いた初期高さ列。
 */
export function saveThreadLayoutEstimateSnapshot(
  threadUrl: string,
  snapshot: ThreadLayoutEstimateSnapshot,
): Promise<void> {
  const request = Symbol();
  rememberThreadLayoutEstimateSnapshot(threadUrl, snapshot);
  pendingSaveByUrl.set(threadUrl, request);
  return enqueueStorageOperation(async () => {
    if (pendingSaveByUrl.get(threadUrl) !== request) return;
    try {
      const key = createThreadLayoutEstimateStorageKey(threadUrl);
      if (snapshot.heights.length > THREAD_LAYOUT_ESTIMATE_SNAPSHOT_MAX_ITEMS) {
        // 復元できない大きさはメモリで再利用し、以前の永続化候補だけを消す。
        await AsyncStorage.removeItem(key);
        return;
      }
      await AsyncStorage.setItem(
        key,
        JSON.stringify({ formatVersion: 1, heights: snapshot.heights, identity: snapshot.identity }),
      );
    } finally {
      if (pendingSaveByUrl.get(threadUrl) === request) pendingSaveByUrl.delete(threadUrl);
    }
  });
}

/**
 * 削除前の未着手の保存を取り消し、進行中の書き込みが終わってからストレージを削除する。
 * @param threadUrls 削除対象。全件を削除する場合はnull。
 * @param remove DATと初期高さのストレージキーをまとめて削除する処理。
 */
export function enqueueThreadLayoutEstimateRemoval(
  threadUrls: readonly string[] | null,
  remove: () => Promise<void>,
): Promise<void> {
  if (threadUrls === null) {
    pendingSaveByUrl.clear();
    clearThreadLayoutEstimateSnapshots();
  } else {
    for (const threadUrl of threadUrls) {
      pendingSaveByUrl.delete(threadUrl);
      forgetThreadLayoutEstimateSnapshot(threadUrl);
    }
  }
  return enqueueStorageOperation(remove);
}
