/** nativeのDAT解析を中断可能な要求で実行し、表示に必要な情報をJSへ復元する。 */
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import {
  createResponseHeaderLayoutHint,
  INITIAL_LAYOUT_HINT_SCHEMA_VERSION,
  isResponseHeaderLayoutHint,
  type ResponseHeaderLayoutHint,
} from "@/functions/common/responseTextMetrics";
import { createDatParseAbortError, throwIfDatParseAborted } from "@/functions/dat/datParseCancellation";
import { initializeDatPostMetadata, type typeParseDat } from "@/functions/dat/parseDat";
import { yieldDatNativeControl } from "@/functions/dat/yieldDatNativeControl";
import {
  createMediaLayoutHint,
  MEDIA_LAYOUT_NONE,
  summarizeMediaLinks,
  summarizeMediaLinksFromRanges,
} from "@/functions/media/mediaUrl";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { containsSchemeLessHttpUrl } from "@/functions/url/httpUrl";

type NativeDatParserModule = {
  beginDatParse: (requestId: string) => void;
  cancelDatParse: (requestId: string) => void;
  finishDatParse: (requestId: string) => void;
  parseDat: (datText: string, startingIndex: number, requestId: string) => Promise<string>;
};

type NativeDatRow = [
  index: number,
  name: string,
  mail: string,
  date: string,
  id: string,
  secondaryId: string,
  body: string,
  bodyHasUrlScheme: boolean,
  bodyLayoutHint: number | number[],
  hash: string,
  wacchoi: string,
  donguri: string,
  headerLayoutHint?: ResponseHeaderLayoutHint,
  bodyUrlRanges?: number[],
  nameIndexName?: string | null,
];

type NativeDatEnvelope = {
  posts: NativeDatRow[];
  initialLayoutHintSchemaVersion?: number;
  nativeDurationMs: number;
  nativeParseDurationMs: number;
  nativeJsonDurationMs: number;
};

export type NativeDatParseResult = {
  posts: typeParseDat[];
  nativeDurationMs: number;
  nativeParseDurationMs: number;
  nativeJsonDurationMs: number;
};

const nativeDatParser =
  Platform.OS === "android" ? requireOptionalNativeModule<NativeDatParserModule>("LegacyTextDecoder") : null;
let nativeDatParseRequestSequence = 0;
const NATIVE_DAT_RESTORE_BUDGET_MS = 4;
const NATIVE_DAT_RESTORE_CLOCK_INTERVAL = 16;

/** native固定順配列を、表示側が共有するレス型へ復元する。 */
function restoreNativeDatRow(row: NativeDatRow, acceptsInitialLayoutHints: boolean): typeParseDat {
  const [
    index,
    name,
    mail,
    date,
    id,
    secondaryId,
    body,
    bodyHasUrlScheme,
    bodyLayoutHint,
    hash,
    wacchoi,
    donguri,
    nativeHeaderLayoutHint,
    bodyUrlRanges,
    nameIndexName,
  ] = row;
  const headerLayoutHint =
    acceptsInitialLayoutHints && isResponseHeaderLayoutHint(nativeHeaderLayoutHint)
      ? nativeHeaderLayoutHint
      : createResponseHeaderLayoutHint({ index, name, donguri, wacchoi, secondaryId, date, id });
  const hasUrlCandidate = bodyHasUrlScheme || containsSchemeLessHttpUrl(body);
  const rangedMediaSummary =
    bodyHasUrlScheme && acceptsInitialLayoutHints && Array.isArray(bodyUrlRanges)
      ? summarizeMediaLinksFromRanges(body, bodyUrlRanges)
      : null;
  const post: typeParseDat = {
    index,
    name,
    mail,
    date,
    id,
    secondaryId,
    body,
    bodyHasUrlScheme: hasUrlCandidate,
    bodyLayoutHint,
    headerLayoutHint,
    mediaLayoutHint: hasUrlCandidate
      ? createMediaLayoutHint(rangedMediaSummary ?? summarizeMediaLinks(body))
      : MEDIA_LAYOUT_NONE,
    hash,
    wacchoi,
    donguri,
  };
  if (typeof nameIndexName === "string") post.nameIndexName = nameIndexName;
  return post;
}

/**
 * 通常DAT・したらばraw・まちBBS offlawをAndroidのバックグラウンドスレッドで解析する。
 * @param datText デコード済みのDAT本文。
 * @param startingIndex 差分解析時の既存レス数。
 * @param signal 画面遷移や検索終了時にnative解析とJS復元を中断するSignal。
 * @param includeExpensiveMetadata 先頭を表示済みなら、復元の時間制限内で返信情報も集計する。
 * @returns Androidでは解析結果、ネイティブモジュールのない環境ではnull。
 */
export async function parseDatNative(
  datText: string,
  startingIndex = 0,
  signal?: AbortSignal,
  includeExpensiveMetadata = false,
): Promise<NativeDatParseResult | null> {
  if (!nativeDatParser) return null;
  throwIfDatParseAborted(signal);
  nativeDatParseRequestSequence += 1;
  const requestId = `dat-parse-${Date.now()}-${nativeDatParseRequestSequence}`;
  nativeDatParser.beginDatParse(requestId);
  const handleAbort = () => nativeDatParser.cancelDatParse(requestId);
  signal?.addEventListener("abort", handleAbort, { once: true });
  if (signal?.aborted) handleAbort();
  try {
    const startedAt = performance.now();
    const serialized = await nativeDatParser.parseDat(datText, startingIndex, requestId);
    const nativeResultReceivedAt = performance.now();
    throwIfDatParseAborted(signal);
    const parsed = JSON.parse(serialized) as NativeDatEnvelope;
    const jsonParsedAt = performance.now();
    throwIfDatParseAborted(signal);
    const acceptsInitialLayoutHints = parsed.initialLayoutHintSchemaVersion === INITIAL_LAYOUT_HINT_SCHEMA_VERSION;
    const posts: typeParseDat[] = [];
    let batchStartedAt = jsonParsedAt;
    for (const row of parsed.posts) {
      const post = restoreNativeDatRow(row, acceptsInitialLayoutHints);
      posts.push(includeExpensiveMetadata ? initializeDatPostMetadata(post) : post);
      if (
        posts.length < parsed.posts.length &&
        posts.length % NATIVE_DAT_RESTORE_CLOCK_INTERVAL === 0 &&
        performance.now() - batchStartedAt >= NATIVE_DAT_RESTORE_BUDGET_MS
      ) {
        // URLの多いDATでも、後続行の復元が初期セルの描画や画面遷移を占有しないようにする。
        await yieldDatNativeControl();
        throwIfDatParseAborted(signal);
        batchStartedAt = performance.now();
      }
    }
    traceThreadLayout("dat-native-restore-complete", {
      nativeAwaitDurationMs: nativeResultReceivedAt - startedAt,
      jsonParseDurationMs: jsonParsedAt - nativeResultReceivedAt,
      rowRestoreDurationMs: performance.now() - jsonParsedAt,
      nativeDurationMs: parsed.nativeDurationMs,
      responseCount: posts.length,
    });
    throwIfDatParseAborted(signal);
    return {
      nativeDurationMs: parsed.nativeDurationMs,
      nativeParseDurationMs: parsed.nativeParseDurationMs,
      nativeJsonDurationMs: parsed.nativeJsonDurationMs,
      posts,
    };
  } catch (_reason) {
    if (signal?.aborted) throw createDatParseAbortError(signal);
    return null;
  } finally {
    signal?.removeEventListener("abort", handleAbort);
    nativeDatParser.finishDatParse(requestId);
  }
}
