import type { NgMatch } from "@/functions/ng/ngRules";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import type { ResponseIdentityIndex, ResponseIdentityOccurrence } from "@/functions/thread/responseIdentity";
import { setRecentEntry } from "../common/setRecentEntry.ts";

import { getConfiguredThreadMemoryCacheLimit } from "./threadMemoryCacheBudget.ts";

const RESPONSE_LAYOUT_ITEM_CACHE_LIMIT = 4000;
const RESPONSE_LAYOUT_HASH_BUCKET_LIMIT = 4;

export type ResponseLayoutMarker = "normal" | "marker-before" | "marker-after";

type ResponseLayoutKeySequenceInput = Readonly<{
  items: readonly TreeResponse[];
  contextKey: string;
  asciiArtOverrides: ReadonlyMap<string, boolean>;
  expandedLongResponses: ReadonlySet<string>;
  ngMatchesByIndex: ReadonlyMap<number, NgMatch>;
  revealedNgIndexes: ReadonlySet<number>;
  readMarkerResponseNumber: number | null;
  readMarkerAfterResponseNumber: number | null;
  responseIdentityIndex: ResponseIdentityIndex | null;
  responseReferenceCounts: ReadonlyMap<number, number> | null;
}>;

export type ResponseLayoutKeySequence = Readonly<{
  input: ResponseLayoutKeySequenceInput;
  keys: readonly string[];
}>;

/**
 * 同じ位置にあるレスの高さ条件が一致すれば、通常一覧の既存キーを使う。
 * @param previous この画面で直近に算出した通常一覧。検索結果では上書きしない。
 * @param input 今回のレス配列と高さ条件。配列・Mapは変更時に参照を更新する。
 * @param getKey 追加されたレスまたは高さ条件が変わったレスのキーを算出する処理。
 */
export function getOrCreateResponseLayoutKeySequence(
  previous: ResponseLayoutKeySequence | null,
  input: ResponseLayoutKeySequenceInput,
  getKey: (item: TreeResponse) => string,
): ResponseLayoutKeySequence {
  if (!previous) return { input, keys: input.items.map(getKey) };
  const before = previous.input;
  if (
    before.contextKey !== input.contextKey ||
    before.asciiArtOverrides !== input.asciiArtOverrides ||
    before.expandedLongResponses !== input.expandedLongResponses ||
    before.revealedNgIndexes !== input.revealedNgIndexes ||
    (before.ngMatchesByIndex !== input.ngMatchesByIndex &&
      (before.ngMatchesByIndex.size !== 0 || input.ngMatchesByIndex.size !== 0))
  ) {
    return { input, keys: input.items.map(getKey) };
  }
  const sameMarker =
    before.readMarkerResponseNumber === input.readMarkerResponseNumber &&
    before.readMarkerAfterResponseNumber === input.readMarkerAfterResponseNumber;
  const beforeIdentities = before.responseIdentityIndex;
  const nextIdentities = input.responseIdentityIndex;
  const sameIds = beforeIdentities?.idOccurrences === nextIdentities?.idOccurrences;
  const sameSecondaryIds = beforeIdentities?.secondaryIdOccurrences === nextIdentities?.secondaryIdOccurrences;
  const sameWacchois = beforeIdentities?.wacchoiOccurrences === nextIdentities?.wacchoiOccurrences;
  const sameReferences = before.responseReferenceCounts === input.responseReferenceCounts;
  if (before.items === input.items && sameMarker && sameIds && sameSecondaryIds && sameWacchois && sameReferences) {
    return previous;
  }
  const keys = input.items.map((item, position) => {
    const index = item.index;
    if (
      before.items[position] === item &&
      (sameMarker ||
        getResponseLayoutMarker(index, before.readMarkerResponseNumber, before.readMarkerAfterResponseNumber) ===
          getResponseLayoutMarker(index, input.readMarkerResponseNumber, input.readMarkerAfterResponseNumber)) &&
      (sameIds || beforeIdentities?.idOccurrences.get(index) === nextIdentities?.idOccurrences.get(index)) &&
      (sameSecondaryIds ||
        beforeIdentities?.secondaryIdOccurrences.get(index) === nextIdentities?.secondaryIdOccurrences.get(index)) &&
      (sameWacchois ||
        beforeIdentities?.wacchoiOccurrences.get(index) === nextIdentities?.wacchoiOccurrences.get(index)) &&
      (sameReferences || before.responseReferenceCounts?.get(index) === input.responseReferenceCounts?.get(index))
    ) {
      return previous.keys[position];
    }
    return getKey(item);
  });
  return { input, keys };
}

