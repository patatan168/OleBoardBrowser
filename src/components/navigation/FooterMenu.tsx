/** 下部または横画面の左右へ、読みやすい文字と十分な押下領域で操作を配置する。 */
import { useState } from "react";
import { ActivityIndicator, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Circle, Line, Path, Polyline, Rect } from "react-native-svg";
import { DecorativeSvg } from "@/components/common/DecorativeSvg";
import { useAppTheme, useAppThemeSettings } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { layoutPhraseLabel } from "@/functions/common/phraseLayout";
import { withColorOpacity } from "@/functions/settings/themeSettings";

type Props = {
  /** 投稿ポップアップなどで上下余白を縮め、ボタンの押下領域は維持する。 */
  dense?: boolean;
  /** 横画面では全閲覧画面の操作を縦一列へ移す。 */
  vertical?: boolean;
  /** 本文の再描画から独立したAndroidのレイヤーに操作ボタンを保持する。 */
  cacheAndroidDrawing?: boolean;
  actions?: FooterMenuAction[];
  displayMode?: "text" | "icon";
  primaryLabel?: string;
  onPrimaryPress?: () => void;
  primaryDisabled?: boolean;
  secondaryLabel?: string;
  onSecondaryPress?: () => void;
  secondaryActive?: boolean;
  secondaryDisabled?: boolean;
  tertiaryLabel?: string;
  onTertiaryPress?: () => void;
  tertiaryDisabled?: boolean;
  utilityLabel?: string;
  onUtilityPress?: () => void;
  utilityDisabled?: boolean;
};

export type FooterMenuAction = {
  key: string;
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  onLongPress?: () => void;
  accessibilityHint?: string;
  active?: boolean;
  disabled?: boolean;
  primary?: boolean;
  icon?: FooterMenuIconName;
  loading?: boolean;
  tone?: "image" | "video";
  weight?: number;
};

/** 上枠に重なる「長押」とボタン本体で同じ地色を使い、文字の下の枠線を隠す。 */
function getButtonSurface(action: FooterMenuAction, isDark: boolean) {
  if (!action.primary && action.active) return isDark ? styles.secondaryButtonActiveDark : styles.secondaryButtonActive;
  if (action.tone === "video") return isDark ? styles.videoButtonDark : styles.videoButton;
  if (action.tone === "image") return isDark ? styles.imageButtonDark : styles.imageButton;
  if (action.primary) return undefined;
  return isDark ? styles.secondaryButtonDark : styles.secondaryButton;
}

export type FooterMenuIconName =
  | "autoScroll"
  | "compose"
  | "create"
  | "first"
  | "history"
  | "image"
  | "latest"
  | "memo"
  | "refresh"
  | "search"
  | "send"
  | "stop"
  | "tree"
  | "simple"
  | "video";

