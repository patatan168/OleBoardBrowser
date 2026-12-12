/** ポップアップ本文の計測幅を実描画のpixel幅へ揃え、末尾に余分な行高が残ることを防ぐ。 */
import { type ComponentProps, useCallback, useState } from "react";
import { type LayoutChangeEvent, PixelRatio, Platform, StyleSheet, View } from "react-native";
import { AsciiArtText } from "./AsciiArtText";

type Props = Omit<ComponentProps<typeof AsciiArtText>, "contentWidth" | "preparedLayout" | "onLayout">;

/** Androidの端数幅による計測時と描画時の折り返し差を、親の実測幅で解消する本文。 */
export function PopupResponseBody({ style, ...props }: Props) {
  const [contentWidth, setContentWidth] = useState(0);
  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const width = PixelRatio.roundToNearestPixel(event.nativeEvent.layout.width);
    if (Number.isFinite(width) && width > 0) {
      setContentWidth((current) => (current === width ? current : width));
    }
  }, []);
  if (Platform.OS !== "android") return <AsciiArtText {...props} style={style} />;

  return (
    <View onLayout={handleLayout} style={styles.container}>
      <AsciiArtText {...props} contentWidth={contentWidth || undefined} style={style} />
    </View>
  );
}

const styles = StyleSheet.create({ container: { width: "100%" } });
