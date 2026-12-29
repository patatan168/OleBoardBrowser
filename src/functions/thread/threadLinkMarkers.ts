/** 表示中のレスから、スクロールバーに描くリンクの位置と種別を求める。 */
import type { typeParseDat } from "../dat/parseDat.ts";
import { MEDIA_LAYOUT_IMAGE, mayBeMediaUrl } from "../media/mediaUrl.ts";
import type { NgMatch } from "../ng/ngRules.ts";
import { matchHttpUrls } from "../url/httpUrl.ts";
import {
  classifyResponseLinkMarkerUrl,
  mayContainBoardDestination,
  mayContainResponseSocialUrl,
  type ResponseUrlKind,
} from "./responseUrl.ts";

/** 一覧の表示順を縦軸にした、レスごとのリンクマーカー。 */
export type ThreadLinkMarker = { responseKey: string; position: number; kind: ResponseUrlKind };

type ResponseLinkSource = Pick<typeParseDat, "body" | "bodyHasUrlScheme" | "hash" | "index" | "mediaLayoutHint">;

/** リンクの種別と位置を計算する対象スレッドと表示条件。 */
export type ThreadLinkMarkerRequest = {
  threadUrl: string;
  items: readonly ResponseLinkSource[];
  knownBoardUrls: ReadonlySet<string>;
  isContentVisible: (item: ResponseLinkSource) => boolean;
};

/**
 * 表示判定が直前のマーカー結果や検索索引を保持し続けないよう、NG状態だけを閉じ込める。
 * @param matches レス番号別のNG判定。
 * @param revealed 利用者が表示したレス番号。
 * @returns リンクの分類対象に含める本文の判定関数。
 */
export function createThreadLinkMarkerVisibility(
  matches: ReadonlyMap<number, NgMatch>,
  revealed: ReadonlySet<number>,
): ThreadLinkMarkerRequest["isContentVisible"] {
  return (item) => matches.get(item.index)?.displayMode !== "tap-to-reveal" || revealed.has(item.index);
}

type ClassifiedThreadLinkMarker = ThreadLinkMarker & { listIndex: number };

/** 分類済みの丸印と、分類に使ったレス一覧。 */
export type ThreadLinkMarkerResult = {
  request: ThreadLinkMarkerRequest;
  partial?: boolean;
  markers: readonly ClassifiedThreadLinkMarker[];
};

