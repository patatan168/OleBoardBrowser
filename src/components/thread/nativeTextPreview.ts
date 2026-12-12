/** nativeで先に描く短文レスと、本文のUTF-16装飾範囲。 */
import type { ResponseBodyToken } from "@/functions/thread/responseBodyTokens";

export type NativePreviewAnchorRange = readonly [number, number];
export type NativeTextPreviewRow = readonly [
  number | string,
  string,
  string,
  boolean,
  string,
  string,
  boolean,
  readonly NativePreviewAnchorRange[],
];
export type NativeHomePreviewRow = readonly [
  "category" | "board" | "thread",
  string,
  string,
  string,
  string,
  boolean,
  boolean,
  boolean,
];
export type NativeTextPreview = {
  layout?: "response" | "home";
  rows: readonly (NativeTextPreviewRow | NativeHomePreviewRow | null)[];
  headerSize: number;
  headerLine: number;
  bodySize: number;
  bodyLine: number;
  bodyMargin: number;
  padding: number;
  paddingTop: number;
  paddingBottom: number;
};

/** Reactセルの生成を止めても、指定範囲の本文をnativeだけで連続表示できるか返す。 */
export function canUseNativeTextContinuity(rows: NativeTextPreview["rows"] | undefined, start: number, end: number) {
  if (!rows || start < 0 || end < start || end >= rows.length) return false;
  for (let index = start; index <= end; index += 1) {
    if (rows[index] === null || rows[index] === undefined) return false;
  }
  return true;
}

/** 指追従を損なわない速度域だけ、Reactセルよりnative本文を優先する。 */
export function shouldEnterNativeTextContinuity(velocity: number, minimumVelocity = 0.8) {
  return Number.isFinite(velocity) && Math.abs(velocity) >= Math.max(0, minimumVelocity);
}

/** native仮本文の準備量を固定し、UTF-16のサロゲートペアを途中で切らない。 */
export function truncateNativeTextPreviewBody(body: string, maximumLength = 600) {
  const limit = Math.max(0, Math.floor(maximumLength));
  if (body.length <= limit) return body;
  let end = limit;
  const lastCodeUnit = body.charCodeAt(end - 1);
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) end -= 1;
  return body.slice(0, end);
}

/** 本文を変更せず、対応済みの装飾範囲だけを抽出する。未対応の装飾はレス全体を除外する。 */
export function getNativePreviewAnchorRanges(
  body: string,
  tokens: readonly ResponseBodyToken[],
  supportsAnchors: boolean,
): NativePreviewAnchorRange[] | null {
  const ranges: NativePreviewAnchorRange[] = [];
  let offset = 0;
  for (const token of tokens) {
    if (token.type !== "text" && !(supportsAnchors && token.type === "anchor")) return null;
    if (body.slice(offset, offset + token.text.length) !== token.text) return null;
    if (token.type === "anchor") ranges.push([offset, offset + token.text.length]);
    offset += token.text.length;
  }
  return offset === body.length ? ranges : null;
}
