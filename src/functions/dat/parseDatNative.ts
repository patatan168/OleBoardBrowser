/** nativeのDAT解析を中断可能な要求で実行し、表示に必要な情報をJSへ復元する。 */
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import {
  createResponseHeaderLayoutHint,
  INITIAL_LAYOUT_HINT_SCHEMA_VERSION,
  isResponseHeaderLayoutHint,
  type ResponseHeaderLayoutHint,
  reuseResponseHeaderLayoutHint,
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

type ParseNativeDat = (datText: string, startingIndex: number, requestId: string) => Promise<string>;
type NativeDatBody =
  string | [start: number, end: number] | [start: number, end: number, prefix: string, suffix: string];

type NativeDatParserModule = {
  beginDatParse: (requestId: string) => void;
  cancelDatParse: (requestId: string) => void;
  finishDatParse: (requestId: string) => void;
  parseDat: ParseNativeDat;
  parseDatWithBodySources?: ParseNativeDat;
};

type NativeDatRow = [
  index: number,
  name: string,
  mail: string,
  date: string,
  id: string,
  secondaryId: string,
  body: NativeDatBody,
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

/** 短文では参照配列の復元費が転送削減分を上回るため、先頭約16行の密度で切り替える。 */
function prefersBodySources(datText: string): boolean {
  const sampleRows = 16;
  const sampleLength = sampleRows * 192;
  if (datText.length < sampleLength) return false;
  const sample = datText.slice(0, sampleLength);
  let offset = 0;
  for (let row = 0; row < sampleRows; row++) {
    const newline = sample.indexOf("\n", offset);
    if (newline < 0) return true;
    offset = newline + 1;
  }
  return false;
}

/** 原文のUTF-16区間に整形済みの前後を戻す。壊れた参照は全文のJS解析へ戻す。 */
function restoreNativeBody(value: NativeDatBody, datText: string): string {
  if (typeof value === "string") return value;
  const [start, end, prefix, suffix] = value;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > datText.length ||
    (value.length !== 2 && (value.length !== 4 || typeof prefix !== "string" || typeof suffix !== "string"))
  ) {
    throw new Error("DAT本文の参照範囲が不正です");
  }
  const text = datText.slice(start, end);
  return value.length === 2 ? text : value[2] + text + value[3];
}

/** native固定順配列を、表示側が共有するレス型へ復元する。 */
function restoreNativeDatRow(
  row: NativeDatRow,
  datText: string,
  acceptsInitialLayoutHints: boolean,
  knownImages: Set<string>,
  previousHint?: ResponseHeaderLayoutHint,
): typeParseDat {
  const [
    index,
    name,
    mail,
    date,
    id,
    secondaryId,
    bodySource,
    bodyHasUrlScheme,
    bodyLayoutHint,
    hash,
    wacchoi,
    donguri,
    nativeHeaderLayoutHint,
    bodyUrlRanges,
    nameIndexName,
  ] = row;
  const body = restoreNativeBody(bodySource, datText);
  const headerLayoutHint =
    acceptsInitialLayoutHints && isResponseHeaderLayoutHint(nativeHeaderLayoutHint)
      ? nativeHeaderLayoutHint
      : createResponseHeaderLayoutHint({ index, name, donguri, wacchoi, secondaryId, date, id });
  const hasUrlCandidate = bodyHasUrlScheme || containsSchemeLessHttpUrl(body);
  const rangedMediaSummary =
    bodyHasUrlScheme && acceptsInitialLayoutHints && Array.isArray(bodyUrlRanges)
      ? summarizeMediaLinksFromRanges(body, bodyUrlRanges, knownImages)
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
    headerLayoutHint: reuseResponseHeaderLayoutHint(headerLayoutHint, previousHint),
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
    const serialized =
      nativeDatParser.parseDatWithBodySources && prefersBodySources(datText)
        ? await nativeDatParser.parseDatWithBodySources(datText, startingIndex, requestId)
        : await nativeDatParser.parseDat(datText, startingIndex, requestId);
    const nativeResultReceivedAt = performance.now();
    throwIfDatParseAborted(signal);
    const parsed = JSON.parse(serialized) as NativeDatEnvelope;
    const jsonParsedAt = performance.now();
    throwIfDatParseAborted(signal);
    const acceptsInitialLayoutHints = parsed.initialLayoutHintSchemaVersion === INITIAL_LAYOUT_HINT_SCHEMA_VERSION;
    const knownImages = new Set<string>();
    const posts: typeParseDat[] = [];
    let batchStartedAt = jsonParsedAt;
    for (const row of parsed.posts) {
      const post = restoreNativeDatRow(
        row,
        datText,
        acceptsInitialLayoutHints,
        knownImages,
        posts[posts.length - 1]?.headerLayoutHint,
      );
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
