/** HTTP取得と掲示板本文のUTF-8・旧来文字コード変換を共通化する。 */
import { Buffer } from "buffer";
import { fetch as expoFetch } from "expo/fetch";
import { requireOptionalNativeModule } from "expo-modules-core";
import iconv from "iconv-lite";
import { Platform } from "react-native";
import { readResponseBytes } from "@/functions/common/readResponseBytes";
import { RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS, waitForResponse } from "@/functions/common/waitForResponse";
import { DatTextDecoder, type DecodedDatChunk } from "@/functions/dat/datTextDecoder";
import { readDatTransferMetadata } from "@/functions/dat/datTransferMetadata";
import { rememberBoardPostEncoding } from "../board/boardPostEncoding.ts";
import {
  type BoardEncoding,
  canRememberEncoding,
  type EncodingHint,
  getDeclaredEncoding,
  hasJisDesignation,
  hasUtf8Bom,
} from "./boardEncoding.ts";
import { decodeIso2022Jp } from "./iso2022jp.ts";

const USER_AGENT = "Monazilla/1.00 (OleBoardBrowser/1.0)";
const INVALID_CP932_PLACEHOLDER_BYTE = 0xfc;
const PROFILE_DAT_CODEC = typeof process !== "undefined" && process.env.EXPO_PUBLIC_DAT_CODEC_PROFILE === "1";

type LegacyEncoding = "Shift_JIS" | "EUC-JP";

type LegacyTextDecoderModule = {
  datTransferMetadataToken?: string;
  getDatTransferProgress?: (id: string) => { receivedByteLength: number; complete: boolean } | null;
  decode: (value: Uint8Array, legacyEncoding: LegacyEncoding) => string;
  decodeWithMetrics?: (
    value: Uint8Array,
    legacyEncoding: LegacyEncoding,
  ) => {
    text: string;
    utf8: boolean;
    nativeDecodeDurationMs: number;
    nativeUtf8DurationMs: number;
    nativeLegacyDurationMs: number;
  };
  decodeDatChunk?: (
    value: Uint8Array,
    legacyEncoding: LegacyEncoding,
    forceLegacy: boolean,
    firstChunk: boolean,
  ) => DecodedDatChunk;
};

const legacyTextDecoder =
  Platform.OS === "android" ? requireOptionalNativeModule<LegacyTextDecoderModule>("LegacyTextDecoder") : null;

/** 対応するAndroid通信経路で得た、透過展開前のDAT圧縮方式と転送サイズを返す。 */
export function getDatTransferMetadata(response: Response) {
  return readDatTransferMetadata(response.headers, legacyTextDecoder?.datTransferMetadataToken);
}

/** 対応するAndroid通信の受信済みサイズを取得し、完了済み差分の追加取得を避ける。 */
export function getDatTransferProgress(response: Response) {
  const metadata = getDatTransferMetadata(response);
  if (!metadata || metadata.fromCache || !legacyTextDecoder?.getDatTransferProgress) return null;
  const id = response.headers.get("x-ole-dat-transfer-id");
  if (!id) return null;
  const progress = legacyTextDecoder.getDatTransferProgress(id);
  return progress && Number.isSafeInteger(progress.receivedByteLength) && progress.receivedByteLength >= 0
    ? progress
    : null;
}

/**
 * 一部の掲示板が絵文字付近へ出力する未割り当てのFC FCを除去する。
 * CP932では文字へ復元できず置換文字2個になるため、有効な文字のバイト列だけを残す。
 */
function stripInvalidCp932PlaceholderPairs(buffer: Buffer) {
  let pairIndex = -1;
  for (let index = 0; index < buffer.length - 1; index += 1) {
    if (buffer[index] === INVALID_CP932_PLACEHOLDER_BYTE && buffer[index + 1] === INVALID_CP932_PLACEHOLDER_BYTE) {
      pairIndex = index;
      break;
    }
  }
  if (pairIndex < 0) return buffer;

  const sanitized = Buffer.allocUnsafe(buffer.length);
  let writeIndex = 0;
  for (let readIndex = 0; readIndex < buffer.length; readIndex += 1) {
    if (
      buffer[readIndex] === INVALID_CP932_PLACEHOLDER_BYTE &&
      buffer[readIndex + 1] === INVALID_CP932_PLACEHOLDER_BYTE
    ) {
      readIndex += 1;
      continue;
    }
    const lead = buffer[readIndex];
    const trail = buffer[readIndex + 1];
    sanitized[writeIndex++] = lead;
    // 正常な2バイト文字の末尾FCと、次の文字の先頭FCを削除対象にしない。
    if (
      ((lead >= 0x81 && lead <= 0x9f) || (lead >= 0xe0 && lead <= 0xfc)) &&
      trail >= 0x40 &&
      trail <= 0xfc &&
      trail !== 0x7f
    ) {
      sanitized[writeIndex++] = trail;
      readIndex += 1;
    }
  }
  return sanitized.subarray(0, writeIndex);
}

