import { containsSchemeLessHttpUrl } from "../url/httpUrl.ts";
import type { ThreadReadPosition } from "./threadReadPosition.ts";

const INITIAL_PREVIEW_MIN_RESPONSE_COUNT = 64;
const INITIAL_PREVIEW_LOOKAHEAD_RESPONSE_COUNT = 8;
const INITIAL_PREVIEW_MAX_DAT_FRACTION = 0.25;
const INLINE_DAT_PREVIEW_MAX_LENGTH = 16 * 1024;

/** 一括受信時は先頭64件までを先行表示する。短いDATは二重描画を避ける。 */
export function createCompleteDatPreview(datText: string) {
  if (datText.length < INLINE_DAT_PREVIEW_MAX_LENGTH * 4) return null;
  return getBoundedDatPrefix(datText);
}

/** JSで一度に扱える文字数と件数の両方に収まる完全な行だけを切り出す。 */
function getBoundedDatPrefix(datText: string) {
  let end = 0;
  for (let index = 0; index < INITIAL_PREVIEW_MIN_RESPONSE_COUNT; index += 1) {
    const newline = datText.indexOf("\n", end);
    if (newline < 0 || newline >= INLINE_DAT_PREVIEW_MAX_LENGTH) break;
    end = newline + 1;
  }
  return end ? datText.slice(0, end) : null;
}

/**
 * キャッシュなしの受信プレビューを、JSで先に解析できる長さへ収める。
 * @param datText 受信済みのDAT。
 * @returns 完全な行で終わる接頭辞と、リンクを含む長いプレビューを短縮したかどうか。
 */
export function createInlineInitialDatPreview(datText: string): { datText: string; shortened: boolean } | null {
  const preferred = createInitialDatPreview(datText, INITIAL_PREVIEW_MIN_RESPONSE_COUNT) ?? datText;
  if (preferred.length <= INLINE_DAT_PREVIEW_MAX_LENGTH) {
    const end = preferred.lastIndexOf("\n") + 1;
    return end > 0 ? { datText: preferred.slice(0, end), shortened: false } : null;
  }
  const prefix = getBoundedDatPrefix(preferred);
  if (!prefix) return null;
  return prefix.includes("://") || containsSchemeLessHttpUrl(prefix) ? { datText: prefix, shortened: true } : null;
}

/**
 * 解析済みキャッシュがない場合に、初期表示まで先行解析するレス数を決める。
 * @param initialResponseNumber URLなどから明示された表示レス番号。
 * @param storedPosition 保存済みの閲覧位置。
 * @returns 先行解析する先頭からのレス数。
 */
export function resolveInitialDatPreviewResponseCount(
  initialResponseNumber: number | undefined,
  storedPosition: ThreadReadPosition | null,
): number {
  const requestedResponseNumber =
    initialResponseNumber ?? storedPosition?.firstVisibleResponseNumber ?? storedPosition?.responseNumber ?? 1;
  return Math.max(
    INITIAL_PREVIEW_MIN_RESPONSE_COUNT,
    Math.floor(Math.max(1, requestedResponseNumber)) + INITIAL_PREVIEW_LOOKAHEAD_RESPONSE_COUNT,
  );
}

/**
 * DAT全文から指定レスまでの完全な行だけを切り出す。
 * @param datText 解析前のDAT全文。
 * @param responseCount 先頭から含めるレス数。
 * @returns 全文の4分の1以下となる先行表示用DAT。それ以上を解析する場合はnull。
 */
export function createInitialDatPreview(datText: string, responseCount: number): string | null {
  if (!datText || !Number.isSafeInteger(responseCount) || responseCount <= 0) return null;
  const maximumEnd = Math.floor(datText.length * INITIAL_PREVIEW_MAX_DAT_FRACTION);
  let lineEnd = -1;
  for (let index = 0; index < responseCount; index += 1) {
    lineEnd = datText.indexOf("\n", lineEnd + 1);
    if (lineEnd < 0 || lineEnd >= maximumEnd) return null;
  }
  return datText.slice(0, lineEnd + 1);
}
