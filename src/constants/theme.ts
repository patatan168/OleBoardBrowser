/**
 * Below are the colors that are used in the app. The colors are defined in the light and dark mode.
 * There are many other ways to style your app. For example, [Nativewind](https://www.nativewind.dev/), [Tamagui](https://tamagui.dev/), [unistyles](https://reactnativeunistyles.vercel.app), etc.
 */

import "@/global.css";

import { Platform } from "react-native";
import { LIGHT_MODE_CONTRAST_COLORS } from "./contrastColors";

export const Colors = {
  light: {
    text: "#000000",
    background: "#ffffff",
    backgroundElement: "#F0F0F3",
    backgroundSelected: "#E0E1E6",
    textSecondary: "#60646C",
  },
  dark: {
    text: "#ffffff",
    background: "#000000",
    backgroundElement: "#212225",
    backgroundSelected: "#2E3135",
    textSecondary: "#B0B4BA",
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/** 画面と全画面モーダルの外側を統一する背景色。 */
export const APP_BACKGROUND_COLORS = {
  light: "#f8fafc",
  dark: "#000000",
} as const;

/** 白背景の入力欄でOSの配色に左右されず読めるPlaceholder色。 */
export const INPUT_PLACEHOLDER_COLOR = LIGHT_MODE_CONTRAST_COLORS.secondaryText;

/** 通常背景とダーク背景で十分な視認性を持つ操作リンク色。 */
export const LINK_COLORS = {
  light: "#2563eb",
  dark: "#60a5fa",
} as const;

/** 同じ投稿者のレス一覧を開く名前・ワッチョイ・IDリンクの配色。 */
export const IDENTITY_LINK_COLORS = {
  light: "#2563eb",
  dark: "#93c5fd",
} as const;

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: "system-ui",
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: "ui-serif",
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: "ui-rounded",
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: "ui-monospace",
  },
  default: {
    sans: "normal",
    serif: "serif",
    rounded: "normal",
    mono: "monospace",
  },
  web: {
    sans: "var(--font-display)",
    serif: "var(--font-serif)",
    rounded: "var(--font-rounded)",
    mono: "var(--font-mono)",
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
