import type { LayoutChangeEvent } from "react-native";

/** ネイティブのレイアウト確定時に、ヘッダーの自然高を通知する。 */
export function useViewHeightMeasurement(onHeightChange?: (height: number) => void) {
  return {
    onLayout: onHeightChange
      ? (event: LayoutChangeEvent) => onHeightChange(event.nativeEvent.layout.height)
      : undefined,
  };
}