/**
 * Webでは同一オリジンproxyへ変換してHTTPリソースを取得する。
 * @param url 取得対象のHTTPまたはHTTPS URL。
 * @param headers 追加するリクエストヘッダー。
 * @param cache HTTPキャッシュの利用方針。
 * @param signal 画面遷移などで取得を中断するシグナル。
 * @param responseTimeoutMs 応答ヘッダーの到着を待つ最大無通信時間。既定は60秒。
 * @returns 未加工のFetchレスポンス。
 */
export function fetchResource(
  url: string,
  headers?: HeadersInit,
  cache: RequestCache = "default",
  signal?: AbortSignal,
  responseTimeoutMs = RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS,
) {
  const requestUrl = Platform.OS === "web" ? `/proxy?url=${encodeURIComponent(url)}` : url;
  const createRequest = (requestSignal?: AbortSignal) =>
    fetch(requestUrl, { cache, headers: { "User-Agent": USER_AGENT, ...headers }, signal: requestSignal });
  return waitForResponse(createRequest, signal, responseTimeoutMs);
}

/**
 * ネイティブでは受信途中の本文を読めるExpo FetchでHTTPリソースを取得する。
 * WebではCORS回避を含む従来の取得経路を維持する。
 *
 * @param url 取得対象のHTTPまたはHTTPS URL。
 * @param headers 追加するリクエストヘッダー。
 * @param signal 画面遷移などで取得を中断するシグナル。
 * @param responseTimeoutMs 応答ヘッダーの到着を待つ最大無通信時間。
 * @returns 本文をReadableStreamとして読み取れるFetchレスポンス。
 */
export function fetchStreamingResource(
  url: string,
  headers?: HeadersInit,
  signal?: AbortSignal,
  responseTimeoutMs = RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS,
) {
  if (Platform.OS === "web") return fetchResource(url, headers, "no-store", signal, responseTimeoutMs);
  return waitForResponse(
    (requestSignal) =>
      expoFetch(url, {
        headers: { "User-Agent": USER_AGENT, ...headers },
        signal: requestSignal,
      }),
    signal,
    responseTimeoutMs,
  );
}

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/** BOM除去後のUTF-8を復号する。途中行の先頭にあるU+FEFFは本文として残す。 */
function decodeUtf8Body(body: Uint8Array): string {
  // BOMは既に1つ除去済み。不正列だけは従来のBufferの置換規則で復号する。
  if (legacyTextDecoder?.decodeDatChunk && body.byteLength >= 4096) {
    const decoded = legacyTextDecoder.decodeDatChunk(body, "Shift_JIS", false, false);
    if (decoded.utf8) return decoded.text;
  }
  if (Platform.OS === "web") {
    try {
      return strictUtf8.decode(body);
    } catch {
      // 明示UTF-8の不正列には従来のBufferの置換規則を使う。
    }
  }
  return Buffer.from(body.buffer, body.byteOffset, body.byteLength).toString("utf8");
}

/** 本文と判定した文字コードを一緒に返し、板設定やDAT差分のための再走査を省く。 */
export function decodeBoardText(bytes: Uint8Array, hint: EncodingHint): { text: string; encoding: BoardEncoding } {
  const hasBom = hasUtf8Bom(bytes);
  if (hasBom || hint === "UTF-8") {
    const body = hasBom ? bytes.subarray(3) : bytes;
    return { text: decodeUtf8Body(body), encoding: "UTF-8" };
  }
  if (hint === "ISO-2022-JP" || (hint === "auto" && hasJisDesignation(bytes)))
    return { text: decodeIso2022Jp(bytes), encoding: "ISO-2022-JP" };
  const legacyEncoding = hint === "auto" ? "Shift_JIS" : hint;
  if (hint === "auto" && PROFILE_DAT_CODEC && legacyTextDecoder?.decodeWithMetrics) {
    const startedAt = performance.now();
    const decoded = legacyTextDecoder.decodeWithMetrics(bytes, legacyEncoding);
    console.info(
      `[DAT_CODEC_PROFILE] ${JSON.stringify({
        byteLength: bytes.byteLength,
        utf8: decoded.utf8,
        nativeDecodeDurationMs: decoded.nativeDecodeDurationMs,
        nativeUtf8DurationMs: decoded.nativeUtf8DurationMs,
        nativeLegacyDurationMs: decoded.nativeLegacyDurationMs,
        totalDurationMs: performance.now() - startedAt,
      })}`,
    );
    return { text: decoded.text, encoding: decoded.utf8 ? "UTF-8" : legacyEncoding };
  }
  if (legacyTextDecoder?.decodeDatChunk) {
    const decoded = legacyTextDecoder.decodeDatChunk(bytes, legacyEncoding, hint !== "auto", true);
    return { text: decoded.text, encoding: decoded.utf8 ? "UTF-8" : legacyEncoding };
  }
  if (hint === "auto") {
    try {
      return { text: strictUtf8.decode(bytes), encoding: "UTF-8" };
    } catch {
      // UTF-8として不正な場合だけ旧来文字コードで変換する。
    }
  }
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const text = iconv.decode(
    legacyEncoding === "Shift_JIS" ? stripInvalidCp932PlaceholderPairs(buffer) : buffer,
    legacyEncoding,
  );
  return { text, encoding: legacyEncoding };
}

