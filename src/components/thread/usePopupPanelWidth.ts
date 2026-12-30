import { useCallback, useState } from "react";
import { type LayoutChangeEvent, PixelRatio, Platform } from "react-native";

/** Androidでは初回から安全領域内の幅を使い、実測とのずれだけをパネル単位で補正する。 */
export function usePopupPanelWidth(initialWidth: number) {
  const android = Platform.OS === "android";
  const density = android ? PixelRatio.get() : 0;
  // Dimensionsは倍精度、FabricのonLayoutは単精度。同じ物理幅なら計測キーを変えない。
  const initialPixels = Math.round(initialWidth * density);
  const [measurement, setMeasurement] = useState<{ initialPixels: number; pixels: number }>();
  const onPanelLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const width = event.nativeEvent.layout.width;
      if (!Number.isFinite(width) || width <= 0) return;
      const pixels = Math.round(width * density);
      setMeasurement((current) => {
        if (pixels === initialPixels) return undefined;
        return current?.initialPixels === initialPixels && current.pixels === pixels
          ? current
          : { initialPixels, pixels };
      });
    },
    [density, initialPixels],
  );
  return {
    panelWidth:
      density > 0
        ? (measurement?.initialPixels === initialPixels ? measurement.pixels : initialPixels) / density
        : initialWidth,
    density,
    onPanelLayout: android ? onPanelLayout : undefined,
  };
}
