/** 事前計測の反映時に、現在表示している行の先頭位置を維持する補正量を求める。 */
import {
  type BoardVirtualizedLayout,
  createBoardVirtualizedLayout,
  getBoardVirtualizedRange,
} from "./boardVirtualizedList";

/**
 * 実際に観測した高さを優先し、未観測行だけを新しい事前計測へ置換する。
 * @param keys 現在の表示順。
 * @param layout 反映前の配置。
 * @param observed 実際の表示で確定した行高。
 * @param prepared 背景で準備した行高。
 * @param offset 現在表示中の論理位置。
 * @param viewportHeight 表示帯の高さ。
 * @returns 表示中の行を維持する座標差。空一覧では0。
 */
export function getPreparedBoardHeightCorrection(
  keys: readonly string[],
  layout: BoardVirtualizedLayout,
  observed: ReadonlyMap<string, number>,
  prepared: ReadonlyMap<string, number>,
  offset: number,
  viewportHeight: number,
) {
  if (keys.length === 0) return 0;
  const anchor = getBoardVirtualizedRange(layout, offset, viewportHeight, 0).start;
  const next = createBoardVirtualizedLayout(
    keys,
    observed,
    (index) => prepared.get(keys[index]) ?? layout.heights[index],
  );
  return next.offsets[anchor] - layout.offsets[anchor];
}
