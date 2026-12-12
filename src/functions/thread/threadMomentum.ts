/** スレッドの勢い計算と、一覧で共有する表示用の数値整形を提供する。 */
import type { Thread } from "@/functions/thread/fetchThreads";

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
let momentumFormatter: Intl.NumberFormat | undefined;

/**
 * スレッド作成から現在までの1日あたりレス数（勢い）を計算する。
 * 作成直後も補正せず、実際の経過時間をそのまま使用する。
 * @param thread 計算対象のスレッド。
 * @param now 現在時刻のUnixミリ秒。
 * @returns 1日あたりのレス数。スレッドキーが時刻でない場合は0。
 */
export function getThreadMomentum(thread: Thread, now = Date.now()) {
  const startedAt = Number(thread.key) * 1000;
  if (!Number.isFinite(startedAt) || startedAt <= 0 || startedAt > now) return 0;
  const age = Math.max(now - startedAt, 1);
  return (thread.responseCount * MILLISECONDS_PER_DAY) / age;
}

/**
 * 勢いを一覧表示向けの整数へ整形する。
 * @param momentum 1日あたりのレス数。
 * @returns 桁区切り済みの表示文字列。
 */
export function formatThreadMomentum(momentum: number) {
  const rounded = Math.max(0, Math.round(momentum));
  if (rounded < 1000) return String(rounded);
  momentumFormatter ??= new Intl.NumberFormat("ja-JP");
  return momentumFormatter.format(rounded);
}

/**
 * スレッドを勢いの降順へ並べ替える。同値の場合は元の順番を維持する。
 * @param threads 並べ替えるスレッド一覧。
 * @param now 勢い計算の基準時刻。
 * @returns 元の配列を変更しない並べ替え済み一覧。
 */
export function sortThreadsByMomentum(threads: readonly Thread[], now = Date.now()) {
  return threads
    .map((thread, index) => ({ thread, index, momentum: getThreadMomentum(thread, now) }))
    .sort((left, right) => right.momentum - left.momentum || left.index - right.index)
    .map(({ thread }) => thread);
}
