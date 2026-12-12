import { estimateResponseCodePointUnits, type ResponseBodyLayoutHint } from "./responseTextMetrics.ts";

type ThreadResponseFingerprint = {
  bodyHasUrlScheme: boolean;
  bodyLayoutHint: ResponseBodyLayoutHint;
  hash: string;
};

export type ThreadResponseHashState = {
  first: number;
  second: number;
};

/** 2系統の32bit状態を従来と同じ順序で混合し、ハッシュ文字列へ変換する。 */
function finalizeThreadResponseHash(first: number, second: number) {
  const mixedFirst =
    Math.imul(first ^ (first >>> 16), 2_246_822_507) ^ Math.imul(second ^ (second >>> 13), 3_266_489_909);
  const mixedSecond =
    Math.imul(second ^ (second >>> 16), 2_246_822_507) ^ Math.imul(mixedFirst ^ (mixedFirst >>> 13), 3_266_489_909);
  return `v2-${(mixedSecond >>> 0).toString(16).padStart(8, "0")}${(mixedFirst >>> 0).toString(16).padStart(8, "0")}`;
}

/** 追加走査用のv2ハッシュ状態を作成する。 */
export function createThreadResponseHashState(): ThreadResponseHashState {
  return { first: 0xdeadbeef, second: 0x41c6ce57 };
}

/**
 * 文字列の指定範囲を既存のv2ハッシュ状態へ追加する。
 * @param state 更新するハッシュ状態。
 * @param text 追加する文字列。
 * @param endExclusive 走査を終了するUTF-16位置。省略時は文字列末尾。
 */
export function appendThreadResponseHashText(state: ThreadResponseHashState, text: string, endExclusive = text.length) {
  const end = Math.min(text.length, Math.max(0, endExclusive));
  let { first, second } = state;
  for (let index = 0; index < end; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 2_654_435_761);
    second = Math.imul(second ^ code, 1_597_334_677);
  }
  state.first = first;
  state.second = second;
}

/** 追加走査済みの状態をバージョン付きハッシュ文字列へ確定する。 */
export function finishThreadResponseHash(state: ThreadResponseHashState) {
  return finalizeThreadResponseHash(state.first, state.second);
}

/**
 * レスの識別に使用する高速な非暗号64bitハッシュを生成する。
 * @remarks 2系統の32bit整数を混合し、長いスレッドでもレスごとの非同期暗号処理を発生させない。
 * @param text ハッシュ化するレス情報。
 * @returns バージョン接頭辞付きの16進数ハッシュ。
 */
export function getThreadResponseHash(text: string) {
  const state = createThreadResponseHashState();
  appendThreadResponseHashText(state, text);
  return finishThreadResponseHash(state);
}

/**
 * 互換ハッシュの本文走査へ、初期高さ用の行幅集計を相乗りさせる。
 *
 * @param prefix 本文より前に連結していたレス識別情報。
 * @param body 表示用に整形済みの本文。
 * @returns 従来互換ハッシュと、明示改行ごとの推定文字幅。
 */
export function getThreadResponseFingerprint(prefix: string, body: string): ThreadResponseFingerprint {
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;

  for (let index = 0; index < prefix.length; index += 1) {
    const code = prefix.charCodeAt(index);
    first = Math.imul(first ^ code, 2_654_435_761);
    second = Math.imul(second ^ code, 1_597_334_677);
  }

  let lineWidthUnits = 0;
  let lineWidthUnitsByLine: number[] | null = null;
  for (let offset = 0; offset < body.length; ) {
    const firstCodeUnit = body.charCodeAt(offset);
    const codePoint =
      firstCodeUnit >= 0xd800 && firstCodeUnit <= 0xdbff ? (body.codePointAt(offset) ?? firstCodeUnit) : firstCodeUnit;
    first = Math.imul(first ^ firstCodeUnit, 2_654_435_761);
    second = Math.imul(second ^ firstCodeUnit, 1_597_334_677);
    offset += 1;
    if (codePoint > 0xffff) {
      const secondCodeUnit = body.charCodeAt(offset);
      first = Math.imul(first ^ secondCodeUnit, 2_654_435_761);
      second = Math.imul(second ^ secondCodeUnit, 1_597_334_677);
      offset += 1;
    }
    if (codePoint === 0x0a) {
      lineWidthUnitsByLine ??= [];
      lineWidthUnitsByLine.push(lineWidthUnits);
      lineWidthUnits = 0;
      continue;
    }
    lineWidthUnits += estimateResponseCodePointUnits(codePoint);
  }

  lineWidthUnitsByLine?.push(lineWidthUnits);
  return {
    bodyHasUrlScheme: body.includes("://"),
    bodyLayoutHint: lineWidthUnitsByLine ?? lineWidthUnits,
    hash: finalizeThreadResponseHash(first, second),
  };
}
