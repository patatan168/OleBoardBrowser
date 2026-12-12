import type { ResponseBodyLayoutHint } from "../common/responseTextMetrics";

export const RESPONSE_BODY_RENDER_CHUNK_MAX_LINES = 8;
export const RESPONSE_BODY_RENDER_CHUNK_MAX_CHARACTERS = 480;

/**
 * DATのヒントから、表示用の整形後も必ず1ブロックに収まる本文を判定する。
 * ヒントがない保存済みレスは、実際に分割するまで段階描画の可能性を残す。
 */
export function maySplitResponseBodyIntoRenderChunks(
  characterCount: number,
  layoutHint: ResponseBodyLayoutHint | undefined,
): boolean {
  if (typeof layoutHint === "number") return false;
  return (
    layoutHint === undefined ||
    layoutHint.length > RESPONSE_BODY_RENDER_CHUNK_MAX_LINES ||
    characterCount > RESPONSE_BODY_RENDER_CHUNK_MAX_CHARACTERS
  );
}

/**
 * 長文本文を、表示内容を変えずに明示改行の境界で小さな描画単位へ分割する。
 *
 * @param body 表示用に整形済みのレス本文。
 * @param maximumLines 1ブロックへ含める最大行数。
 * @param maximumCharacters 1ブロックへ含めるおおよその最大文字数。
 * @returns 改行で再結合すると元本文へ戻る、1件以上の描画ブロック。
 */
export function splitResponseBodyIntoRenderChunks(
  body: string,
  maximumLines = RESPONSE_BODY_RENDER_CHUNK_MAX_LINES,
  maximumCharacters = RESPONSE_BODY_RENDER_CHUNK_MAX_CHARACTERS,
) {
  const lineLimit = Math.max(1, Math.floor(maximumLines));
  const characterLimit = Math.max(1, Math.floor(maximumCharacters));
  if (body.length <= characterLimit) {
    let lineCount = 1;
    for (let offset = body.indexOf("\n"); offset >= 0; offset = body.indexOf("\n", offset + 1)) {
      lineCount += 1;
      if (lineCount > lineLimit) break;
    }
    if (lineCount <= lineLimit) return [body];
  }
  const lines = body.split("\n");
  const chunks: string[] = [];
  let chunkLines: string[] = [];
  let chunkCharacterCount = 0;

  for (const line of lines) {
    const separatorLength = chunkLines.length > 0 ? 1 : 0;
    const exceedsLimit =
      chunkLines.length > 0 &&
      (chunkLines.length >= lineLimit || chunkCharacterCount + separatorLength + line.length > characterLimit);
    if (exceedsLimit) {
      chunks.push(chunkLines.join("\n"));
      chunkLines = [];
      chunkCharacterCount = 0;
    }
    chunkCharacterCount += (chunkLines.length > 0 ? 1 : 0) + line.length;
    chunkLines.push(line);
  }

  chunks.push(chunkLines.join("\n"));
  return chunks;
}
