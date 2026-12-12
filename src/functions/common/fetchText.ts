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
    sanitized[writeIndex] = buffer[readIndex];
    writeIndex += 1;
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

/**
 * UTF-8または指定した旧来文字コードのバイト列をJavaScript文字列へ変換する。
 * @param value デコード対象のバイト列。
 * @returns デコード済みの文字列。
 */
export function decodeTextBuffer(value: ArrayBuffer | Uint8Array, legacyEncoding: LegacyEncoding = "Shift_JIS") {
  const bytes = value instanceof ArrayBuffer ? new Uint8Array(value) : value;
  if (PROFILE_DAT_CODEC && legacyTextDecoder?.decodeWithMetrics) {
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
    return decoded.text;
  }
  if (legacyTextDecoder) return legacyTextDecoder.decode(bytes, legacyEncoding);
  // BOM付きの応答は、不正なUTF-8を置換して送信元の指定を優先する。
  const hasUtf8Bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    return new TextDecoder("utf-8", { fatal: !hasUtf8Bom }).decode(bytes);
  } catch {
    const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return iconv.decode(
      legacyEncoding === "Shift_JIS" ? stripInvalidCp932PlaceholderPairs(buffer) : buffer,
      legacyEncoding,
    );
  }
}

/** 対応するAndroidモジュールがある場合だけ、Shift_JIS DAT応答の差分デコーダーを作る。 */
export function createDatTextDecoder(legacyEncoding: LegacyEncoding): DatTextDecoder | null {
  // EUC-JPの不正な3バイト列はLFをまたいで置換される場合があり、全文変換を維持する。
  if (legacyEncoding !== "Shift_JIS") return null;
  const decodeChunk = legacyTextDecoder?.decodeDatChunk;
  if (!decodeChunk) return null;
  return new DatTextDecoder((bytes, forceLegacy, firstChunk) =>
    decodeChunk(bytes, legacyEncoding, forceLegacy, firstChunk),
  );
}

/**
 * URLとContent-TypeからUTF-8でない掲示板テキストの文字コードを判定する。
 * @param url 取得元URL。
 * @param contentType 応答のContent-Type。
 * @returns デコードに使う旧来文字コード。
 */
export function getLegacyTextEncoding(url: string, contentType: string | null): LegacyEncoding {
  if (/charset\s*=\s*["']?euc-?jp/i.test(contentType ?? "")) return "EUC-JP";
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    if (hostname === "jbbs.shitaraba.net" || hostname === "jbbs.livedoor.jp") return "EUC-JP";
  } catch {
    // URLを解釈できない場合は従来どおりShift_JISとして扱う。
  }
  return "Shift_JIS";
}

/**
 * URLから本文を取得し、UTF-8、Shift_JIS、またはEUC-JPとしてデコードする。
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

  return decodeTextBuffer(
    await readResponseBytes(response, signal),
    getLegacyTextEncoding(url, response.headers.get("content-type")),
  );
}
