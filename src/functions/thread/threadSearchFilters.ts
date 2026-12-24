/** スレッド内検索で一時的に使用するレスの絞り込み条件。 */
import { filterArrayPreservingIdentity } from "@/functions/common/filterArrayPreservingIdentity";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { classifyMediaUrlType, MEDIA_LAYOUT_NONE } from "@/functions/media/mediaUrl";
import { containsHttpUrl, containsSchemeLessHttpUrl, matchHttpUrls } from "@/functions/url/httpUrl";

export const THREAD_SEARCH_FILTERS = ["メディア", "リンク", "自分", "返信"] as const;
export type ThreadSearchFilter = (typeof THREAD_SEARCH_FILTERS)[number];

// 解析済みレスは不変。更新で差し替わったレスや閉じたスレッドを保持しない。
const urlKinds = new WeakMap<typeParseDat, number>();
const MEDIA = 1;
const LINK = 2;

/** DATの判定を再利用し、通常リンクが混在し得る場合だけ個々のURLを調べる。 */
function readUrlKinds({ body, mediaLayoutHint }: typeParseDat) {
  if (mediaLayoutHint === MEDIA_LAYOUT_NONE) return containsHttpUrl(body) ? LINK : 0;
  let kinds = 0;
  if (mediaLayoutHint !== undefined) {
    kinds = MEDIA;
    const scheme = body.indexOf("://");
    if (scheme >= 0 && body.indexOf("://", scheme + 3) < 0 && !containsSchemeLessHttpUrl(body)) return MEDIA;
  }
  for (const [url] of matchHttpUrls(body)) {
    kinds |= classifyMediaUrlType(url) ? MEDIA : LINK;
    if (kinds === (MEDIA | LINK)) break;
  }
  return kinds;
}

/** 高さの判定だけで決まらない場合に限り、URLの種別をレスごとに一度調べる。 */
function matchesUrl(item: typeParseDat, mask: number) {
  if (!mask || item.bodyHasUrlScheme === false) return false;
  if (mask & MEDIA && item.mediaLayoutHint !== undefined) {
    if (item.mediaLayoutHint !== MEDIA_LAYOUT_NONE) return true;
    if (mask === MEDIA) return false;
  }
  let kinds = urlKinds.get(item);
  if (kinds === undefined) {
    kinds = readUrlKinds(item);
    urlKinds.set(item, kinds);
  }
  return (kinds & mask) !== 0;
}

/** 選択した条件のいずれかを満たすレスを、検索語との照合前に抽出する。 */
export function filterThreadResponses(
  items: typeParseDat[],
  filters: readonly ThreadSearchFilter[],
  own: ReadonlySet<number>,
  replies: ReadonlySet<number>,
) {
  if (!filters.length) return items;
  const urlMask = (filters.includes("メディア") ? MEDIA : 0) | (filters.includes("リンク") ? LINK : 0);
  const mine = filters.includes("自分");
  const reply = filters.includes("返信");
  return filterArrayPreservingIdentity(
    items,
    (item) => (mine && own.has(item.index)) || (reply && replies.has(item.index)) || matchesUrl(item, urlMask),
  );
}
