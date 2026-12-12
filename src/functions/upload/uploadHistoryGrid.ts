const GRID_MAX_WIDTH = 960;
const GRID_PADDING = 12;
const GRID_GAP = 8;
const GRID_TARGET_ITEM_WIDTH = 104;
const GRID_MAX_COLUMNS = 8;

export type UploadHistoryGridMetrics = Readonly<{
  columnCount: number;
  contentWidth: number;
  itemWidth: number;
}>;

/** 端末幅をカード間の空白へ逃がさず、スマホでは最低3列になる履歴グリッド寸法を返す。 */
export function getUploadHistoryGridMetrics(windowWidth: number): UploadHistoryGridMetrics {
  const pageWidth = Math.max(0, Math.min(GRID_MAX_WIDTH, Number.isFinite(windowWidth) ? windowWidth : 0));
  const contentWidth = Math.max(0, pageWidth - GRID_PADDING * 2);
  const fittedColumns = Math.floor((contentWidth + GRID_GAP) / (GRID_TARGET_ITEM_WIDTH + GRID_GAP));
  const minimumColumns = contentWidth >= 276 ? 3 : 2;
  const columnCount = Math.min(GRID_MAX_COLUMNS, Math.max(minimumColumns, fittedColumns));
  const itemWidth = Math.max(0, (contentWidth - GRID_GAP * (columnCount - 1)) / columnCount);
  return { columnCount, contentWidth, itemWidth };
}
