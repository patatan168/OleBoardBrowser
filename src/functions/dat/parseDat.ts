/** DAT各形式を解析し、本文・識別子・URL候補と初期レイアウト情報へ変換する。 */
import { decodeHtmlEntities } from "@/functions/common/decodeHtmlEntities";
import { getThreadResponseFingerprint } from "@/functions/common/getThreadResponseHash";
import { mapSelectedArrayItemsInBatches } from "@/functions/common/mapArrayInBatches";
import {
  createResponseHeaderLayoutHint,
  type ResponseBodyLayoutHint,
  type ResponseHeaderLayoutHint,
  reuseResponseHeaderLayoutHint,
} from "@/functions/common/responseTextMetrics";
import { isNumberedResponseField, splitStandardDatLine } from "@/functions/dat/datLineFields";
import { throwIfDatParseAborted, yieldDatParseControl } from "@/functions/dat/datParseCancellation";
import { formatDatBody } from "@/functions/dat/formatDatBody";
import { parseMachiOfflawLine } from "@/functions/dat/machiOfflaw";
import { splitDatNameIdentities } from "@/functions/dat/nameFieldIdentity";
import { parseShitarabaRawLine } from "@/functions/dat/shitarabaRaw";
import {
  createMediaLayoutHint,
  extractMediaLinks,
  hasNegativeMediaWarning,
  MEDIA_LAYOUT_NONE,
  type MediaLayoutHint,
  summarizeMediaLinks,
} from "@/functions/media/mediaUrl";
import { extractResponseAnchorTargets, mayHaveMultipleAnchorTargets } from "@/functions/thread/responseAnchor";
import { containsSchemeLessHttpUrl } from "@/functions/url/httpUrl";
import { removeDateMilliseconds } from "../common/removeDateMilliseconds";

export type typeParseDat = {
  index: number;
  name: string;
  mail: string;
  body: string;
  date: string;
  id: string;
  secondaryId: string;
  hash: string;
  wacchoi: string;
  donguri: string;
  /** サーバーが名前欄へ付与した回線表示を除いた、名前ポップアップの索引値。 */
  nameIndexName?: string;
  /** スキーム省略を含むURL候補の有無。falseならメディアの再走査を省く。 */
  bodyHasUrlScheme?: boolean;
  /** ハッシュ走査時に集計した、初期高さ算出用の明示改行ごとの文字幅。 */
  bodyLayoutHint?: ResponseBodyLayoutHint;
  /** DAT解析時に集計した、初期ヘッダー高へ使う各欄の文字幅。 */
  headerLayoutHint?: ResponseHeaderLayoutHint;
  /** DAT解析時に確定した、初期高さへ予約するメディア種別。 */
  mediaLayoutHint?: MediaLayoutHint;
  /** 本文を再走査せず安価モデルを作るための解析結果。nullは安価なし、undefinedは補完前。 */
  anchorTargets?: readonly number[] | null;
  /** 注意画像集計用の参照先。nullは注意語なし、undefinedは補完前または旧キャッシュ。 */
  negativeWarningTargets?: readonly number[] | null;
};

export type DatResponseSearchFields = Pick<
  typeParseDat,
  "index" | "body" | "name" | "date" | "id" | "secondaryId" | "wacchoi" | "donguri"
>;

export type DatSearchIdentity = Pick<DatResponseSearchFields, "name" | "id" | "secondaryId" | "wacchoi">;

type DatParseControl = {
  /** 画面遷移や検索終了時に、残りの解析を中断するSignal。 */
  signal?: AbortSignal;
  /** 中断可能な解析で、イベントループへ制御を返すレス数。 */
  yieldEveryResponses?: number;
  /** バッチ間に制御を返す処理。省略時は実行環境に応じた既定の待機を使う。 */
  yieldControl?: () => Promise<void>;
};

export type ParseDatOptions = DatParseControl & {
  /** 初期表示を優先し、アンカーと注意画像の解析を後段へ回す場合はfalse。 */
  includeExpensiveMetadata?: boolean;
  /** スレッド初期表示で使うヘッダー・メディア高さヒントを同時に集計する。 */
  includeInitialLayoutHints?: boolean;
};

type DatSearchOptions = DatParseControl & {
  /** 一致レスの収集上限。到達後の行は解析しない。 */
  maxResults: number;
  /** 整形後にも一致し得ない行だけを、レス番号に数えた上で除外する。 */
  mayMatchLine?: (line: string) => boolean;
  /** 本文検索では名前と識別子を読む前に呼ぶ。 */
  selectBody?: (body: string) => boolean;
  /** 名前・識別子だけの条件を、本文の整形前に評価する。 */
  selectIdentity?: (identity: DatSearchIdentity) => boolean;
  /** 全欄を参照する条件に使用する。 */
  selectResponse?: (response: DatResponseSearchFields) => boolean;
};

