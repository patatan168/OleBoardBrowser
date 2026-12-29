/** スレッド本文の全文・差分取得と、DAT非公開時の閲覧HTML取得を担当する。 */

import { getBbsThreadLocation } from "@/functions/board/bbsThreadLocation";
import { getEddistDatUrl } from "@/functions/board/eddist";
import { getMachiOfflawUrl } from "@/functions/board/machi";
import { getShitarabaRawModeUrl } from "@/functions/board/shitaraba";
import { canRememberEncoding, type EncodingHint, getDeclaredEncoding } from "@/functions/common/boardEncoding";
import {
  createDatTextDecoder,
  decodeBoardText,
  fetchResource,
  fetchStreamingResource,
  getDatTransferMetadata,
  getDatTransferProgress,
  getLegacyTextEncoding,
} from "@/functions/common/fetchText";
import { type ResponseBytesChunkObserver, readResponseBytes } from "@/functions/common/readResponseBytes";
import { RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS } from "@/functions/common/waitForResponse";
import { resolvePartialDatByteLength, shouldRefetchCompressedDat } from "@/functions/dat/datByteRange";
import type { DatTextDecoder } from "@/functions/dat/datTextDecoder";
import { createFullDatPreviewObserver, type FullDatPreviewHandler } from "@/functions/dat/fullDatPreview";
import { getReadCgiFallbackUrl, readCgiHtmlToDat } from "@/functions/dat/readCgiDat";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";

const FULL_DAT_HEADERS = {
  Accept: "text/plain, */*",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
} as const;

const DAT_REVALIDATION_HEADERS = {
  ...FULL_DAT_HEADERS,
  // 差分Rangeのバイト位置を保存済みDATと一致させる。
  "Accept-Encoding": "identity",
} as const;

const DAT_INCREMENTAL_DECODE_MIN_BYTE_LENGTH = 256 * 1024;
const DAT_COMPRESSION_PROBE_TIMEOUT_MS = 1_000;

export type { FullDatPreviewHandler } from "@/functions/dat/fullDatPreview";

export type DatUpdate = {
  encoding?: EncodingHint;
  mode: "full" | "partial" | "not-modified";
  datText: string;
  byteLength: number;
};

/** 保存済みレスの描画を待つ間も、画面離脱による中断は直ちに返す。 */
function waitForDatDecode(beforeDecode: Promise<void>, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup = () => signal?.removeEventListener("abort", abort);
    const abort = () => {
      cleanup();
      const error = new Error("取得を中断しました");
      error.name = "AbortError";
      reject(error);
    };
    if (signal?.aborted) {
      abort();
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    beforeDecode.then(
      () => {
        cleanup();
        resolve();
      },
      (reason) => {
        cleanup();
        reject(reason);
      },
    );
  });
}

/** DATが存在しない応答だけ、対応する閲覧ページから全レスを復元する。 */
async function fetchReadCgiFallback(
  datUrl: string,
  response: Response,
  signal?: AbortSignal,
  beforeDecode?: Promise<void>,
): Promise<DatUpdate | null> {
  if (response.status !== 404 && response.status !== 410) return null;
  const readUrl = getReadCgiFallbackUrl(datUrl);
  if (!readUrl) return null;
  const page = await fetchResource(readUrl, { Accept: "text/html" }, "no-store", signal);
  if (!page.ok) throw new Error(`取得に失敗しました (HTTP ${page.status})`);
  const buffer = await readResponseBytes(page, signal);
  assertCompleteDatBody(page, buffer.byteLength);
  if (beforeDecode) await waitForDatDecode(beforeDecode, signal);
  const hint = getLegacyTextEncoding(readUrl, page.headers.get("content-type"));
  const { text: html, encoding } = decodeBoardText(buffer, hint);
  // 変換後DATには上流DATのバイト位置がないため、次回も全文取得にする。
  return { mode: "full", datText: readCgiHtmlToDat(html), byteLength: 0, encoding };
}

/**
 * read.cgi形式のスレッドURLをdatファイルのURLへ変換する。
 * @param url スレッドURLまたはdat URL。
 * @returns 変換可能な場合はdat URL、それ以外は入力値。
 */
