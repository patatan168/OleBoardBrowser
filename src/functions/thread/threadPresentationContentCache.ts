import type { typeParseDat } from "@/functions/dat/parseDat";

type IdentityResponse = Pick<typeParseDat, "date" | "hash" | "index">;

/** 識別子索引へ影響するレス番号・内容・投稿日が一致するか判定する。 */
function hasSameIdentityResponse(cached: IdentityResponse | undefined, current: IdentityResponse | undefined) {
  return (
    cached !== undefined &&
    current !== undefined &&
    cached.index === current.index &&
    cached.hash === current.hash &&
    cached.date === current.date
  );
}

/** 識別子索引の入力列が同一で、本文メタデータだけが変化したか判定する。 */
export function hasSameThreadIdentityResponseSequence(
  cached: readonly IdentityResponse[],
  current: readonly IdentityResponse[],
): boolean {
  if (cached.length !== current.length) return false;
  for (let index = 0; index < current.length; index += 1) {
    if (!hasSameIdentityResponse(cached[index], current[index])) return false;
  }
  return true;
}

/** 現在列の先頭が既存の識別子索引入力と一致し、末尾追加だけであるか判定する。 */
export function hasThreadIdentityResponsePrefix(
  cached: readonly IdentityResponse[],
  current: readonly IdentityResponse[],
): boolean {
  if (cached.length >= current.length) return false;
  for (let index = 0; index < cached.length; index += 1) {
    if (!hasSameIdentityResponse(cached[index], current[index])) return false;
  }
  return true;
}

/**
 * キャッシュ済みモデルが現在のレス列と同じレス番号・内容から作られたか判定する。
 *
 * @param cached キャッシュ生成時のレス列。
 * @param current 現在表示対象のレス列。
 * @returns 全件のレス番号と内容ハッシュが同じ場合はtrue。
 */
export function hasSameThreadPresentationResponseSequence(
  cached: readonly Pick<typeParseDat, "anchorTargets" | "date" | "hash" | "index" | "negativeWarningTargets">[],
  current: readonly Pick<typeParseDat, "anchorTargets" | "date" | "hash" | "index" | "negativeWarningTargets">[],
): boolean {
  if (cached.length !== current.length) return false;
  for (let index = 0; index < current.length; index += 1) {
    const cachedItem = cached[index];
    const currentItem = current[index];
    if (
      !cachedItem ||
      !currentItem ||
      cachedItem.index !== currentItem.index ||
      cachedItem.hash !== currentItem.hash ||
      cachedItem.date !== currentItem.date ||
      (cachedItem.anchorTargets === undefined) !== (currentItem.anchorTargets === undefined) ||
      (cachedItem.negativeWarningTargets === undefined) !== (currentItem.negativeWarningTargets === undefined)
    ) {
      return false;
    }
  }
  return true;
}