/** 既読線の前後が重なった場合は、描画時と同じ順序で配置を決める。 */
export function getResponseLayoutMarker(
  index: number,
  beforeResponseNumber: number | null,
  afterResponseNumber: number | null,
): ResponseLayoutMarker {
  if (index === beforeResponseNumber) return "marker-before";
  if (index === afterResponseNumber) return "marker-after";
  return "normal";
}

type ResponseLayoutCacheKeyInput = Readonly<{
  contextKey: string;
  item: TreeResponse;
  marker: ResponseLayoutMarker;
  expanded?: boolean;
  referenceCount: number;
  idOccurrence?: ResponseIdentityOccurrence;
  secondaryIdOccurrence?: ResponseIdentityOccurrence;
  wacchoiOccurrence?: ResponseIdentityOccurrence;
  ngHidden: boolean;
  asciiArtOverride?: boolean;
}>;

type CachedResponseLayoutKey = Readonly<{
  asciiArtOverride: boolean | undefined;
  idOrdinal: number;
  idTotal: number;
  index: number;
  key: string;
  marker: ResponseLayoutMarker;
  expanded: boolean;
  ngHidden: boolean;
  referenceCount: number;
  secondaryIdOrdinal: number;
  secondaryIdTotal: number;
  wacchoiOrdinal: number;
  wacchoiTotal: number;
}>;

type ResponseLayoutContextCache = {
  entries: Map<string, CachedResponseLayoutKey | CachedResponseLayoutKey[]>;
  limit: number;
  oldest?: MapIterator<string>;
};

const responseLayoutKeyCache = new Map<string, ResponseLayoutContextCache>();

/** バックグラウンド移行時に、再生成可能なレス配置キーをすべて破棄する。 */
export function clearResponseLayoutCacheKeys(): void {
  responseLayoutKeyCache.clear();
}

/** 高さに影響するレス固有条件がキャッシュ生成時と一致するか判定する。 */
function matchesCachedLayoutKey(cached: CachedResponseLayoutKey, input: ResponseLayoutCacheKeyInput): boolean {
  return (
    cached.index === input.item.index &&
    cached.referenceCount === input.referenceCount &&
    cached.idOrdinal === (input.idOccurrence?.ordinal ?? 0) &&
    cached.idTotal === (input.idOccurrence?.total ?? 0) &&
    cached.secondaryIdOrdinal === (input.secondaryIdOccurrence?.ordinal ?? 0) &&
    cached.secondaryIdTotal === (input.secondaryIdOccurrence?.total ?? 0) &&
    cached.wacchoiOrdinal === (input.wacchoiOccurrence?.ordinal ?? 0) &&
    cached.wacchoiTotal === (input.wacchoiOccurrence?.total ?? 0) &&
    cached.ngHidden === input.ngHidden &&
    cached.asciiArtOverride === input.asciiArtOverride &&
    cached.marker === input.marker &&
    cached.expanded === (input.expanded === true)
  );
}

/** 共通条件ごとのレスキーバケットを取得し、保持上限を超えた古い条件を破棄する。 */
function getContextCache(contextKey: string): ResponseLayoutContextCache {
  const cached = responseLayoutKeyCache.get(contextKey);
  if (cached) return cached;
  // 初期化時にRAM別の保持枠を確定する。低メモリ端末でも4000レス1本分は保持する。
  const contexts = getConfiguredThreadMemoryCacheLimit();
  const created: ResponseLayoutContextCache = {
    entries: new Map(),
    limit: RESPONSE_LAYOUT_ITEM_CACHE_LIMIT * Math.min(3, contexts),
  };
  setRecentEntry(responseLayoutKeyCache, contextKey, created, contexts);
  return created;
}

/** 通常表示のキーを保ったまま、ツリー固有の外寸条件だけを追加する。 */
export function withResponseTreeLayout(base: string, item: TreeResponse): string {
  const indent = item.treeIndentLevel ?? 0;
  const parent = item.treeParent ?? 0;
  const key = indent || parent ? `${base}:tree:${indent}:${parent}` : base;
  return item.treeRepost ? `${key}:repost:${item.treeRepost.hash}` : key;
}

