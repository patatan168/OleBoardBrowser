/** Androidで未配置の一覧行を描くための文字と位置を、同じ並び順で渡す。 */
import type { NativeHomePreviewRow, NativeTextPreview } from "@/components/thread/nativeTextPreview";

// Androidは各行のタイトルと補足の組版を保持する。巨大な一覧や極端な長文は実セルの先読みだけにする。
const MAX_PREVIEW_ROWS = 2_000;
const MAX_TITLE_LENGTH = 512;

/** 通常の行表示を変更せず、配置が間に合わない領域だけに使用する文字を用意する。 */
export function createHomeListPreview<Item>(
  items: readonly Item[],
  getRow: (item: Item) => NativeHomePreviewRow,
): NativeTextPreview | undefined {
  if (!items.length || items.length > MAX_PREVIEW_ROWS) return undefined;
  return {
    layout: "home",
    rows: items.map((item) => {
      const row = getRow(item);
      return row[1].length > MAX_TITLE_LENGTH ? null : row;
    }),
    // 共通のnativeデータ形式。ホームの各行種別の寸法はAndroid側で決まる。
    headerSize: 15,
    headerLine: 20,
    bodySize: 12,
    bodyLine: 18,
    bodyMargin: 1,
    padding: 20,
    paddingTop: 8,
    paddingBottom: 8,
  };
}

/** 並べ替えや幅の変化で旧タイトルと新しい位置が混在しないよう、世代と行高を一緒に送る。 */
export function encodeHomeListGeometry(key: number, heights: readonly number[], debt: number) {
  const changes: number[] = [];
  for (let i = 0; i < heights.length; i++) changes.push(i, heights[i]);
  return JSON.stringify({ key, count: heights.length, debt, changes });
}