/** フッター操作をテーマ色へ追従する線画SVGで表示する。 */
function FooterMenuIcon({ color, name }: { color: string; name: FooterMenuIconName }) {
  const common = {
    fill: "none",
    stroke: color,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    strokeWidth: 2,
  };
  switch (name) {
    case "autoScroll":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Path {...common} d="M7 6l5 5 5-5M7 13l5 5 5-5" />
        </DecorativeSvg>
      );
    case "stop":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Rect {...common} height={12} rx={2} width={12} x={6} y={6} />
        </DecorativeSvg>
      );
    case "refresh":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Path {...common} d="M20 6v5h-5M4 18v-5h5M6.1 9a7 7 0 0 1 11.7-2.6L20 8M4 16l2.2 1.6A7 7 0 0 0 17.9 15" />
        </DecorativeSvg>
      );
    case "search":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Circle {...common} cx={10.5} cy={10.5} r={6.25} />
          <Line {...common} x1={15.1} x2={20.25} y1={15.1} y2={20.25} />
        </DecorativeSvg>
      );
    case "simple":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Path {...common} d="M3 6h18M3 12h13M3 18h18" />
        </DecorativeSvg>
      );
    case "tree":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Circle {...common} cx={6} cy={6} r={2} />
          <Circle {...common} cx={18} cy={8} r={2} />
          <Circle {...common} cx={18} cy={18} r={2} />
          <Path {...common} d="M8 6h3a3 3 0 0 1 3 3v6a3 3 0 0 0 3 3M14 10a2 2 0 0 1 2-2" />
        </DecorativeSvg>
      );
    case "first":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Line {...common} x1={5} x2={19} y1={4} y2={4} />
          <Polyline {...common} points="7,12 12,7 17,12" />
          <Line {...common} x1={12} x2={12} y1={7} y2={20} />
        </DecorativeSvg>
      );
    case "latest":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Line {...common} x1={5} x2={19} y1={20} y2={20} />
          <Polyline {...common} points="7,12 12,17 17,12" />
          <Line {...common} x1={12} x2={12} y1={4} y2={17} />
        </DecorativeSvg>
      );
    case "history":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Circle {...common} cx={12} cy={12} r={8} />
          <Polyline {...common} points="12,7 12,12 15.5,14" />
          <Path {...common} d="M4.8 5.7H2.5v-2.3" />
        </DecorativeSvg>
      );
    case "create":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Rect {...common} height={16} rx={2} width={16} x={4} y={4} />
          <Line {...common} x1={8} x2={16} y1={12} y2={12} />
          <Line {...common} x1={12} x2={12} y1={8} y2={16} />
        </DecorativeSvg>
      );
    case "compose":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Path {...common} d="M4 20h4l11-11a2.8 2.8 0 0 0-4-4L4 16v4Z" />
          <Line {...common} x1={13.5} x2={17.5} y1={6.5} y2={10.5} />
        </DecorativeSvg>
      );
    case "video":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Rect {...common} height={14} rx={2} width={15} x={3} y={5} />
          <Path {...common} d="m18 10 3-2v8l-3-2" />
        </DecorativeSvg>
      );
    case "image":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Rect {...common} height={16} rx={2} width={18} x={3} y={4} />
          <Circle {...common} cx={8.5} cy={9} r={1.5} />
          <Polyline {...common} points="4.5,18 10,12.5 13,15.5 15.5,13 20,17.5" />
        </DecorativeSvg>
      );
    case "memo":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Rect {...common} height={16} rx={2} width={14} x={6} y={4} />
          <Path {...common} d="M4 8h4m-4 4h4m-4 4h4m3-7h5m-5 4h5m-5 4h3" />
        </DecorativeSvg>
      );
    case "send":
      return (
        <DecorativeSvg height={24} viewBox="0 0 24 24" width={24}>
          <Path {...common} d="m3 11 18-8-8 18-2.5-7.5L3 11Z" />
          <Line {...common} x1={10.5} x2={16} y1={13.5} y2={8} />
        </DecorativeSvg>
      );
  }
}

/**
 * 現在の閲覧画面で利用できる主要操作を下部または左右へ表示する。
 * @param props 操作名と押下処理。
 * @returns フッター操作メニュー。
 */