/**
 * レス高キャッシュ用の短いキーを生成し、同じ表示条件では画面再オープン後も再利用する。
 *
 * @param input 共通条件ハッシュと、高さへ影響するレス固有状態。
 * @returns 高さ推定・実測高の共有に使用するキャッシュキー。
 */
export function getOrCreateResponseLayoutCacheKey(input: ResponseLayoutCacheKeyInput): string {
  return withResponseTreeLayout(getBaseLayoutCacheKey(input), input.item);
}

/** ヘッダーを持たない行は表示列のキーだけで足りる。IDや返信数別のキャッシュを保持しない。 */
export function getSimpleResponseLayoutCacheKey(
  input: Omit<
    ResponseLayoutCacheKeyInput,
    "referenceCount" | "idOccurrence" | "secondaryIdOccurrence" | "wacchoiOccurrence"
  >,
): string {
  const { item, contextKey, ngHidden, expanded, asciiArtOverride, marker } = input;
  const flags =
    (ngHidden ? 1 : 0) | (expanded ? 2 : 0) | (asciiArtOverride === undefined ? 0 : asciiArtOverride ? 4 : 8);
  return withResponseTreeLayout(`s:${contextKey}:${item.hash}:${item.index}:${flags}:${marker}`, item);
}

/** 既存の通常表示スナップショットと照合できるよう、字下げと親番号の欄は0のままにする。 */
function getBaseLayoutCacheKey(input: ResponseLayoutCacheKeyInput): string {
  const contextCache = getContextCache(input.contextKey);
  const bucket = contextCache.entries.get(input.item.hash);
  if (Array.isArray(bucket)) {
    for (const entry of bucket) {
      if (matchesCachedLayoutKey(entry, input)) return entry.key;
    }
  } else if (bucket && matchesCachedLayoutKey(bucket, input)) return bucket.key;

  const idOrdinal = input.idOccurrence?.ordinal ?? 0;
  const idTotal = input.idOccurrence?.total ?? 0;
  const secondaryIdOrdinal = input.secondaryIdOccurrence?.ordinal ?? 0;
  const secondaryIdTotal = input.secondaryIdOccurrence?.total ?? 0;
  const wacchoiOrdinal = input.wacchoiOccurrence?.ordinal ?? 0;
  const wacchoiTotal = input.wacchoiOccurrence?.total ?? 0;
  // JS・nativeのスナップショット照合は末尾の既読線だけを正規化する。
  const key = `${input.contextKey}:${input.item.hash}:${input.item.index}:0:0:${input.referenceCount}:${idOrdinal}-${idTotal}:${secondaryIdOrdinal}-${secondaryIdTotal}:${wacchoiOrdinal}-${wacchoiTotal}:${input.ngHidden ? 1 : 0}:${input.asciiArtOverride === undefined ? "a" : input.asciiArtOverride ? "y" : "n"}:${input.expanded ? 1 : 0}:${input.marker}`;
  const entry: CachedResponseLayoutKey = {
    asciiArtOverride: input.asciiArtOverride,
    idOrdinal,
    idTotal,
    index: input.item.index,
    key,
    marker: input.marker,
    expanded: input.expanded === true,
    ngHidden: input.ngHidden,
    referenceCount: input.referenceCount,
    secondaryIdOrdinal,
    secondaryIdTotal,
    wacchoiOrdinal,
    wacchoiTotal,
  };
  // 同じハッシュに複数の高さ条件があるときだけ配列へ切り替える。
  if (bucket && !Array.isArray(bucket)) {
    contextCache.entries.set(input.item.hash, [bucket, entry]);
    return key;
  }
  if (bucket) {
    if (bucket.length >= RESPONSE_LAYOUT_HASH_BUCKET_LIMIT) bucket.shift();
    bucket.push(entry);
    return key;
  }
  if (contextCache.entries.size >= contextCache.limit) {
    // 挿入順を引き継ぎ、長いスレッドで毎回削除済みの先頭から探索し直すのを防ぐ。
    contextCache.oldest ??= contextCache.entries.keys();
    const oldestHash = contextCache.oldest.next().value;
    if (oldestHash !== undefined) contextCache.entries.delete(oldestHash);
  }
  contextCache.entries.set(input.item.hash, entry);
  return key;
}
