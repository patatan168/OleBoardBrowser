/** 画像の照会と静止フレームの生成を共有し、削除前の処理からの書き戻しを防ぐ。 */
import { Image, type ImageSource } from "expo-image";
import { createCacheReadTracker } from "../common/cacheReadTracker.ts";

export const thumbnailReads = createCacheReadTracker<ImageSource>();
export const pathReads = createCacheReadTracker<string>();
const writes = new Set<Promise<unknown>>();

/** 修復画像・原本・静止フレームを、削除が始まっていなければ保存する。 */
export async function saveImageCacheEntry(uri: string, key: string, current: () => boolean) {
  if (!current()) return;
  const write = Image.writeToCacheAsync(uri, key);
  writes.add(write);
  try {
    await write;
  } finally {
    writes.delete(write);
  }
}

/** 通信や変換の完了は待たず、既にSDKへ渡した書き込みだけを削除前に完了させる。 */
export async function invalidateImageCacheTasks() {
  thumbnailReads.invalidate();
  pathReads.invalidate();
  if (writes.size) await Promise.allSettled(writes);
}
