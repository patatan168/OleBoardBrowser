import { waitForResponse } from "@/functions/common/waitForResponse";
import {
  evaluateMediaImageSize,
  type MediaImageSizeDecision,
  type MediaImageSizePolicy,
  parseMediaContentLength,
} from "@/functions/media/mediaImageSizePolicy";
import { getMediaRequestHeaders, getMediaRequestUrl } from "@/functions/media/mediaRequestUrl";
import { getResponseLayoutTestMedia } from "@/functions/thread/responseLayoutTestMediaRegistry";

const IMAGE_SIZE_PROBE_TIMEOUT_MS = 5_000;

/** HEAD応答から画像サイズを確認し、設定に基づく取得可否を返す。 */
export async function probeMediaImageSize(
  url: string,
  policy: MediaImageSizePolicy,
  signal?: AbortSignal,
): Promise<MediaImageSizeDecision> {
  const testMedia = getResponseLayoutTestMedia(url);
  if (testMedia) return evaluateMediaImageSize(testMedia.byteLength, policy);
  if (policy.maximumBytes === null) return evaluateMediaImageSize(null, policy);
  try {
    const response = await waitForResponse(
      (requestSignal) =>
        fetch(getMediaRequestUrl(url), {
          method: "HEAD",
          cache: "no-store",
          headers: getMediaRequestHeaders(url),
          signal: requestSignal,
        }),
      signal,
      IMAGE_SIZE_PROBE_TIMEOUT_MS,
    );
    if (!response.ok) return evaluateMediaImageSize(null, policy);
    return evaluateMediaImageSize(parseMediaContentLength(response.headers.get("content-length")), policy);
  } catch (reason) {
    if (signal?.aborted) throw reason;
    return evaluateMediaImageSize(null, policy);
  }
}

/** 制限対象の画像であれば理由付きで拒否する。 */
export async function assertMediaImageSizeAllowed(url: string, policy: MediaImageSizePolicy, signal?: AbortSignal) {
  const decision = await probeMediaImageSize(url, policy, signal);
  if (!decision.allowed)
    throw new Error(
      decision.reason === "too-large" ? "画像が取得サイズ上限を超えています" : "サイズ不明の画像は取得しない設定です",
    );
}
