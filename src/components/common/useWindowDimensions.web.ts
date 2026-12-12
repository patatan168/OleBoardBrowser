/** WebのSSRと初回復元を同じ寸法で描画し、復元後は実際の画面サイズへ追従する。 */
import { useSyncExternalStore } from "react";
import { Dimensions, type ScaledSize } from "react-native";

const serverSize: ScaledSize = Object.freeze({ width: 0, height: 0, scale: 1, fontScale: 1 });

/** 回転・リサイズを通知し、最後の利用者の離脱時にも購読を残さない。 */
function subscribe(listener: () => void) {
  const subscription = Dimensions.addEventListener("change", listener);
  return () => subscription.remove();
}

/** 同じ寸法の間はDimensionsが保持する同一オブジェクトを返す。 */
function getSnapshot() {
  return Dimensions.get("window");
}

/** サーバーとhydrationでは縦配置を共通の初期状態として扱う。 */
function getServerSnapshot() {
  return serverSize;
}

/** 初回の配置不一致によるDOM再生成を避け、以後は回転と拡大率を反映する。 */
export function useWindowDimensions(): ScaledSize {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