const LINK_MARKER_BATCH_BUDGET_MS = 6;
const MIN_LINK_LOOKAHEAD_LENGTH = 128;
const STANDALONE_X_LINK_PATTERN =
  /(?:^|\s)(h?ttps?:\/\/(?:www\.)?(?:mobile\.)?(?:x\.com|twitter\.com)(?=[/?#:\s]|$)[^\s<>"']*)/i;

/** 板URL集合が同じ間は、レスごとに優先リンクの分類を再利用する。 */
const linkKindsByKnownBoards = new WeakMap<ReadonlySet<string>, WeakMap<ResponseLinkSource, ResponseUrlKind | null>>();

/** 丸印へ反映できる本文だけを比較へ渡す。 */
function getLinkMarkerBody(request: ThreadLinkMarkerRequest, item: ResponseLinkSource): string | undefined {
  return item.bodyHasUrlScheme !== false && request.isContentVisible(item) ? item.body : undefined;
}

/** 以前の分類を利用できるスレッドと板URL集合か確認する。 */
function hasSameThreadLinkMarkerScope(previous: ThreadLinkMarkerRequest, next: ThreadLinkMarkerRequest): boolean {
  return previous.threadUrl === next.threadUrl && previous.knownBoardUrls === next.knownBoardUrls;
}

/** 同じレスのマーカーを表示順の変化やメタデータ補完をまたいで対応付ける。 */
export function getMarkerResponseKey(item: ResponseLinkSource): string {
  return `${item.index}:${item.hash}`;
}

/**
 * アンカー情報などの補完でレスの参照が変わっても、丸印の種別と座標を再利用できるか判定する。
 * @param previous 計算中または計算済みの表示条件。
 * @param next 現在の表示条件。
 * @returns 同一スレッドで板URL集合と各位置の表示本文が一致する場合はtrue。
 */
export function hasSameThreadLinkMarkerRequest(
  previous: ThreadLinkMarkerRequest | null,
  next: ThreadLinkMarkerRequest | null,
): boolean {
  if (previous === next) return true;
  if (!previous || !next || !hasSameThreadLinkMarkerScope(previous, next)) return false;
  return previous.items.length === next.items.length && hasSameLinkPrefix(previous, next);
}

/** 追記・補完後も以前の一覧の各位置に同じ表示本文があるか確認する。 */
function hasSameLinkPrefix(previous: ThreadLinkMarkerRequest, next: ThreadLinkMarkerRequest): boolean {
  const sameVisibility = previous.isContentVisible === next.isContentVisible;
  for (let index = 0; index < previous.items.length; index++) {
    const item = next.items[index];
    const original = previous.items[index];
    if (item === original && sameVisibility) continue;
    const body = getLinkMarkerBody(next, item);
    if (body !== getLinkMarkerBody(previous, original)) return false;
    if (body !== undefined && (item.index !== original.index || item.hash !== original.hash)) return false;
  }
  return true;
}

/** 追記前の丸印は識別キーを保ったまま、新しい一覧の長さに合わせる。 */
function resizeLinkMarkers(result: ThreadLinkMarkerResult, last: number) {
  return result.markers.map(({ responseKey, kind, listIndex }) => ({
    responseKey,
    kind,
    listIndex,
    position: listIndex / last,
  }));
}

/**
 * 分類済み一覧の検索・URLなしの追記では、丸印の位置だけを付け替える。
 * 元のレスが見つからない場合や分類途中の場合は通常の分類へ戻す。
 */
export function projectThreadLinkMarkers(
  result: ThreadLinkMarkerResult | null,
  request: ThreadLinkMarkerRequest | null,
): readonly ClassifiedThreadLinkMarker[] | undefined {
  if (!result || result.partial || !request || !hasSameThreadLinkMarkerScope(result.request, request)) return undefined;
  const source = result.request.items;
  const sameVisibility = result.request.isContentVisible === request.isContentVisible;
  if (source.length === request.items.length) {
    if (sameVisibility && source === request.items) return result.markers;
    return hasSameThreadLinkMarkerRequest(result.request, request) ? result.markers : undefined;
  }
  if (source.length < request.items.length) {
    for (let index = source.length; index < request.items.length; index++) {
      if (request.items[index].bodyHasUrlScheme !== false) return undefined;
    }
    if (!hasSameLinkPrefix(result.request, request)) return undefined;
    return result.markers.length ? resizeLinkMarkers(result, request.items.length - 1) : result.markers;
  }
  if (!sameVisibility) return undefined;
  const markers: ClassifiedThreadLinkMarker[] = [];
  const maxIndex = Math.max(1, request.items.length - 1);
  let cursor = 0;
  let markerIndex = 0;
  for (let index = 0; index < request.items.length; index++) {
    const item = request.items[index];
    while (cursor < source.length && source[cursor] !== item) cursor++;
    if (cursor === source.length) return undefined;
    while (markerIndex < result.markers.length && result.markers[markerIndex].listIndex < cursor) markerIndex++;
    const marker = result.markers[markerIndex];
    if (marker?.listIndex === cursor) {
      markers.push({
        responseKey: marker.responseKey,
        kind: marker.kind,
        listIndex: index,
        position: index / maxIndex,
      });
    }
    cursor++;
  }
  return markers;
}

/**
 * 新着レスの分類中も、分類済みで現在表示できる本文の丸印を最新のレス順で描く。
 * @param result 最新の分類済み結果。
 * @param request 現在の画面の表示条件。
 * @returns 現在の位置に配置した丸印。表示対象外または分類済み結果がない場合はundefined。
 */
export function getVisibleThreadLinkMarkers(
  result: ThreadLinkMarkerResult | null,
  request: ThreadLinkMarkerRequest | null,
): readonly ClassifiedThreadLinkMarker[] | undefined {
  if (!result || !request || !hasSameThreadLinkMarkerScope(result.request, request)) return undefined;
  if (hasSameThreadLinkMarkerRequest(result.request, request)) return result.markers;
  if (result.markers.length === 0) return result.markers;

  const kindsByBody = new Map<string, ResponseUrlKind>();
  for (const { listIndex, kind } of result.markers) {
    kindsByBody.set(result.request.items[listIndex].body, kind);
  }
  const maxIndex = Math.max(1, request.items.length - 1);
  const previousLength = result.request.items.length;
  const appended =
    !result.partial && previousLength < request.items.length && hasSameLinkPrefix(result.request, request);
  const markers: ClassifiedThreadLinkMarker[] = appended ? resizeLinkMarkers(result, maxIndex) : [];
  for (let index = appended ? previousLength : 0; index < request.items.length; index++) {
    const item = request.items[index];
    const body = getLinkMarkerBody(request, item);
    const kind = body === undefined ? undefined : kindsByBody.get(body);
    if (kind)
      markers.push({ responseKey: getMarkerResponseKey(item), listIndex: index, position: index / maxIndex, kind });
  }
  return markers;
}

/** 本文の出現順に関係なく、優先順位が最も高いリンク種別を返す。 */
function findHighestPriorityLink(
  body: string,
  knownBoardUrls: ReadonlySet<string> | null,
  ignoredPriority = 0,
): ResponseUrlKind | null {
  let highestKind: ResponseUrlKind | null = null;
  let highestPriority = ignoredPriority;
  for (const match of matchHttpUrls(body)) {
    const url = match[0];
    const link = classifyResponseLinkMarkerUrl(url, knownBoardUrls, highestPriority);
    if (!link) continue;
    if (link.kind === "board" || (!knownBoardUrls && link.kind === "x")) return link.kind;
    const priority = link.kind === "x" ? 4 : link.kind === "youtube" ? 3 : link.mediaType === "image" ? 2 : 1;
    if (priority <= highestPriority) continue;
    // 上位候補が残る場合だけ、後続の本文をURL単位で分類する。
    const remainingStart = match.index + url.length;
    if (
      !knownBoardUrls &&
      (priority === 2 || (priority === 1 && body.length - remainingStart >= MIN_LINK_LOOKAHEAD_LENGTH))
    ) {
      const remaining = body.slice(remainingStart);
      if ((priority === 2 || !mayBeMediaUrl(remaining)) && !mayContainResponseSocialUrl(remaining)) return link.kind;
    }
    highestPriority = priority;
    highestKind = link.kind;
  }
  return highestKind;
}

/** 画像の高さヒントがあるレスは上位候補を先に探し、見つからなければ通常の優先順で判定する。 */
function resolveLinkMarkerKind(item: ResponseLinkSource, knownBoardUrls: ReadonlySet<string>): ResponseUrlKind | null {
  // 既知の板と、板一覧に依存しないスレッドURLがある場合はXや画像の後も調べる。
  if (
    (knownBoardUrls.size && item.body.length < MIN_LINK_LOOKAHEAD_LENGTH) ||
    mayContainBoardDestination(item.body, knownBoardUrls)
  ) {
    return findHighestPriorityLink(item.body, knownBoardUrls);
  }
  if (hasStandaloneHighestPriorityLink(item.body)) return "x";
  if (item.mediaLayoutHint === MEDIA_LAYOUT_IMAGE) {
    const preferred = findHighestPriorityLink(item.body, null, 1);
    if (preferred) return preferred;
  }
  return findHighestPriorityLink(item.body, null);
}

/** 長い本文の空白で区切られたX候補だけを検証し、前方のリンクの分類を省く。 */
function hasStandaloneHighestPriorityLink(body: string): boolean {
  if (body.length < MIN_LINK_LOOKAHEAD_LENGTH) return false;
  const firstScheme = body.indexOf("://");
  if (firstScheme < 0 || body.indexOf("://", firstScheme + 3) < 0) return false;

  // 空白をまたぐURLはないため、候補の語だけを共通の抽出器へ渡せる。
  const candidate = STANDALONE_X_LINK_PATTERN.exec(body)?.[1];
  if (candidate === undefined) return false;
  const match = matchHttpUrls(candidate).next().value;
  return match !== undefined && classifyResponseLinkMarkerUrl(match[0], null, 3)?.kind === "x";
}

/**
 * 検索結果やツリーの表示順に合わせ、リンクを含むレスにつき丸印を1つ作る。
 * @param items 現在の表示順に並んだ、不変のレス一覧。
 * @param knownBoardUrls 本文リンクの判定に使う、正規化済みの板URL集合。
 * @param isContentVisible レス本文がNG設定などで隠れていなければtrueを返す判定。
 * @param signal 表示条件が切り替わったときに処理を止めるSignal。
 * @param yieldControl バッチ間に描画や入力へ制御を返す処理。
 * @param options 現在の表示順で計算済みの丸印と、新しい丸印を含む途中結果の通知。
 * @returns 安価マーカーと同じ0〜1の位置と分類元の一覧インデックスを持つ丸印。中断時はnull。
 */
export async function createThreadLinkMarkers(
  items: readonly ResponseLinkSource[],
  knownBoardUrls: ReadonlySet<string>,
  isContentVisible: (item: ResponseLinkSource) => boolean,
  signal?: AbortSignal,
  yieldControl = () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
  options?: {
    reusableMarkers: readonly ClassifiedThreadLinkMarker[];
    onPartial: (markers: readonly ClassifiedThreadLinkMarker[]) => void;
  },
): Promise<readonly ClassifiedThreadLinkMarker[] | null> {
  if (signal?.aborted) return null;
  let linkKindByResponse = linkKindsByKnownBoards.get(knownBoardUrls);
  if (!linkKindByResponse) {
    linkKindByResponse = new WeakMap();
    linkKindsByKnownBoards.set(knownBoardUrls, linkKindByResponse);
  }
  const maxIndex = Math.max(1, items.length - 1);
  // 再利用分以外の丸印が増えるまでは、表示済みの一覧をそのまま返せるようにする。
  let markers: ClassifiedThreadLinkMarker[] | undefined;
  const reusableMarkers = options?.reusableMarkers ?? [];
  let nextReusableIndex = 0;
  let publishPartial = options?.onPartial;
  let deadline = performance.now() + LINK_MARKER_BATCH_BUDGET_MS;
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const reusableMarker = reusableMarkers[nextReusableIndex];
    if (reusableMarker?.listIndex === index) {
      markers?.push(reusableMarker);
      nextReusableIndex += 1;
      continue;
    }
    if (item.bodyHasUrlScheme === false || !isContentVisible(item)) continue;
    const cachedKind = linkKindByResponse.get(item);
    const kind = cachedKind === undefined ? resolveLinkMarkerKind(item, knownBoardUrls) : cachedKind;
    if (kind) {
      markers ??= reusableMarkers.slice(0, nextReusableIndex);
      markers.push({ responseKey: getMarkerResponseKey(item), listIndex: index, position: index / maxIndex, kind });
    }
    if (cachedKind === undefined) {
      linkKindByResponse.set(item, kind);
      if (index + 1 < items.length && performance.now() >= deadline) {
        if (publishPartial && markers) {
          // 後方の分類済みマーカーも含め、描画を一度だけ先行させる。
          publishPartial(markers.concat(reusableMarkers.slice(nextReusableIndex)));
          publishPartial = undefined;
        }
        // 本文量によって1レスの解析時間が違うため、件数ではなく時間で区切る。
        await yieldControl();
        if (signal?.aborted) return null;
        deadline = performance.now() + LINK_MARKER_BATCH_BUDGET_MS;
      }
    }
  }
  return markers ?? reusableMarkers;
}