export function FooterMenu({
  actions,
  dense = false,
  vertical = false,
  cacheAndroidDrawing = false,
  displayMode = "text",
  primaryLabel,
  onPrimaryPress,
  primaryDisabled = false,
  secondaryLabel,
  onSecondaryPress,
  secondaryActive = false,
  secondaryDisabled = false,
  tertiaryLabel,
  onTertiaryPress,
  tertiaryDisabled = false,
  utilityLabel,
  onUtilityPress,
  utilityDisabled = false,
}: Props) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const { settings } = useAppThemeSettings();
  const applySurfaceTheme = customColorsEnabled || backgroundImageVisible;
  const legacyActions: (FooterMenuAction | null)[] = [
    utilityLabel && onUtilityPress
      ? { key: "utility", label: utilityLabel, onPress: onUtilityPress, disabled: utilityDisabled }
      : null,
    secondaryLabel && onSecondaryPress
      ? {
          key: "secondary",
          label: secondaryLabel,
          onPress: onSecondaryPress,
          active: secondaryActive,
          disabled: secondaryDisabled,
        }
      : null,
    tertiaryLabel && onTertiaryPress
      ? { key: "tertiary", label: tertiaryLabel, onPress: onTertiaryPress, disabled: tertiaryDisabled }
      : null,
    primaryLabel && onPrimaryPress
      ? { key: "primary", label: primaryLabel, onPress: onPrimaryPress, disabled: primaryDisabled, primary: true }
      : null,
  ];
  const resolvedActions = actions ?? legacyActions.filter((action): action is FooterMenuAction => action !== null);
  const compact = !vertical && resolvedActions.length >= 4;
  const extraCompact = !vertical && resolvedActions.length >= 5;
  const [footerWidth, setFooterWidth] = useState(0);
  const weight = resolvedActions.reduce((sum, action) => sum + (action.weight ?? 1), 0);
  const available =
    footerWidth -
    styles.footer.paddingHorizontal * 2 -
    (resolvedActions.length - 1) * (compact ? styles.compactFooter.gap : styles.footer.gap);
  const fontScale = Math.min(PixelRatio.getFontScale(), 1.2);
  const fontSize = (
    extraCompact ? styles.extraCompactButtonText : compact ? styles.compactButtonText : styles.buttonText
  ).fontSize;

  if (resolvedActions.length === 0) return null;

  const buttons = resolvedActions.map((action) => {
    const actionColor = action.primary
      ? "#fff"
      : action.tone === "video"
        ? isDark
          ? "#fed7aa"
          : "#c2410c"
        : action.tone === "image"
          ? isDark
            ? "#bfdbfe"
            : "#1d4ed8"
          : action.active
            ? isDark
              ? "#dbeafe"
              : "#1d4ed8"
            : customColorsEnabled
              ? palette.text
              : isDark
                ? "#e2e8f0"
                : "#334155";
    const surface = getButtonSurface(action, isDark);
    const labelWidth = (available * (action.weight ?? 1)) / weight - (action.primary ? 0 : 2);
    const label =
      vertical || (displayMode === "icon" && action.icon)
        ? undefined
        : layoutPhraseLabel(action.label, labelWidth / fontScale, fontSize, "button");
    const content = action.loading ? (
      <ActivityIndicator color={actionColor} size="small" />
    ) : displayMode === "icon" && action.icon ? (
      <FooterMenuIcon color={actionColor} name={action.icon} />
    ) : (
      <Text
        adjustsFontSizeToFit={!vertical}
        maxFontSizeMultiplier={1.2}
        minimumFontScale={vertical ? 1 : 0.6}
        numberOfLines={label?.text.includes("\n") ? 2 : 1}
        style={[
          styles.buttonText,
          label && { fontSize: label.fontSize },
          !action.primary && styles.secondaryButtonText,
          !action.primary && isDark && styles.secondaryButtonTextDark,
          !action.primary && customColorsEnabled && { color: palette.text },
          action.tone && { color: actionColor },
          !action.primary && action.active && styles.secondaryButtonTextActive,
          !action.primary && isDark && action.active && styles.secondaryButtonTextActiveDark,
        ]}
      >
        {label?.text ?? action.label}
      </Text>
    );
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={action.accessibilityLabel ?? action.label}
        accessibilityHint={action.accessibilityHint}
        accessibilityState={{ disabled: action.disabled, selected: action.active }}
        disabled={action.disabled}
        key={action.key}
        onLongPress={action.onLongPress}
        onPress={action.onPress}
        style={({ pressed }) => [
          styles.button,
          { flex: vertical ? 0 : (action.weight ?? 1) },
          vertical && styles.verticalButton,
          vertical && { minHeight: settings.landscapeFooterButtonHeight },
          !action.primary && styles.secondaryBorder,
          surface,
          action.disabled && styles.disabledButton,
          action.primary && pressed && !action.disabled && styles.pressed,
          !action.primary && pressed && !action.disabled && styles.secondaryPressed,
          !action.primary && isDark && pressed && !action.disabled && styles.secondaryPressedDark,
        ]}
      >
        {action.onLongPress ? (
          <>
            {content}
            <Text
              accessible={false}
              numberOfLines={1}
              maxFontSizeMultiplier={1.1}
              style={[
                styles.holdHint,
                { color: actionColor, backgroundColor: surface?.backgroundColor ?? styles.button.backgroundColor },
              ]}
            >
              長押
            </Text>
          </>
        ) : (
          content
        )}
      </Pressable>
    );
  });

  return (
    <View
      onLayout={vertical ? undefined : (event) => setFooterWidth(event.nativeEvent.layout.width)}
      renderToHardwareTextureAndroid={cacheAndroidDrawing && !vertical && !backgroundImageVisible}
      style={[
        styles.footer,
        isDark && styles.footerDark,
        applySurfaceTheme && {
          backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.94 : 1),
        },
        compact && styles.compactFooter,
        dense && styles.denseFooter,
        vertical && styles.verticalFooter,
        vertical && displayMode === "icon" && styles.verticalIconFooter,
      ]}
    >
      {vertical ? (
        <ScrollView contentContainerStyle={styles.verticalActions} showsVerticalScrollIndicator={false}>
          {buttons}
        </ScrollView>
      ) : (
        buttons
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    flexDirection: "row",
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: "#fff",
    borderTopWidth: 1,
    borderTopColor: "#cbd5e1",
  },
  verticalFooter: {
    width: 144,
    flexDirection: "column",
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 8,
    borderTopWidth: 0,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "#64748b",
  },
  verticalIconFooter: { width: 88 },
  verticalActions: { flexGrow: 1, justifyContent: "center", gap: 8 },
  verticalButton: { minHeight: 48, paddingHorizontal: 8 },
  footerDark: { backgroundColor: "#151a23", borderTopColor: "#303846" },
  compactFooter: { gap: 6 },
  denseFooter: { paddingTop: 4, paddingBottom: 4 },
  holdHint: {
    position: "absolute",
    left: 1,
    top: -4,
    fontSize: 9,
    lineHeight: 11,
    includeFontPadding: false,
    fontWeight: "700",
    paddingHorizontal: 2,
    borderRadius: 4,
  },
  button: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  pressed: { backgroundColor: "#1d4ed8" },
  secondaryBorder: { borderWidth: 1 },
  secondaryButton: {
    backgroundColor: "#f8fafc",
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
  },
  secondaryButtonDark: { backgroundColor: "#202631", borderColor: "#64748b" },
  videoButton: { borderColor: "#ea580c", backgroundColor: "#fff7ed" },
  videoButtonDark: { borderColor: "#fb923c", backgroundColor: "#431407" },
  imageButton: { borderColor: "#2563eb", backgroundColor: "#eff6ff" },
  imageButtonDark: { borderColor: "#60a5fa", backgroundColor: "#172554" },
  secondaryButtonActive: { backgroundColor: "#dbeafe", borderColor: "#2563eb" },
  secondaryButtonActiveDark: { backgroundColor: "#172554", borderColor: "#60a5fa" },
  secondaryPressed: { backgroundColor: "#e2e8f0" },
  secondaryPressedDark: { backgroundColor: "#475569" },
  disabledButton: { opacity: 0.5 },
  buttonText: { textAlign: "center", maxWidth: "100%", color: "#fff", fontSize: 16, fontWeight: "700" },
  compactButtonText: { fontSize: 13 },
  extraCompactButtonText: { fontSize: 11 },
  secondaryButtonText: { color: "#334155" },
  secondaryButtonTextDark: { color: "#e2e8f0" },
  secondaryButtonTextActive: { color: "#1d4ed8" },
  secondaryButtonTextActiveDark: { color: "#dbeafe" },
});