/** 指定したバイト範囲を復号し、表示用の本文だけを返す。 */
export function decodeTextBuffer(value: ArrayBuffer | Uint8Array, hint: EncodingHint = "auto") {
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  if (hint === "auto" && legacyTextDecoder && !PROFILE_DAT_CODEC && !hasUtf8Bom(bytes)) {
    // 表示だけに使う板設定などは、文字列だけをネイティブから受け取る。
    return hasJisDesignation(bytes) ? decodeIso2022Jp(bytes) : legacyTextDecoder.decode(bytes, "Shift_JIS");
  }
  return decodeBoardText(bytes, hint).text;
}

/** 対応するAndroidモジュールがある場合だけ、DAT応答の差分デコーダーを作る。 */
export function createDatTextDecoder(hint: EncodingHint): DatTextDecoder | null {
  if (hint === "UTF-8" && legacyTextDecoder?.decodeDatChunk) {
    return new DatTextDecoder((bytes, _forceLegacy, firstChunk) => ({
      text: decodeUtf8Body(firstChunk && hasUtf8Bom(bytes) ? bytes.subarray(3) : bytes),
      utf8: true,
    }));
  }
  // EUC-JPの不正な3バイト列はLFをまたいで置換される場合があり、全文変換を維持する。
  if (hint !== "Shift_JIS" && hint !== "auto") return null;
  const decodeChunk = legacyTextDecoder?.decodeDatChunk;
  if (!decodeChunk) return null;
  return new DatTextDecoder(
    (bytes, forceLegacy, firstChunk) =>
      decodeChunk(bytes, "Shift_JIS", hint === "Shift_JIS" || forceLegacy, firstChunk),
    (bytes) => decodeBoardText(bytes, hint),
    hint === "auto",
  );
}

/**
 * 上流のcharsetと既知の板仕様から、復号時の指定または自動判定を返す。
 * @param url 取得元URL。
 * @param contentType 応答のContent-Type。
 * @returns 使用する文字コードまたは自動判定。
 */
export function getLegacyTextEncoding(url: string, contentType: string | null): EncodingHint {
  const declared = getDeclaredEncoding(contentType);
  if (declared) return declared;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    if (hostname === "jbbs.shitaraba.net" || hostname === "jbbs.livedoor.jp") return "EUC-JP";
  } catch {
    // URLを解釈できない場合も、本文のBOMとバイト列を使って判定する。
  }
  return "auto";
}

/**
 * URLから掲示板の本文を取得し、板の文字コードで復号する。
 * WebではCORS回避用の同一オリジンproxyを経由する。
 * @param url 取得対象のHTTPまたはHTTPS URL。
 * @param signal 画面遷移などで取得を中断するシグナル。
 * @returns デコード済みの本文。
 * @throws HTTPエラーまたは通信エラーが発生した場合。
 */
export async function fetchText(url: string, signal?: AbortSignal) {
  const response = await fetchResource(url, undefined, "default", signal);

  if (!response.ok) {
    throw new Error(`取得に失敗しました (HTTP ${response.status})`);
  }

  const bytes = await readResponseBytes(response, signal);
  const hint = getLegacyTextEncoding(url, response.headers.get("content-type"));
  if (/\/subject\.txt(?:$|[?#])/i.test(url)) {
    const { text, encoding } = decodeBoardText(bytes, hint);
    if (canRememberEncoding(bytes, hint, encoding, text)) rememberBoardPostEncoding(url, encoding);
    return text;
  }
  return decodeTextBuffer(bytes, hint);
}