export function toDatUrl(url: string) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;

    // 旧5chのDATは恒久転送される。転送を追わない取得経路でも現行ホストへ直接要求する。
    if (/^[a-z0-9-]+\.5ch\.net$/iu.test(parsed.hostname) && !parsed.port && getBbsThreadLocation(parsed)) {
      parsed.hostname = parsed.hostname.replace(/\.net$/u, ".io");
      parsed.protocol = "https:";
      if (path.endsWith(".dat")) return parsed.href;
    }

    const shitarabaRawModeUrl = getShitarabaRawModeUrl(url);
    if (shitarabaRawModeUrl) return shitarabaRawModeUrl;

    const machiOfflawUrl = getMachiOfflawUrl(url);
    if (machiOfflawUrl) return machiOfflawUrl;

    const eddistDatUrl = getEddistDatUrl(url);
    if (eddistDatUrl) return eddistDatUrl;

    if (parsed.hostname === "itest.5ch.io" && path.includes("/test/read.cgi/")) {
      const thread = getBbsThreadLocation(parsed);
      return thread ? `${thread.boardUrl}dat/${thread.threadKey}.dat` : url;
    }

    const match = path.match(/^\/test\/read\.cgi\/([^/]+)\/([^/]+)(?:\/.*)?$/);
    if (!match) {
      return url;
    }

    const board = match[1];
    const threadKey = match[2];
    return `${parsed.protocol}//${parsed.host}/${board}/dat/${threadKey}.dat`;
  } catch {
    return url;
  }
}

/** Content-Rangeからレスポンス全体のバイト数を取得する。 */
function getTotalByteLength(contentRange: string | null) {
  const match = contentRange?.match(/\/([0-9]+)$/);
  return match ? Number(match[1]) : null;
}

/** 圧縮されていない応答の、検証可能な本文バイト数を返す。 */
function getExpectedDatBodyByteLength(response: Response): number | null {
  const contentEncoding = response.headers.get("content-encoding")?.trim().toLowerCase();
  if (contentEncoding && contentEncoding !== "identity") return null;
  const contentLength = response.headers.get("content-length");
  if (contentLength === null) return null;
  const expectedByteLength = Number(contentLength);
  return Number.isSafeInteger(expectedByteLength) && expectedByteLength >= 0 ? expectedByteLength : null;
}

/** identity応答にContent-Lengthがある場合、途中切断された本文を成功扱いしない。 */
function assertCompleteDatBody(response: Response, receivedByteLength: number) {
  const expectedByteLength = getExpectedDatBodyByteLength(response);
  if (expectedByteLength === null) return;
  if (receivedByteLength !== expectedByteLength) {
    throw new Error("レス本文の受信が途中で終了しました");
  }
}

/** 先行表示を使わない受信完了済みidentity DATは、Androidの一括バッファでブリッジ転送を減らす。 */
function readDatResponseBytes(response: Response, signal?: AbortSignal, onChunk?: ResponseBytesChunkObserver) {
  const canReadCompletedBuffer =
    !onChunk &&
    getDatTransferMetadata(response)?.contentEncoding === "identity" &&
    getDatTransferProgress(response)?.complete;
  // 圧縮本文や通信中の応答は、chunk単位の無通信期限・展開失敗の検出を維持する。
  const readable = canReadCompletedBuffer
    ? { headers: response.headers, body: null, arrayBuffer: () => response.arrayBuffer() }
    : response;
  return readResponseBytes(readable, signal, undefined, onChunk);
}

function decodeDatBytes(
  buffer: Uint8Array,
  encoding: EncodingHint,
  partial: boolean,
  decoder: DatTextDecoder | null = null,
) {
  traceThreadLayout("dat-bytes-ready", { byteLength: buffer.byteLength, partial });
  const startedAt = performance.now();
  const { text: datText, encoding: resolved } =
    decoder && buffer.byteLength > 0
      ? {
          text: decoder.decodeTo(buffer.byteLength, buffer),
          encoding: decoder.detectedEncoding,
        }
      : decodeBoardText(buffer, encoding);
  traceThreadLayout("dat-decode-complete", {
    byteLength: buffer.byteLength,
    durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
    partial,
  });
  return { datText, encoding: canRememberEncoding(buffer, encoding, resolved, datText) ? resolved : ("auto" as const) };
}

