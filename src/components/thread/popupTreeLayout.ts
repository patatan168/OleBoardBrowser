/** 返信ツリーの表示段をポップアップ内の距離に換算する。 */

import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { estimateInitialResponseBodyHeight } from "../../functions/thread/responseHeightEstimate.ts";
import type { PopupResponseRowProps } from "./PopupResponseRow";

/** 可視行だけで字下げを解決し、全件分のラッパーを作らない。 */
export function getPopupTreeIndent(item: TreeResponse) {
  return (item.treeIndentLevel ?? 0) * 8;
}

export const POPUP_ROW_PADDING = 10;
export const POPUP_ROW_BORDER = 4;

/** Androidの親幅から本文の左右端をそれぞれ物理ピクセルに丸め、字下げ後の幅を求める。 */
export function getPopupBodyWidth(panelWidth: number, indent: number, density: number) {
  if (!Number.isFinite(panelWidth) || !Number.isFinite(density) || density <= 0) return undefined;
  const left = Math.round((indent + POPUP_ROW_BORDER + POPUP_ROW_PADDING) * density);
  const right = Math.round((panelWidth - POPUP_ROW_PADDING) * density);
  return right > left ? (right - left) / density : undefined;
}

// 名前行の下の日付・IDは本文設定によらず10sp。通常の1行分を見積もり、折り返しは実測で補う。
const POPUP_META_HEIGHT = 15;

/** 短文が連続しても画面内の件数を過小評価しないよう、本文1行を基準にする。 */
export function getPopupInitialRowHeight(headerLineHeight: number, bodyLineHeight = 22, marginTop = 0) {
  return POPUP_ROW_PADDING * 2 + headerLineHeight + POPUP_META_HEIGHT + marginTop + bodyLineHeight;
}

/** 本文の整形やトークン化を行わず、DATの行幅情報からポップアップの行高を見積もる。 */
export function estimatePopupRowHeight(
  item: TreeResponse,
  width: number,
  headerLineHeight: number,
  fontSize?: number,
  lineHeight?: number,
  marginTop = 0,
) {
  return (
    POPUP_ROW_PADDING * 2 +
    headerLineHeight +
    POPUP_META_HEIGHT +
    estimateInitialResponseBodyHeight(item.body, width, fontSize, lineHeight, marginTop, item.bodyLayoutHint)
  );
}

/** 少数の長文でも先頭から末尾への移動が見えないよう、解析済みの行幅だけで収まりを判定する。 */
export function exceedsPopupViewport(
  tree: readonly TreeResponse[],
  viewportHeight: number,
  panelWidth: number,
  headerLineHeight: number,
  bodyStyle: PopupResponseRowProps["responseBodyStyle"],
) {
  const margin = Number(bodyStyle.marginTop) || 0;
  const baseHeight = getPopupInitialRowHeight(headerLineHeight, bodyStyle.lineHeight, margin);
  let height = tree.length * baseHeight;
  if (height > viewportHeight) return true;
  for (const item of tree) {
    if (item.bodyLayoutHint === undefined) continue;
    const width = getPopupBodyWidth(panelWidth, getPopupTreeIndent(item), 1);
    if (!width) continue;
    height +=
      estimatePopupRowHeight(item, width, headerLineHeight, bodyStyle.fontSize, bodyStyle.lineHeight, margin) -
      baseHeight;
    if (height > viewportHeight) return true;
  }
  return false;
}

const layoutSourceIds = new WeakMap<object, number>();
let nextSourceId = 0;

/** 表示関数や設定を保持せず、同じ計測条件を識別する。 */
function layoutSourceId(source: object | undefined) {
  if (!source) return 0;
  let id = layoutSourceIds.get(source);
  if (id === undefined) {
    id = ++nextSourceId;
    layoutSourceIds.set(source, id);
  }
  return id;
}

/** 本文整形・AA・名前表示の変更を両ポップアップの高さに反映し、行ごとの全文解析を避ける。 */
export function popupLayoutKey(
  width: number,
  props: Pick<
    PopupResponseRowProps,
    | "getResponseDisplay"
    | "getResponseAlias"
    | "getResponseDisplayName"
    | "responseBodyStyle"
    | "responseHeaderFontSize"
    | "responseHeaderLineHeight"
    | "mediaSettings"
  >,
) {
  const body = props.responseBodyStyle;
  return [
    width,
    props.responseHeaderFontSize,
    props.responseHeaderLineHeight,
    body.fontSize,
    body.lineHeight,
    body.marginTop,
    layoutSourceId(props.getResponseDisplay),
    layoutSourceId(props.getResponseAlias),
    layoutSourceId(props.getResponseDisplayName),
    layoutSourceId(props.mediaSettings),
  ].join(":");
}

/** Androidで大きな一覧を開くときは、最初の行の配置と全画面フェードの合成を重ねない。 */
export function popupModalPresentation(android: boolean, virtualized: boolean) {
  return android && virtualized
    ? ({ animationType: "none", hardwareAccelerated: true } as const)
    : ({ animationType: "fade" } as const);
}

/** ポップアップ本文は行単位で描画し、スレッド本体の分割描画用の先読み通知を受け取らない。 */
export const popupBodyUsesChunks = () => false;