const METADATA_ENRICHMENT_BATCH_SIZE = 64;
// 旧キャッシュの配列と区別する。現在の解析で得た非空の配列は途中で打ち切られていない。
const completeAnchorTargets = new WeakSet<readonly number[]>();
const DEFAULT_PARSE_YIELD_RESPONSE_COUNT = 128;

/** 1レス分のアンカーと注意画像情報を本文から補完する。 */
function enrichPostMetadata(post: typeParseDat): typeParseDat {
  if (post.anchorTargets !== undefined && post.negativeWarningTargets !== undefined) return post;

  return initializeDatPostMetadata({ ...post });
}

/** 未公開の新規レスに安価と注意画像の対象を設定する。共有済みのレスは複製して渡す。 */
export function initializeDatPostMetadata(post: typeParseDat, targetLimit?: number): typeParseDat {
  const anchorTargets = extractResponseAnchorTargets(post.body, targetLimit);
  if (anchorTargets.length && targetLimit === undefined) completeAnchorTargets.add(anchorTargets);
  const negativeWarningTargets = hasNegativeMediaWarning(post.body)
    ? [...new Set([...anchorTargets, ...(extractMediaLinks(post.body).length > 0 ? [post.index] : [])])]
    : null;

  post.anchorTargets = anchorTargets.length > 0 ? anchorTargets : null;
  post.negativeWarningTargets = negativeWarningTargets;
  return post;
}

/** 保存済みDATを変更せず、複数の返信先を持ち得るレスだけを現在の上限で読み直す。 */
export function applyAnchorTargetLimit(posts: typeParseDat[], targetLimit: number): typeParseDat[] {
  let result: typeParseDat[] | undefined;
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i];
    const targets = post.anchorTargets;
    if (targets === undefined) continue;
    if (targets && (targetLimit === 0 || targets.length <= targetLimit) && completeAnchorTargets.has(targets)) continue;
    if (!mayHaveMultipleAnchorTargets(post.body)) continue;
    result ??= posts.slice();
    result[i] = initializeDatPostMetadata({ ...post }, targetLimit);
  }
  return result ?? posts;
}

/**
 * 軽量DAT解析で省略したアンカーと注意画像情報を補完する。
 * @param posts 解析済みのレス一覧。
 * @returns 補完が不要なら同じ配列、必要なら補完済みの新しい配列。
 */
export function enrichParsedDatMetadata(posts: typeParseDat[]): typeParseDat[] {
  if (posts.every((post) => post.anchorTargets !== undefined && post.negativeWarningTargets !== undefined)) {
    return posts;
  }
  return posts.map(enrichPostMetadata);
}

/**
 * 軽量DAT解析で省略したメタデータを小分けに補完し、長時間のJSスレッド占有を避ける。
 * @param posts 解析済みのレス一覧。
 * @param shouldContinue 画面遷移や再取得後も処理を続けてよいか判定する処理。
 * @param yieldControl バッチ間で描画や中断処理に制御を返す関数。
 * @param previousPosts 更新前の表示列。本文と番号が同じ場合だけ安価と注意対象を再利用する。
 * @returns 補完済み配列。途中で中止した場合はnull。
 */
export async function enrichParsedDatMetadataInBatches(
  posts: typeParseDat[],
  shouldContinue: () => boolean,
  yieldControl?: () => Promise<void>,
  previousPosts?: readonly typeParseDat[],
): Promise<typeParseDat[] | null> {
  if (posts.every((post) => post.anchorTargets !== undefined && post.negativeWarningTargets !== undefined)) {
    return shouldContinue() ? posts : null;
  }
  return mapSelectedArrayItemsInBatches(
    posts,
    (post) => post.anchorTargets === undefined || post.negativeWarningTargets === undefined,
    (post, index) => {
      const previous = previousPosts?.[index];
      if (
        previous?.anchorTargets &&
        previous.negativeWarningTargets !== undefined &&
        previous.index === post.index &&
        previous.body === post.body &&
        completeAnchorTargets.has(previous.anchorTargets)
      ) {
        // 名前・日時・レイアウト情報など、本文だけでは決まらない欄は新しいDATを使う。
        return {
          ...post,
          anchorTargets: previous.anchorTargets,
          negativeWarningTargets: previous.negativeWarningTargets,
        };
      }
      return enrichPostMetadata(post);
    },
    {
      batchSize: METADATA_ENRICHMENT_BATCH_SIZE,
      yieldControl,
      shouldContinue,
    },
  );
}