/** DAT全文を取得して、本文とバイト数を返す。 */
async function fetchFullDat(
  datUrl: string,
  signal?: AbortSignal,
  onPreview?: FullDatPreviewHandler,
  beforeDecode?: Promise<void>,
): Promise<DatUpdate> {
  const controller = new AbortController();
  const requestSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  try {
    const response = await fetchStreamingResource(
      datUrl,
      FULL_DAT_HEADERS,
      requestSignal,
      RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS,
    );
    // エラーページの本文は使わない。HTML復元の通信には元のSignalを渡す。
    if (!response.ok) controller.abort();
    return await readFullDatResponse(datUrl, response, signal, onPreview, beforeDecode);
  } finally {
    // 本文の途中切断・observer失敗・読取期限でも、通信本体を必ず解放する。
    controller.abort();
  }
}

/** 全文応答を復元し、切替時もヘッダー取得済みの通信を再利用する。 */
async function readFullDatResponse(
  datUrl: string,
  response: Response,
  signal?: AbortSignal,
  onPreview?: FullDatPreviewHandler,
  beforeDecode?: Promise<void>,
): Promise<DatUpdate> {
  const fallback = await fetchReadCgiFallback(datUrl, response, signal, beforeDecode);
  if (fallback) return fallback;
  if (!response.ok) throw new Error(`取得に失敗しました (HTTP ${response.status})`);
  const encoding = getLegacyTextEncoding(datUrl, response.headers.get("content-type"));
  const expectedByteLength = getExpectedDatBodyByteLength(response);
  const previewHandler = beforeDecode ? undefined : onPreview;
  // 小さなDATでは管理コストが勝るため、非圧縮の大容量DATと確認できた場合に限る。
  const decoder =
    previewHandler && expectedByteLength !== null && expectedByteLength >= DAT_INCREMENTAL_DECODE_MIN_BYTE_LENGTH
      ? createDatTextDecoder(encoding)
      : null;
  const buffer = await readDatResponseBytes(
    response,
    signal,
    createFullDatPreviewObserver(encoding, previewHandler, decoder, expectedByteLength),
  );
  assertCompleteDatBody(response, buffer.byteLength);
  if (beforeDecode) await waitForDatDecode(beforeDecode, signal);
  return {
    mode: "full",
    ...decodeDatBytes(buffer, encoding, false, decoder),
    byteLength: buffer.byteLength,
  };
}

/**
 * 圧縮可能な全文応答の開始を確認してから、大きなRange通信を止める。
 * Content-Lengthが残るidentity応答なら全文側を中断し、元の差分を継続する。
 * @returns 圧縮全文への切替結果。非圧縮・応答開始失敗時はnull。
 */
