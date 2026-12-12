/** 投稿者索引の出現順と二分探索から、検索一覧の開始位置を求める。 */
import type { typeParseDat } from "@/functions/dat/parseDat";

/** 8件以内なら全件を初回に計測し、それより多い一覧は高さ補正付きの描画へ渡す。 */
export const IDENTITY_POPUP_INITIAL_RENDER_COUNT = 8;

/**
 * 投稿順の一覧からタップ元を特定する。索引の出現順が一致すれば定数回、なければ二分探索する。
 * @param items レス番号が昇順の同一投稿者のレス一覧。
 * @param sourceResponseNumber タップ元のレス番号。未指定・不在なら先頭へ戻す。
 * @param ordinal 投稿者索引が持つ1始まりの出現位置。別の一覧の値なら採用しない。
 * @returns タップ元の0始まりの位置。
 */
export function resolveIdentityPopupPosition(
  items: readonly typeParseDat[],
  sourceResponseNumber?: number,
  ordinal?: number,
) {
  let initialIndex = 0;
  if (sourceResponseNumber !== undefined) {
    const hint = (ordinal ?? 0) - 1;
    if (Number.isInteger(hint) && hint >= 0 && items[hint]?.index === sourceResponseNumber) {
      initialIndex = hint;
    } else {
      let low = 0;
      let high = items.length - 1;
      while (low <= high) {
        const middle = low + Math.floor((high - low) / 2);
        const value = items[middle]?.index;
        if (value === sourceResponseNumber) {
          initialIndex = middle;
          break;
        }
        if (value !== undefined && value < sourceResponseNumber) low = middle + 1;
        else high = middle - 1;
      }
    }
  }
  return initialIndex;
}