/**
 * 日付フィールドからIDより前の日付部分を取り出す。
 * @param dateField datの日付フィールド。
 * @returns 日付文字列。
 */
function extractDateOnly(dateField: string): string {
  const idSeparator = dateField.indexOf(" ID:");
  return idSeparator < 0 ? dateField : dateField.slice(0, idSeparator);
}

/**
 * 日付フィールドから投稿者IDを取り出す。
 * @param dateField datの日付フィールド。
 * @returns 投稿者ID。存在しない場合は空文字列。
 */
function extractId(dateField: string) {
  const markerIndex = dateField.indexOf("ID:");
  if (markerIndex < 0) return "";
  const valueStart = markerIndex + 3;
  let valueEnd = valueStart;
  while (valueEnd < dateField.length && dateField.charCodeAt(valueEnd) > 0x20) valueEnd += 1;
  return dateField.slice(valueStart, valueEnd);
}

/**
 * 名前フィールドを表示名、ワッチョイ、追加IDへ分離する。
 * @param nameField datの名前フィールド。
 * @returns デコード済みの名前、ワッチョイ、追加ID。
 */
function parseNameField(nameField: string) {
  const identities = splitDatNameIdentities(nameField);
  const name = decodeDatName(identities.nameField);
  const nameIndexName =
    identities.nameField === identities.nameIndexField ? name : decodeDatName(identities.nameIndexField);

  return {
    name,
    ...(nameIndexName !== name ? { nameIndexName } : {}),
    wacchoi: identities.wacchoi,
    secondaryId: identities.secondaryId,
    donguri: identities.donguri,
  };
}

/** 名前欄の装飾タグと前後の空白を除いて文字参照を復元する。 */
function decodeDatName(name: string) {
  const tagFreeName = name.includes("<") ? name.replace(/<[^>]+>/g, "") : name;
  return decodeHtmlEntities(tagFreeName.trim());
}

/**
 * dat本文を画面表示用のレス配列へ変換する。
 * @param datText デコード済みのdat本文。
 * @param startingIndex 差分DATを解析する場合の既存レス数。
 * @param options 初期表示用の補助情報と協調中断の設定。
 * @returns レスごとの表示情報と識別用ハッシュ。
 */
export function parseDat(datText: string, startingIndex = 0, options: ParseDatOptions = {}) {
  return collectDatResponses(datText, startingIndex, options);
}

/**
 * 検索に一致したレスを、本文と表示用の識別情報だけで返す。
 * @param datText デコード済みのDAT本文。
 * @param startingIndex 差分DATの先頭より前にある既存レス数。
 * @param options 一致条件、収集上限、協調中断の設定。
 * @returns スレッド内の出現順に並んだ検索結果。
 */
export function searchDatResponses(datText: string, startingIndex: number, options: DatSearchOptions) {
  return collectDatResponses(datText, startingIndex, options, options);
}

