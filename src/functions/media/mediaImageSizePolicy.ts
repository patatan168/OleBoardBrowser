export type MediaImageSizePolicy = Readonly<{
  allowUnknownSize: boolean;
  maximumBytes: number | null;
}>;

export type MediaImageSizeDecision = Readonly<{
  allowed: boolean;
  byteLength: number | null;
  reason: "allowed" | "size-unknown" | "too-large";
}>;

/** Content-Lengthを安全な非負整数へ変換し、不正値は不明として扱う。 */
export function parseMediaContentLength(value: string | null): number | null {
  if (value === null || !/^\d+$/u.test(value.trim())) return null;
  const byteLength = Number(value);
  return Number.isSafeInteger(byteLength) && byteLength >= 0 ? byteLength : null;
}

/**
 * 応答サイズと設定から画像取得の可否を判定する。
 * @param byteLength Content-Length。取得不能時はnull。
 * @param policy 上限と不明サイズの扱い。
 */
export function evaluateMediaImageSize(
  byteLength: number | null,
  policy: MediaImageSizePolicy,
): MediaImageSizeDecision {
  if (policy.maximumBytes === null) return { allowed: true, byteLength, reason: "allowed" };
  if (byteLength === null) {
    return {
      allowed: policy.allowUnknownSize,
      byteLength: null,
      reason: policy.allowUnknownSize ? "allowed" : "size-unknown",
    };
  }
  if (byteLength > policy.maximumBytes) return { allowed: false, byteLength, reason: "too-large" };
  return { allowed: true, byteLength, reason: "allowed" };
}

/** サイズ制限で取得しない理由を表示用の短い文言へ変換する。 */
export function formatMediaImageSizeBlockReason(decision: MediaImageSizeDecision, policy: MediaImageSizePolicy) {
  if (decision.reason === "size-unknown") return "サイズ不明のため未取得";
  const actualMb = (decision.byteLength ?? 0) / 1024 / 1024;
  const limitMb = (policy.maximumBytes ?? 0) / 1024 / 1024;
  return `${actualMb.toFixed(1)}MB（上限${limitMb.toFixed(0)}MB）`;
}
