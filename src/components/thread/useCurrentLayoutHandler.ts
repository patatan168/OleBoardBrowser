import type { RefObject } from "react";
import type { View } from "react-native";
import type { ItemLayoutMeasurement } from "./StabilizedItemContainer";

/** ネイティブではビューが発行した計測値を、そのまま一覧モデルへ通知する。 */
export function useCurrentLayoutHandler(
  onLayout: (event: ItemLayoutMeasurement) => void,
  _ref: RefObject<React.ComponentRef<typeof View> | null>,
) {
  return onLayout;
}