function collectDatResponses(datText: string, startingIndex: number, options: ParseDatOptions): Promise<typeParseDat[]>;
function collectDatResponses(
  datText: string,
  startingIndex: number,
  options: DatParseControl,
  search: DatSearchOptions,
): Promise<DatResponseSearchFields[]>;
/** DAT形式の判定と整形、レス番号、協調中断を表示・検索で共有する。 */
async function collectDatResponses(
  datText: string,
  startingIndex: number,
  options: ParseDatOptions,
  search?: DatSearchOptions,
) {
  const includeExpensiveMetadata = options.includeExpensiveMetadata !== false;
  const includeInitialLayoutHints = options.includeInitialLayoutHints === true;
  const selectBody = search?.selectBody;
  const selectResponse = search?.selectResponse;
  const signal = options.signal;
  const yieldEveryResponses = Math.max(
    1,
    Math.floor(options.yieldEveryResponses ?? DEFAULT_PARSE_YIELD_RESPONSE_COUNT),
  );
  const posts: DatResponseSearchFields[] = [];
  let previousHeaderHint: ResponseHeaderLayoutHint | undefined;
  let previousNameField = "";
  let parsedName = parseNameField(previousNameField);
  let taggedNames: Map<string, ReturnType<typeof parseNameField>> | undefined;
  let processedResponses = 0;

  throwIfDatParseAborted(signal);
  if (search && search.maxResults <= 0) return posts;
  let nextYield = yieldEveryResponses;
  let lineStart = 0;
  while (lineStart < datText.length) {
    if (signal && processedResponses === nextYield) {
      nextYield += yieldEveryResponses;
      await (options.yieldControl ?? yieldDatParseControl)();
      throwIfDatParseAborted(signal);
    }
    const newlineIndex = datText.indexOf("\n", lineStart);
    const lineEnd = newlineIndex < 0 ? datText.length : newlineIndex;
    const line = datText.slice(lineStart, lineEnd);
    lineStart = newlineIndex < 0 ? datText.length : newlineIndex + 1;
    if (line.length === 0 || line === "\r") continue;
    const firstSeparator = line.indexOf("<>");
    if (firstSeparator < 0 && line.trim().length === 0) continue;
    processedResponses += 1;
    if (search?.mayMatchLine && !search.mayMatchLine(line)) continue;
    const firstCode = line.charCodeAt(0);
    const hasNumberedFirstField =
      firstCode >= 0x30 &&
      firstCode <= 0x39 &&
      isNumberedResponseField(firstSeparator < 0 ? line : line.slice(0, firstSeparator));
    const parts = hasNumberedFirstField ? line.split("<>") : null;
    const shitarabaResponse = parts ? parseShitarabaRawLine(line, parts) : null;
    const numberedResponse = shitarabaResponse ?? (parts ? parseMachiOfflawLine(line, parts) : null);
    const standardFields = numberedResponse ? null : splitStandardDatLine(line, firstSeparator);

    const rawBody = numberedResponse?.body ?? standardFields?.body ?? "";
    const searchedBody = selectBody ? formatDatBody(rawBody) : undefined;
    const responseIndex = numberedResponse?.index ?? startingIndex + processedResponses;
    if (searchedBody === undefined || selectBody?.(searchedBody)) {
      // 同じ名無しや投稿者が続く場合は識別子の分離と文字参照の復元を共有する。
      const nameField = numberedResponse?.name ?? standardFields?.name ?? "";
      if (nameField !== previousNameField) {
        previousNameField = nameField;
        if (nameField.includes("<")) {
          // 別の投稿者を挟んだ同一ワッチョイも再利用する。索引はこのDAT解析内に限る。
          taggedNames ??= new Map();
          const cached = taggedNames.get(nameField);
          if (cached) parsedName = cached;
          else {
            parsedName = parseNameField(nameField);
            if (taggedNames.size >= 128) taggedNames.clear();
            taggedNames.set(nameField, parsedName);
          }
        } else {
          parsedName = parseNameField(nameField);
        }
      }
      const { name, nameIndexName, wacchoi, secondaryId, donguri } = parsedName;
      const dateField = numberedResponse?.date ?? standardFields?.date ?? "";
      const date = extractDateOnly(dateField);
      const id = shitarabaResponse?.id ?? extractId(dateField);
      if (search) {
        if (!search.selectIdentity || search.selectIdentity({ name, id, secondaryId, wacchoi })) {
          const body = searchedBody ?? formatDatBody(rawBody);
          const response = { index: responseIndex, name, body, date, id, secondaryId, wacchoi, donguri };
          if (!selectResponse || selectResponse(response)) {
            posts.push(response);
            if (posts.length >= search.maxResults) break;
          }
        }
      } else {
        const body = formatDatBody(rawBody);
        const mail = numberedResponse?.mail ?? standardFields?.mail ?? "";
        // ミリ秒を削除した日付を取得
        // NOTE: ここでミリ秒を削除する理由は、自身の投稿マークを予測する際に、ミリ秒があると予測が困難になるため
        const removedMillisecondsDate = removeDateMilliseconds(date);
        // どんぐり分離前に保存された自分レスマークと互換になるよう、ハッシュ上では従来の名前表現を維持する。
        const hashName = donguri ? `${name} ${donguri}`.trim() : name;
        const fingerprint = getThreadResponseFingerprint(
          hashName + mail + id + secondaryId + wacchoi + removedMillisecondsDate,
          body,
        );

        const post: typeParseDat = {
          index: responseIndex,
          name,
          mail,
          date,
          id,
          secondaryId,
          body,
          bodyHasUrlScheme: fingerprint.bodyHasUrlScheme || containsSchemeLessHttpUrl(body),
          bodyLayoutHint: fingerprint.bodyLayoutHint,
          hash: fingerprint.hash,
          wacchoi,
          donguri,
          ...(nameIndexName === undefined ? {} : { nameIndexName }),
        };
        if (includeInitialLayoutHints) {
          post.headerLayoutHint = reuseResponseHeaderLayoutHint(
            createResponseHeaderLayoutHint(post),
            previousHeaderHint,
          );
          previousHeaderHint = post.headerLayoutHint;
          post.mediaLayoutHint = post.bodyHasUrlScheme
            ? createMediaLayoutHint(summarizeMediaLinks(body))
            : MEDIA_LAYOUT_NONE;
        }
        posts.push(includeExpensiveMetadata ? initializeDatPostMetadata(post) : post);
      }
    }
  }
  throwIfDatParseAborted(signal);
  return posts;
}