async function tryCompressedFullDat(
  datUrl: string,
  originalResponse: Response,
  rangeController: AbortController,
  originalBodyByteLength: number | null,
  signal?: AbortSignal,
  onPreview?: FullDatPreviewHandler,
  beforeDecode?: Promise<void>,
): Promise<DatUpdate | null> {
  const controller = new AbortController();
  const probeSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
  try {
    const response = await fetchStreamingResource(
      datUrl,
      FULL_DAT_HEADERS,
      probeSignal,
      DAT_COMPRESSION_PROBE_TIMEOUT_MS,
    );
    const transfer = getDatTransferMetadata(response);
    const originalProgress = getDatTransferProgress(originalResponse);
    const knownNonCompressed =
      transfer !== null && !transfer.fromCache && !["gzip", "br", "zstd"].includes(transfer.contentEncoding);
    const knownLargerBody =
      transfer?.contentLength !== null &&
      transfer?.contentLength !== undefined &&
      originalBodyByteLength !== null &&
      transfer.contentLength + (originalProgress?.receivedByteLength ?? 0) >= originalBodyByteLength;
    traceThreadLayout("dat-compression-probe-result", {
      originalBodyByteLength,
      originalReceivedByteLength: originalProgress?.receivedByteLength ?? null,
      originalComplete: originalProgress?.complete ?? false,
      compressedBodyByteLength: transfer?.contentLength ?? null,
      knownNonCompressed,
      knownLargerBody,
    });
    // 古いネイティブでは透過展開後のヘッダーを使い、対応版ではchunkedのidentityも除外する。
    if (
      !response.ok ||
      originalProgress?.complete ||
      knownNonCompressed ||
      knownLargerBody ||
      (!transfer?.fromCache && getExpectedDatBodyByteLength(response) !== null)
    ) {
      controller.abort();
      return null;
    }
    if (transfer?.fromCache) {
      // 元のidentity応答と大きさが食い違う古いHTTPキャッシュを、差分の代わりに採用しない。
      const full = await readFullDatResponse(datUrl, response, probeSignal, undefined, beforeDecode);
      const originalTotal =
        getTotalByteLength(originalResponse.headers.get("content-range")) ??
        getExpectedDatBodyByteLength(originalResponse);
      if (originalTotal !== null && full.byteLength !== originalTotal) {
        controller.abort();
        return null;
      }
      rangeController.abort();
      return full;
    }
    rangeController.abort();
    return await readFullDatResponse(datUrl, response, probeSignal, onPreview, beforeDecode);
  } catch (reason) {
    controller.abort();
    if (signal?.aborted || rangeController.signal.aborted) throw reason;
    return null;
  }
}

/** 保存済みの番号付きraw本文から末尾レス番号を取得する。 */
function getLastNumberedResponseNumber(datText: string) {
  const text = datText.trimEnd();
  let end = text.length;
  while (end > 0) {
    const start = text.lastIndexOf("\n", end - 1) + 1;
    const separator = text.indexOf("<>", start);
    const fieldEnd = separator >= 0 && separator < end ? separator : end;
    const responseNumber = Number(text.slice(start, fieldEnd));
    if (Number.isSafeInteger(responseNumber) && responseNumber > 0) return responseNumber;
    end = start - 1;
  }
  return 0;
}

/** 上流が異なる文字コードを明示した差分は、古い文字列へ連結せず全文で再判定する。 */
function hasChangedEncoding(response: Response, cached?: EncodingHint): boolean {
  const declared = getDeclaredEncoding(response.headers.get("content-type"));
  return !!cached && cached !== "auto" && !!declared && declared !== cached;
}

/** raw取得CGIのレス番号範囲を使って新着分だけ取得する。 */
async function fetchNumberedDatUpdate(
  datUrl: string,
  cachedByteLength: number,
  cachedDatText: string,
  createUpdateUrl: (url: string, range: string) => string | null,
  signal?: AbortSignal,
  onFullDatPreview?: FullDatPreviewHandler,
  beforeDecode?: Promise<void>,
  cachedEncoding?: EncodingHint,
) {
  const lastResponseNumber = getLastNumberedResponseNumber(cachedDatText);
  if (lastResponseNumber <= 0) return fetchFullDat(datUrl, signal, onFullDatPreview, beforeDecode);
  const updateUrl = createUpdateUrl(datUrl, `${lastResponseNumber + 1}-`);
  if (!updateUrl) return fetchFullDat(datUrl, signal, onFullDatPreview, beforeDecode);

  const response = await fetchResource(
    updateUrl,
    // レス番号で範囲を指定するCGIは、圧縮しても取得位置が変わらない。
    FULL_DAT_HEADERS,
    "no-store",
    signal,
    RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS,
  );
  if (!response.ok) throw new Error(`取得に失敗しました (HTTP ${response.status})`);
  if (hasChangedEncoding(response, cachedEncoding)) {
    await response.body?.cancel().catch(() => undefined);
    return fetchFullDat(datUrl, signal, onFullDatPreview, beforeDecode);
  }
  const buffer = await readResponseBytes(response, signal);
  assertCompleteDatBody(response, buffer.byteLength);
  if (buffer.byteLength === 0) {
    return { mode: "not-modified" as const, datText: "", byteLength: cachedByteLength };
  }
  if (beforeDecode) await waitForDatDecode(beforeDecode, signal);
  const decoded = decodeDatBytes(
    buffer,
    getDeclaredEncoding(response.headers.get("content-type")) ??
      cachedEncoding ??
      getLegacyTextEncoding(updateUrl, null),
    true,
  );
  return {
    mode: "partial" as const,
    encoding: decoded.encoding,
    datText: cachedDatText.endsWith("\n") ? decoded.datText : `\n${decoded.datText}`,
    byteLength: cachedByteLength + buffer.byteLength,
  };
}

