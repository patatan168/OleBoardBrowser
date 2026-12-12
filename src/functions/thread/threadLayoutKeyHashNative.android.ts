import { requireOptionalNativeModule } from "expo-modules-core";
import type { ThreadResponseHashState } from "../common/getThreadResponseHash.ts";
import { traceThreadLayout } from "./threadLayoutTrace";

type NativeLayoutKeyHashModule = {
  appendThreadLayoutKeysHash?: (
    keys: readonly string[],
    startingIndex: number,
    first: number,
    second: number,
  ) => unknown;
};

const nativeHasher = requireOptionalNativeModule<NativeLayoutKeyHashModule>("LegacyTextDecoder");
const MINIMUM_NATIVE_KEYS = 512;
const UNSUPPORTED_KEY_CHARACTER = /[^\x20-\x7e]/;

/**
 * 大量の配置キーの追加走査を同期native処理へ委譲する。
 * @param cacheKeys 配置条件を含むキー列。実際の配置キーはASCIIで生成される。
 * @param startingIndex 未走査部分の先頭。
 * @param state 先頭部分まで走査したv2状態。変更しない。
 * @returns 追加後の状態。旧native、小さい列、ASCII表示文字以外、呼び出し失敗時はnull。
 */
export function appendThreadLayoutKeysHashNative(
  cacheKeys: readonly string[],
  startingIndex: number,
  state: Readonly<ThreadResponseHashState>,
): ThreadResponseHashState | null {
  if (
    typeof nativeHasher?.appendThreadLayoutKeysHash !== "function" ||
    !Number.isInteger(startingIndex) ||
    startingIndex < 0 ||
    startingIndex > cacheKeys.length ||
    cacheKeys.length - startingIndex < MINIMUM_NATIVE_KEYS
  ) {
    return null;
  }
  const keys = startingIndex === 0 ? cacheKeys : cacheKeys.slice(startingIndex);
  if (!keys.every((key) => typeof key === "string" && !UNSUPPORTED_KEY_CHARACTER.test(key))) return null;
  try {
    const startedAt = performance.now();
    const result = nativeHasher.appendThreadLayoutKeysHash(keys, 0, state.first | 0, state.second | 0);
    if (
      !Array.isArray(result) ||
      result.length !== 2 ||
      !result.every((value) => typeof value === "number" && Number.isInteger(value) && (value | 0) === value)
    ) {
      return null;
    }
    traceThreadLayout("layout-snapshot-native-hash", {
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      itemCount: keys.length,
    });
    return { first: result[0], second: result[1] };
  } catch {
    return null;
  }
}
