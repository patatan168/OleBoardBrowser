import type { RefObject } from "react";
import type { View } from "react-native";
import type { ItemLayoutMeasurement } from "./StabilizedItemContainer";
import { useObservedViewHeight } from "./useViewHeightMeasurement.web";

/** Webの仮想セルは高さだけを観測し、最新の一覧モデルへ通知する。 */
export function useCurrentLayoutHandler(
  onLayout: (event: ItemLayoutMeasurement) => void,
  ref: RefObject<React.ComponentRef<typeof View> | null>,
) {
  useObservedViewHeight(ref, (height) => onLayout({ nativeEvent: { layout: { height } } }));
  return undefined;
}
