import { useCallback, useState } from "react";
import { type LayoutChangeEvent, PixelRatio, Platform } from "react-native";

/** Androidでは初回から安全領域内の幅を使い、実測とのずれだけをパネル単位で補正する。 */
export function usePopupPanelWidth(initialWidth: number) {
  const [measurement, setMeasurement] = useState<{ initialWidth: number; width: number }>();
  const onPanelLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      if (!Number.isFinite(width) || width <= 0) return;
      setMeasurement((current) => {
        if (width === initialWidth) return undefined;
        return current?.initialWidth === initialWidth && current.width === width ? current : { initialWidth, width };
      });
    },
    [initialWidth],
  );
  const android = Platform.OS === "android";
  return {
    panelWidth: measurement?.initialWidth === initialWidth ? measurement.width : initialWidth,
    density: android ? PixelRatio.get() : 0,
    onPanelLayout: android ? onPanelLayout : undefined,
  };
}