/**
 * スレッドURLまたはdat URLからdat本文を取得する。
 * @param url 取得対象のURL。
 * @param signal 画面遷移などで取得を中断するシグナル。
 * @returns 文字コード変換済みのdat本文。
 */
export async function fetchDat(url: string, signal?: AbortSignal) {
  return (await fetchFullDat(toDatUrl(url), signal)).datText;
}

/**
 * 保存済みDATがある場合は、末尾以降だけをHTTP Rangeで取得する。
 * サーバーが差分取得を無視した場合やDATが縮小した場合は全文へフォールバックする。
 * @param url スレッドURLまたはDAT URL。
 * @param cachedByteLength 保存済みDATの元バイト数。
 * @param cachedDatText 保存済みDAT本文。したらばのレス番号差分に使用する。
 * @param signal 画面遷移などで取得を中断するシグナル。
 * @returns 全文、差分、または更新なしを表す取得結果。
 */
async function fetchDatUpdateFromNetwork(
  url: string,
  cachedByteLength: number,
  cachedDatText = "",
  signal?: AbortSignal,
  onFullDatPreview?: FullDatPreviewHandler,
  beforeDecode?: Promise<void>,
  cachedEncoding?: EncodingHint,
): Promise<DatUpdate> {
  const datUrl = toDatUrl(url);
  if (!Number.isSafeInteger(cachedByteLength) || cachedByteLength <= 0) {
    return fetchFullDat(datUrl, signal, onFullDatPreview, beforeDecode);
  }
  if (getShitarabaRawModeUrl(datUrl)) {
    return fetchNumberedDatUpdate(
      datUrl,
      cachedByteLength,
      cachedDatText,
      getShitarabaRawModeUrl,
      signal,
      onFullDatPreview,
      beforeDecode,
      cachedEncoding,
    );
  }
  if (getMachiOfflawUrl(datUrl)) {
    return fetchNumberedDatUpdate(
      datUrl,
      cachedByteLength,
      cachedDatText,
      getMachiOfflawUrl,
      signal,
      onFullDatPreview,
      beforeDecode,
      cachedEncoding,
    );
  }

  const rangeController = new AbortController();
  const rangeSignal = signal ? AbortSignal.any([signal, rangeController.signal]) : rangeController.signal;
  const response = await fetchStreamingResource(
    datUrl,
    { ...DAT_REVALIDATION_HEADERS, Range: `bytes=${cachedByteLength}-` },
    rangeSignal,
    RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS,
  );
  const totalByteLength = getTotalByteLength(response.headers.get("content-range"));

  if ([304, 404, 410, 416].includes(response.status)) rangeController.abort();
  const fallback = await fetchReadCgiFallback(datUrl, response, signal, beforeDecode);
  if (fallback) return fallback;

  if (response.status === 304) {
    return { mode: "not-modified", datText: "", byteLength: cachedByteLength };
  }

  if (response.status === 416) {
    if (totalByteLength === cachedByteLength) {
      return { mode: "not-modified", datText: "", byteLength: cachedByteLength };
    }
    return fetchFullDat(datUrl, signal, onFullDatPreview, beforeDecode);
  }

  if (!response.ok) {
    rangeController.abort();
    throw new Error(`取得に失敗しました (HTTP ${response.status})`);
  }

  if (response.status === 206) {
    const contentEncoding =
      getDatTransferMetadata(response)?.contentEncoding ??
      response.headers.get("content-encoding")?.trim().toLowerCase();
    const validRange = resolvePartialDatByteLength(
      response.headers.get("content-range"),
      cachedByteLength,
      (totalByteLength ?? 0) - cachedByteLength,
    );
    if (
      validRange === null ||
      hasChangedEncoding(response, cachedEncoding) ||
      (contentEncoding && contentEncoding !== "identity")
    ) {
      rangeController.abort();
      return fetchFullDat(datUrl, signal, onFullDatPreview, beforeDecode);
    }
  }

  const shouldTryCompression =
    !getDatTransferMetadata(response)?.fromCache &&
    ((response.status === 206 && shouldRefetchCompressedDat(response.headers.get("content-range"), cachedByteLength)) ||
      (response.status === 200 && (getExpectedDatBodyByteLength(response) ?? 0) >= 128 * 1024));
  const originalBodyByteLength =
    response.status === 206 && totalByteLength !== null
      ? totalByteLength - cachedByteLength
      : getExpectedDatBodyByteLength(response);
  const originalProgress = shouldTryCompression ? getDatTransferProgress(response) : null;
  if (shouldTryCompression && originalProgress?.complete) {
    traceThreadLayout("dat-compression-original-complete", {
      receivedByteLength: originalProgress.receivedByteLength,
    });
  }
  if (shouldTryCompression && !originalProgress?.complete) {
    const full = await tryCompressedFullDat(
      datUrl,
      response,
      rangeController,
      originalBodyByteLength,
      signal,
      onFullDatPreview,
      beforeDecode,
    );
    if (full) return full;
  }

  const fullEncoding = getLegacyTextEncoding(datUrl, response.headers.get("content-type"));
  const buffer = await readDatResponseBytes(
    response,
    signal,
    response.status === 206 || beforeDecode
      ? undefined
      : createFullDatPreviewObserver(fullEncoding, onFullDatPreview, null, getExpectedDatBodyByteLength(response)),
  );
  if (beforeDecode) await waitForDatDecode(beforeDecode, signal);
  if (response.status !== 206) {
    assertCompleteDatBody(response, buffer.byteLength);
    return { mode: "full", ...decodeDatBytes(buffer, fullEncoding, false), byteLength: buffer.byteLength };
  }

  const nextByteLength = resolvePartialDatByteLength(
    response.headers.get("content-range"),
    cachedByteLength,
    buffer.byteLength,
  );
  if (nextByteLength === null) {
    return fetchFullDat(datUrl, signal, onFullDatPreview, beforeDecode);
  }

  return {
    mode: "partial",
    ...decodeDatBytes(
      buffer,
      getDeclaredEncoding(response.headers.get("content-type")) ?? cachedEncoding ?? fullEncoding,
      true,
    ),
    byteLength: nextByteLength,
  };
}

/**
 * 保存済みDATがある場合は末尾差分を、キャッシュなしの場合は全文を返す。
 * @param url スレッドURLまたはDAT URL。
 * @param cachedByteLength 保存済みDATの元バイト数。
 * @param cachedDatText 保存済みDAT本文。
 * @param signal 画面遷移などで取得を中断するシグナル。
 * @param onFullDatPreview 全文取得中に段階表示用の先頭レスが揃った時点の通知。
 * @param beforeDecode 初期描画へ制御を返す待機。通信は並行し、変換だけを待つ。指定時は先行表示通知を省く。
 * @returns 全文、差分、または更新なしを表す取得結果。
 */
export function fetchDatUpdate(
  url: string,
  cachedByteLength: number,
  cachedDatText = "",
  signal?: AbortSignal,
  onFullDatPreview?: FullDatPreviewHandler,
  beforeDecode?: Promise<void>,
  cachedEncoding?: EncodingHint,
): Promise<DatUpdate> {
  return fetchDatUpdateFromNetwork(
    url,
    cachedByteLength,
    cachedDatText,
    signal,
    onFullDatPreview,
    beforeDecode,
    cachedEncoding,
  );
}
