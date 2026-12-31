/** 元画像を変更せず、ビューアー内の表示にだけ回転と色調補正を適用する。 */
import type { ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";

export const DEFAULT_ADJUSTMENTS = { rotation: 0, brightness: 100, contrast: 100 };
export type ImageAdjustments = typeof DEFAULT_ADJUSTMENTS;

/** 色調補正を保ったまま、指定方向に90度回転する。 */
export function rotateImage(value: ImageAdjustments, direction: "right" | "left") {
  return { ...value, rotation: (value.rotation + (direction === "right" ? 90 : 270)) % 360 };
}

/** 背景や読み込み表示に色補正をかけないよう、画像本体にだけ渡す。 */
export function getImageAdjustmentStyle({
  brightness,
  contrast,
}: ImageAdjustments): Pick<ViewStyle, "filter"> | undefined {
  if (brightness === 100 && contrast === 100) return undefined;
  return {
    filter:
      Platform.OS === "web"
        ? `brightness(${brightness}%) contrast(${contrast}%)`
        : [{ brightness: brightness / 100 }, { contrast: contrast / 100 }],
  };
}

/** 回転後の表示枠を中央に合わせ、パンやピンチの座標系を画面の向きに保つ。 */
export function ImagePresentation({
  width,
  height,
  adjustments,
  children,
}: {
  width: number;
  height: number;
  adjustments: ImageAdjustments;
  children: ReactNode;
}) {
  const { rotation } = adjustments;
  const swap = rotation % 180 !== 0;
  return (
    <View
      style={{
        width: swap ? height : width,
        height: swap ? width : height,
        position: "absolute",
        left: swap ? (width - height) / 2 : 0,
        top: swap ? (height - width) / 2 : 0,
        transform: rotation ? [{ rotate: `${rotation}deg` }] : undefined,
      }}
    >
      {children}
    </View>
  );
}

/** 90度単位の回転と10%単位の調整を、画像を見ながら操作できるようにする。 */
export function ImageAdjustmentControls({
  value,
  onChange,
}: {
  value: ImageAdjustments;
  onChange: (next: ImageAdjustments) => void;
}) {
  const button = (label: string, text: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.action}>{text}</Text>
    </Pressable>
  );
  const control = (field: "brightness" | "contrast", label: string) => (
    <View style={styles.row}>
      {button(`${label}を下げる`, "−", () => onChange({ ...value, [field]: value[field] - 10 }), value[field] <= 10)}
      <View style={styles.readout}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{value[field]}%</Text>
      </View>
      {button(`${label}を上げる`, "＋", () => onChange({ ...value, [field]: value[field] + 10 }), value[field] >= 200)}
    </View>
  );
  return (
    <View style={styles.panel}>
      <View style={styles.row}>
        {button("左に90度回転", "↶", () => onChange(rotateImage(value, "left")))}
        <Text style={styles.value}>{value.rotation}°</Text>
        {button("右に90度回転", "↷", () => onChange(rotateImage(value, "right")))}
      </View>
      {control("brightness", "明るさ")}
      {control("contrast", "コントラスト")}
      {button("画像調整をリセット", "リセット", () => onChange(DEFAULT_ADJUSTMENTS))}
    </View>
  );
}
const styles = StyleSheet.create({
  panel: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 3 },
  button: {
    backgroundColor: "#1e293b",
    borderRadius: 8,
    minWidth: 40,
    minHeight: 42,
    paddingHorizontal: 6,
    justifyContent: "center",
    alignItems: "center",
  },
  disabled: { opacity: 0.4 },
  action: { color: "#93c5fd", fontSize: 16, fontWeight: "700" },
  readout: { minWidth: 64, alignItems: "center" },
  label: { fontSize: 11, color: "#cbd5e1" },
  value: { fontSize: 14, color: "#fff", fontVariant: ["tabular-nums"], minWidth: 36, textAlign: "center" },
});
