import type { ThreadResponseHashState } from "../common/getThreadResponseHash.ts";

/** Android以外では追加走査を委譲せず、呼び出し元の互換JavaScript処理を使う。 */
export function appendThreadLayoutKeysHashNative(
  _cacheKeys: readonly string[],
  _startingIndex: number,
  _state: Readonly<ThreadResponseHashState>,
): ThreadResponseHashState | null {
  return null;
}
