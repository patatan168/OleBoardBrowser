/** 受信中のDATから、描画に渡せる完全なレス行だけを段階的に通知する。 */
import { decodeTextBuffer } from "@/functions/common/fetchText";
import type { ResponseBytesChunkObserver } from "@/functions/common/readResponseBytes";
import {
  type DatPreviewBoundaries,
  extendDatPreviewTargets,
  getDatPreviewTargetIndex,
  scanDatPreviewBoundaries,
} from "@/functions/dat/datPreviewBoundaries";
import type { DatTextDecoder } from "@/functions/dat/datTextDecoder";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";

const DAT_PREVIEW_MIN_BYTE_LENGTH = 48 * 1024;
const DAT_PREVIEW_TARGET_RESPONSE_COUNTS = [64, 256, 512, 1_024] as const;

/** 返された関数がtrueになるまで、途中本文の改行走査・変換・通知を保留する。 */
export type FullDatPreviewHandler = (datText: string) => (() => boolean) | undefined;

/** 最初の表示境界を維持し、1024レス以降も広げた間隔で完全行の先行解析を通知する。 */
export function createFullDatPreviewObserver(
  encoding: NonNullable<Parameters<typeof decodeTextBuffer>[1]>,
  onPreview?: FullDatPreviewHandler,
  decoder: DatTextDecoder | null = null,
  expectedByteLength: number | null = null,
): ResponseBytesChunkObserver | undefined {
  if (!onPreview) return undefined;
  const minBytes =
    expectedByteLength !== null && expectedByteLength >= DAT_PREVIEW_MIN_BYTE_LENGTH ? 0 : DAT_PREVIEW_MIN_BYTE_LENGTH;
  const chunks: Uint8Array[] = [];
  const targets: number[] = [...DAT_PREVIEW_TARGET_RESPONSE_COUNTS];
  const boundaries: DatPreviewBoundaries = { newlineCount: 0, endOffsets: [] };
  let nextTargetIndex = 0;
  let scannedChunkCount = 0;
  let scannedByteLength = 0;
  let chunkScanDurationMs = 0;
  let canResumePreviews: (() => boolean) | undefined;
  return (chunk, receivedByteLength) => {
    decoder?.append(chunk);
    // 最終chunkは全文の変換へ渡し、同じ内容の先行解析と表示モデル生成を避ける。
    if (expectedByteLength !== null && receivedByteLength >= expectedByteLength) return;
    if (!decoder && nextTargetIndex >= DAT_PREVIEW_TARGET_RESPONSE_COUNTS.length) return;
    chunks.push(chunk);
    // 先頭レスの描画中は受信だけを続ける。全文が先に届けば、保留した区間の改行走査も不要になる。
    if (receivedByteLength < minBytes || (canResumePreviews && !canResumePreviews())) return;
    const scanStartedAt = performance.now();
    for (; scannedChunkCount < chunks.length; scannedChunkCount += 1) {
      const pendingChunk = chunks[scannedChunkCount];
      scannedByteLength += pendingChunk.byteLength;
      // 差分変換に対応する場合だけ、再コピー・再変換を増やさず後続の境界を用意する。
      if (decoder) extendDatPreviewTargets(targets, boundaries.newlineCount + pendingChunk.length);
      scanDatPreviewBoundaries(boundaries, pendingChunk, scannedByteLength, targets);
    }
    if (decoder) {
      chunks.length = 0;
      scannedChunkCount = 0;
    }
    chunkScanDurationMs += performance.now() - scanStartedAt;

    const reachedTargetIndex = getDatPreviewTargetIndex(
      boundaries,
      nextTargetIndex,
      // 差分復号では初回の大きなchunkもまず64件だけ変換し、残りを次の境界でまとめる。
      decoder ? 1 : DAT_PREVIEW_TARGET_RESPONSE_COUNTS.length,
    );
    if (reachedTargetIndex < nextTargetIndex) return;
    const targetResponseCount = targets[reachedTargetIndex];
    if (targetResponseCount === undefined) return;

    const previewEnd = boundaries.endOffsets[reachedTargetIndex] ?? 0;
    if (previewEnd === 0) return;
    nextTargetIndex = reachedTargetIndex + 1;
    const startedAt = performance.now();
    let datText: string;
    if (decoder) {
      datText = decoder.decodeTo(previewEnd);
    } else {
      // 先行表示の境界より後ろの受信済み本文を、通知のたびに再コピーしない。
      const received = new Uint8Array(previewEnd);
      let writeOffset = 0;
      for (const receivedChunk of chunks) {
        const remaining = previewEnd - writeOffset;
        if (remaining <= 0) break;
        const prefix = receivedChunk.subarray(0, remaining);
        received.set(prefix, writeOffset);
        writeOffset += prefix.byteLength;
      }
      datText = decodeTextBuffer(received, encoding);
    }
    traceThreadLayout("dat-preview-ready", {
      byteLength: previewEnd,
      chunkScanDurationMs,
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      responseCount: targetResponseCount,
    });
    const resume = onPreview(datText);
    canResumePreviews = typeof resume === "function" ? resume : undefined;
    if (!decoder && nextTargetIndex >= DAT_PREVIEW_TARGET_RESPONSE_COUNTS.length) chunks.length = 0;
  };
}
