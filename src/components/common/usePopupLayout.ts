/** 横画面のポップアップで、セーフエリア内の上下余白を最小限に揃える。 */
import { useWindowDimensions } from "@/components/common/useWindowDimensions";

/** 横画面でポップアップと画面端の間に確保する余白。 */
export const LANDSCAPE_POPUP_VERTICAL_MARGIN = 4;

const landscapeOverlay = { paddingVertical: LANDSCAPE_POPUP_VERTICAL_MARGIN };
const landscapePanel = { maxHeight: "100%" as const };

/** 画面の向きに応じて上下余白を返す。正方形と縦画面は既存値を維持する。 */
export function getPopupVerticalMargin(width: number, height: number, portraitMargin: number): number {
  return width > height ? LANDSCAPE_POPUP_VERTICAL_MARGIN : portraitMargin;
}

/** 回転に追従し、横画面だけ外側の余白とパネルの高さ制限を上書きする。 */
export function usePopupLayout() {
  const { width, height } = useWindowDimensions();
  const isLandscape = width > height;
  return {
    isLandscape,
    overlayStyle: isLandscape ? landscapeOverlay : undefined,
    panelStyle: isLandscape ? landscapePanel : undefined,
  };
}
