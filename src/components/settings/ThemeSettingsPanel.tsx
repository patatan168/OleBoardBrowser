/** 配色・背景画像・システムバーの表示設定を編集する。 */
import { Host, Switch as NativeSwitch } from "@expo/ui";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { NumericStepper } from "@/components/common/NumericStepper";
import { SettingChoiceIndicator } from "@/components/settings/SettingChoiceIndicator";
import { SettingsLoadState } from "@/components/settings/SettingsLoadState";
import { useAppTheme, useAppThemeSettings } from "@/components/theme/AppThemeProvider";
import {
  DEFAULT_THEME_PALETTES,
  LANDSCAPE_BUTTON_HEIGHT_MAX,
  LANDSCAPE_BUTTON_HEIGHT_MIN,
  LANDSCAPE_BUTTON_HEIGHT_STEP,
  type LandscapeFooterPosition,
  normalizeHexColor,
  resolveThemeStateSurfaceColor,
  type ScreenOrientationMode,
  type ThemeMode,
  type ThemePalette,
  type ThemeVariant,
  VISITED_SURFACE_COLORS,
  withColorOpacity,
} from "@/functions/settings/themeSettings";

const THEME_OPTIONS: { value: ThemeMode; label: string; description: string }[] = [
  { value: "automatic", label: "自動", description: "端末のライト・ダーク設定に合わせます" },
  { value: "light", label: "ライト", description: "常に明るい配色で表示します" },
  { value: "dark", label: "ダーク", description: "常に暗い配色で表示します" },
];

const OUTER_THEME_OPTIONS: typeof THEME_OPTIONS = [
  { value: "automatic", label: "自動", description: "表示テーマと同じ配色にします" },
  { value: "light", label: "ライト", description: "外周を明るくし、文字とアイコンを暗色にします" },
  { value: "dark", label: "ダーク", description: "外周を暗くし、文字とアイコンを明色にします" },
];

const ORIENTATION_OPTIONS = [
  { value: "portrait", label: "縦固定（標準）" },
  { value: "landscape", label: "横固定" },
  { value: "automatic", label: "自動回転" },
] as const;

const LANDSCAPE_FOOTER_OPTIONS = [
  { value: "left", label: "左" },
  { value: "right", label: "右（標準）" },
  { value: "bottom", label: "下" },
] as const;

const THEME_VARIANT_OPTIONS: readonly { value: ThemeVariant; label: string }[] = [
  { value: "light", label: "ライト配色" },
  { value: "dark", label: "ダーク配色" },
];

const PALETTE_FIELDS: readonly { key: keyof ThemePalette; label: string; description: string }[] = [
  { key: "background", label: "背景", description: "画面全体の背景色" },
  { key: "surface", label: "コンテンツ面", description: "一覧やレスなどの面の色" },
  { key: "text", label: "主要文字", description: "本文や見出しの文字色" },
  { key: "secondaryText", label: "補助文字", description: "日時や説明などの文字色" },
  { key: "link", label: "リンク", description: "リンクや主な操作の文字色" },
];

type ThemeModeOptionsProps<T extends string> = {
  groupLabel: string;
  isDark: boolean;
  options: readonly { value: T; label: string; description?: string }[];
  value: T;
  onChange: (mode: T) => void;
};

type PaletteColorInputProps = {
  disabled: boolean;
  isDark: boolean;
  label: string;
  description: string;
  value: string;
  onCommit: (color: string) => Promise<boolean>;
  onInvalid: () => void;
};

/** 表示テーマまたは外周テーマの3択を共通レイアウトで表示する。 */
function ThemeModeOptions<T extends string>({
  groupLabel,
  isDark,
  options,
  value,
  onChange,
}: ThemeModeOptionsProps<T>) {
  return options.map((option) => {
    const selected = value === option.value;
    return (
      <Pressable
        accessibilityLabel={`${groupLabel}を${option.label}にする`}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        key={option.value}
        onPress={() => onChange(option.value)}
        style={({ pressed }) => [
          styles.option,
          isDark && styles.optionDark,
          selected && styles.selectedOption,
          isDark && selected && styles.selectedOptionDark,
          pressed && styles.pressed,
        ]}
      >
        <View
          style={styles.indicator}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <SettingChoiceIndicator selected={selected} isDark={isDark} />
        </View>
        <View style={styles.copy}>
          <Text style={[styles.label, isDark && styles.textDark]}>{option.label}</Text>
          {option.description ? (
            <Text style={[styles.description, isDark && styles.secondaryTextDark]}>{option.description}</Text>
          ) : null}
        </View>
      </Pressable>
    );
  });
}

/** 選択肢と補足説明を同じカード内に表示する。 */
function ThemeModeCard<T extends string>({
  description,
  ...options
}: ThemeModeOptionsProps<T> & { description: string }) {
  const { groupLabel, isDark } = options;
  return (
    <View style={[styles.card, isDark && styles.cardDark]}>
      <Text style={[styles.heading, isDark && styles.textDark]}>{groupLabel}</Text>
      <ThemeModeOptions {...options} />
      <Text style={[styles.cardDescription, isDark && styles.secondaryTextDark]}>{description}</Text>
    </View>
  );
}

/** 16進色を編集中はローカル保持し、確定時だけ正規化して保存する。 */
function PaletteColorInput({
  disabled,
  isDark,
  label,
  description,
  value,
  onCommit,
  onInvalid,
}: PaletteColorInputProps) {
  const [input, setInput] = useState(value);
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!dirtyRef.current) setInput(value);
  }, [value]);

  /** 入力色を検証し、有効な場合だけ6桁表記で保存する。 */
  const commit = async () => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const normalized = normalizeHexColor(input);
    if (!normalized) {
      setInput(value);
      onInvalid();
      return;
    }
    setInput(normalized);
    if (normalized !== value && !(await onCommit(normalized))) setInput(value);
  };

  const previewColor = normalizeHexColor(input) ?? value;
  // AndroidはAppearance変更後に既存ScrollView内のText描画が消えるため、テーマ切替時だけネイティブViewを作り直す。
  return (
    <View style={[styles.colorRow, isDark && styles.colorRowDark, disabled && styles.disabledSection]}>
      <View style={styles.colorCopy}>
        <Text style={[styles.colorLabel, isDark && styles.textDark]}>{label}</Text>
        <Text style={[styles.description, isDark && styles.secondaryTextDark]}>{description}</Text>
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no"
        style={[styles.swatch, { backgroundColor: previewColor }]}
      />
      {disabled ? (
        <Text
          accessibilityLabel={`${label}の色`}
          style={[styles.colorInput, isDark && styles.colorInputDark, isDark && styles.textDark]}
        >
          {input}
        </Text>
      ) : (
        <TextInput
          accessibilityLabel={`${label}の色`}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={7}
          onBlur={() => void commit()}
          onChangeText={(nextInput) => {
            dirtyRef.current = true;
            setInput(nextInput);
          }}
          onSubmitEditing={() => void commit()}
          returnKeyType="done"
          selectTextOnFocus
          style={[styles.colorInput, isDark && styles.colorInputDark, isDark && styles.textDark]}
          value={input}
        />
      )}
    </View>
  );
}

/** ライト・ダーク・端末連動、自由配色、背景画像を設定する。 */
export function ThemeSettingsPanel() {
  const { palette, resolvedTheme, isDark } = useAppTheme();
  const {
    settings,
    themeLoadState,
    reloadThemeSettings,
    mode,
    outerMode,
    backgroundImageUri,
    hasBackgroundImage,
    setMode,
    setOuterMode,
    setLandscapeFooterPosition,
    setLandscapeButtonHeight,
    setScreenOrientation,
    setFullscreenEnabled,
    setCustomColorsEnabled,
    setCustomPalette,
    setBackgroundImageOpacity,
    setResponseSurfaceOpacity,
    setVisitedSurfaceOpacity,
    setBackgroundImage,
    removeBackgroundImage,
  } = useAppThemeSettings();
  const [editingVariant, setEditingVariant] = useState<ThemeVariant>(resolvedTheme);
  const [imageBusy, setImageBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editingPalette = settings.customPalettes[editingVariant];
  const previewBackgroundImageVisible = Boolean(
    hasBackgroundImage && backgroundImageUri && settings.backgroundImageOpacity > 0,
  );

  useEffect(() => {
    setEditingVariant(resolvedTheme);
  }, [resolvedTheme]);

  /** 設定保存を実行し、失敗時は操作対象に合ったエラーを表示する。 */
  const saveSetting = async (operation: () => Promise<void>, fallbackMessage: string) => {
    setError(null);
    try {
      await operation();
      return true;
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : fallbackMessage);
      return false;
    }
  };

  /** 表示テーマを即時反映して保存する。 */
  const changeMode = (nextMode: ThemeMode) => saveSetting(() => setMode(nextMode), "テーマ設定を保存できませんでした");

  /** 外周テーマを即時反映して保存する。 */
  const changeOuterMode = (nextMode: ThemeMode) =>
    saveSetting(() => setOuterMode(nextMode), "外周テーマ設定を保存できませんでした");

  /** 自由配色の有効・無効を保存する。 */
  const changeCustomColorsEnabled = (enabled: boolean) =>
    saveSetting(() => setCustomColorsEnabled(enabled), "自由配色の設定を保存できませんでした");

  /** 編集中テーマの一色だけを置き換えて保存する。 */
  const changePaletteColor = (key: keyof ThemePalette, color: string) =>
    saveSetting(() => setCustomPalette(editingVariant, { [key]: color }), "配色を保存できませんでした");

  /** 編集中のライトまたはダーク配色を標準値へ戻す。 */
  const resetPalette = () =>
    saveSetting(
      () => setCustomPalette(editingVariant, DEFAULT_THEME_PALETTES[editingVariant]),
      "標準の配色へ戻せませんでした",
    );

  /** 端末またはブラウザーで画像を1枚選び、永続背景画像として保存する。 */
  const chooseBackgroundImage = async () => {
    setError(null);
    setImageBusy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: false,
        allowsMultipleSelection: false,
        quality: 1,
      });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) throw new Error("背景画像を選択できませんでした");
      await setBackgroundImage({
        uri: asset.uri,
        fileName: asset.fileName,
        fileSize: asset.fileSize,
        mimeType: asset.mimeType,
        webFile: Platform.OS === "web" ? (asset.file ?? null) : null,
      });
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : "背景画像を保存できませんでした");
    } finally {
      setImageBusy(false);
    }
  };

  /** 保存済み背景画像だけを削除し、背景色表示へ戻す。 */
  const deleteBackgroundImage = async () => {
    setError(null);
    setImageBusy(true);
    try {
      await removeBackgroundImage();
    } catch (reason) {
      setError(reason instanceof Error && reason.message ? reason.message : "背景画像を削除できませんでした");
    } finally {
      setImageBusy(false);
    }
  };

  if (themeLoadState.status !== "ready") {
    return (
      <SettingsLoadState
        message={themeLoadState.status === "failed" ? themeLoadState.message : null}
        retry={reloadThemeSettings}
      />
    );
  }

  return (
    <ScrollView
      key={Platform.OS === "android" ? resolvedTheme : "stable"}
      style={[styles.scroller, isDark && styles.containerDark]}
    >
      <View style={styles.container}>
        <ThemeModeCard<ScreenOrientationMode>
          groupLabel="画面の向き"
          isDark={isDark}
          options={ORIENTATION_OPTIONS}
          value={settings.screenOrientation}
          onChange={(value) => void saveSetting(() => setScreenOrientation(value), "画面の向きを変更できませんでした")}
          description="自動回転は端末の向きに合わせます。"
        />
        <ThemeModeCard<LandscapeFooterPosition>
          groupLabel="横画面のフッター位置"
          isDark={isDark}
          options={LANDSCAPE_FOOTER_OPTIONS}
          value={settings.landscapeFooterPosition}
          onChange={(value) =>
            void saveSetting(() => setLandscapeFooterPosition(value), "フッター位置を保存できませんでした")
          }
          description="板一覧・スレッド一覧・履歴・レス表示に共通で適用します。縦画面では下に表示します。"
        />
        <View style={[styles.card, isDark && styles.cardDark]}>
          <Text style={[styles.heading, isDark && styles.textDark]}>横画面のボタンの高さ</Text>
          {(
            [
              { target: "header", label: "横画面の上部ボタンの高さ", value: settings.landscapeHeaderButtonHeight },
              { target: "footer", label: "左右フッターボタンの高さ", value: settings.landscapeFooterButtonHeight },
            ] as const
          ).map(({ target, label, value }) => (
            <View key={target} style={styles.buttonHeightRow}>
              <Text style={[styles.buttonHeightLabel, isDark && styles.textDark]}>{label}</Text>
              <NumericStepper
                value={value}
                minimum={LANDSCAPE_BUTTON_HEIGHT_MIN}
                maximum={LANDSCAPE_BUTTON_HEIGHT_MAX}
                step={LANDSCAPE_BUTTON_HEIGHT_STEP}
                suffix="dp"
                decreaseLabel={`${label}を小さくする`}
                increaseLabel={`${label}を大きくする`}
                inputLabel={label}
                onCommit={(height) =>
                  void saveSetting(() => setLandscapeButtonHeight(target, height), "ボタンの高さを保存できませんでした")
                }
              />
            </View>
          ))}
          <Text style={[styles.cardDescription, isDark && styles.secondaryTextDark]}>
            標準48dp、36〜96dp。上部の高さを増やすとヘッダーも広がります。左右フッターは文字に合わせて高くなる場合があります。
          </Text>
        </View>
        <View style={[styles.card, isDark && styles.cardDark]}>
          <Text style={[styles.heading, isDark && styles.textDark]}>表示テーマ</Text>
          <ThemeModeOptions
            groupLabel="表示テーマ"
            isDark={isDark}
            options={THEME_OPTIONS}
            value={mode}
            onChange={(nextMode) => void changeMode(nextMode)}
          />
        </View>

        <View style={[styles.card, isDark && styles.cardDark]}>
          <View style={styles.sectionHeadingRow}>
            <View style={styles.sectionHeadingCopy}>
              <Text style={[styles.inlineHeading, isDark && styles.textDark]}>自由配色</Text>
              <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
                背景、コンテンツ面、文字、リンクの色をライト・ダーク別に設定します。
              </Text>
            </View>
            <Switch
              accessibilityLabel="自由配色を使用する"
              onValueChange={(enabled) => void changeCustomColorsEnabled(enabled)}
              trackColor={{ false: "#cbd5e1", true: "#93c5fd" }}
              thumbColor={settings.customColorsEnabled ? "#2563eb" : "#f8fafc"}
              value={settings.customColorsEnabled}
            />
          </View>
          <View accessibilityRole="radiogroup" style={styles.variantTabs}>
            {THEME_VARIANT_OPTIONS.map((option) => {
              const selected = editingVariant === option.value;
              return (
                <Pressable
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  key={option.value}
                  onPress={() => setEditingVariant(option.value)}
                  style={({ pressed }) => [
                    styles.variantTab,
                    isDark && styles.variantTabDark,
                    selected && styles.variantTabSelected,
                    isDark && selected && styles.variantTabSelectedDark,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.variantTabText,
                      isDark && styles.textDark,
                      selected && styles.variantTabTextSelected,
                      isDark && selected && styles.variantTabTextSelectedDark,
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={[styles.paletteFields, isDark && styles.paletteFieldsDark]}>
            {PALETTE_FIELDS.map((field) => (
              <PaletteColorInput
                key={`${editingVariant}-${field.key}`}
                disabled={!settings.customColorsEnabled}
                isDark={isDark}
                label={field.label}
                description={field.description}
                value={editingPalette[field.key]}
                onCommit={(color) => changePaletteColor(field.key, color)}
                onInvalid={() => setError("色は #RGB または #RRGGBB で入力してください")}
              />
            ))}
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={!settings.customColorsEnabled}
            onPress={() => void resetPalette()}
            style={({ pressed }) => [
              styles.resetButton,
              isDark && styles.secondaryButtonDark,
              pressed && styles.pressed,
              !settings.customColorsEnabled && styles.disabledButton,
            ]}
          >
            <Text style={[styles.secondaryButtonText, isDark && styles.textDark]}>この配色を標準に戻す</Text>
          </Pressable>
        </View>

        <View style={[styles.card, isDark && styles.cardDark]}>
          <Text style={[styles.heading, isDark && styles.textDark]}>背景画像</Text>
          <Text style={[styles.cardDescription, isDark && styles.secondaryTextDark]}>
            端末またはブラウザーから25MB以下の画像を1枚選び、画面の背景に表示します。画像本体は設定バックアップに含まれません。
          </Text>
          <View
            accessibilityLabel="背景画像とレス・既読表示の合成プレビュー"
            pointerEvents="none"
            style={[styles.imagePreview, { backgroundColor: palette.background }]}
          >
            {hasBackgroundImage && backgroundImageUri ? (
              <Image
                accessibilityLabel="選択中の背景画像"
                contentFit="cover"
                source={{ uri: backgroundImageUri }}
                style={[styles.imagePreviewContent, { opacity: settings.backgroundImageOpacity }]}
              />
            ) : null}
            <View style={styles.compositePreviewContent}>
              <Text
                style={[
                  styles.previewTitle,
                  {
                    color: palette.text,
                    backgroundColor: previewBackgroundImageVisible
                      ? withColorOpacity(palette.surface, 0.84)
                      : palette.surface,
                  },
                ]}
              >
                合成プレビュー
              </Text>
              <View
                style={[
                  styles.previewResponse,
                  {
                    backgroundColor: previewBackgroundImageVisible
                      ? withColorOpacity(palette.surface, settings.responseSurfaceOpacity)
                      : palette.surface,
                  },
                ]}
              >
                <Text style={[styles.previewMeta, { color: palette.secondaryText }]}>1 名無しさん 12:34:56</Text>
                <Text style={[styles.previewBody, { color: palette.text }]}>レス本文はこのように表示されます。</Text>
              </View>
              <View
                style={[
                  styles.previewVisited,
                  {
                    backgroundColor: resolveThemeStateSurfaceColor(
                      VISITED_SURFACE_COLORS[resolvedTheme],
                      previewBackgroundImageVisible,
                      settings.visitedSurfaceOpacity,
                    ),
                  },
                ]}
              >
                <Text style={[styles.previewVisitedText, { color: palette.text }]}>既読のスレッド</Text>
                <Text style={[styles.previewMeta, { color: palette.secondaryText }]}>123レス</Text>
              </View>
            </View>
          </View>
          {!hasBackgroundImage || !backgroundImageUri ? (
            <Text style={[styles.noImage, isDark && styles.secondaryTextDark]}>
              {hasBackgroundImage
                ? "保存済みの背景画像を読み込めませんでした。変更または削除できます。"
                : "背景画像は設定されていません"}
            </Text>
          ) : null}
          <View style={styles.imageActions}>
            <Pressable
              accessibilityRole="button"
              disabled={imageBusy}
              onPress={() => void chooseBackgroundImage()}
              style={({ pressed }) => [
                styles.primaryButton,
                pressed && styles.pressed,
                imageBusy && styles.disabledButton,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {imageBusy ? "処理中…" : hasBackgroundImage ? "背景画像を変更" : "背景画像を選ぶ"}
              </Text>
            </Pressable>
            {hasBackgroundImage ? (
              <Pressable
                accessibilityRole="button"
                disabled={imageBusy}
                onPress={() => void deleteBackgroundImage()}
                style={({ pressed }) => [
                  styles.deleteButton,
                  isDark && styles.deleteButtonDark,
                  pressed && styles.pressed,
                  imageBusy && styles.disabledButton,
                ]}
              >
                <Text style={[styles.deleteButtonText, isDark && styles.deleteButtonTextDark]}>削除</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.opacitySetting}>
            <Text style={[styles.colorLabel, isDark && styles.textDark]}>背景画像の濃さ</Text>
            <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
              0%で透明、100%で元の濃さになります。文字の読みやすさに合わせて調整してください。
            </Text>
            <NumericStepper
              value={Math.round(settings.backgroundImageOpacity * 100)}
              minimum={0}
              maximum={100}
              step={5}
              suffix="%"
              decreaseLabel="背景画像を薄くする"
              increaseLabel="背景画像を濃くする"
              inputLabel="背景画像の濃さ"
              onCommit={(opacity) =>
                void saveSetting(() => setBackgroundImageOpacity(opacity / 100), "背景画像の濃さを保存できませんでした")
              }
            />
          </View>
          <View style={styles.opacitySetting}>
            <Text style={[styles.colorLabel, isDark && styles.textDark]}>レス背景の不透明度</Text>
            <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
              背景画像の使用中に、レス本文の背景をどの程度残すか設定します。
            </Text>
            <NumericStepper
              value={Math.round(settings.responseSurfaceOpacity * 100)}
              minimum={0}
              maximum={100}
              step={5}
              suffix="%"
              decreaseLabel="レス背景を透明にする"
              increaseLabel="レス背景を不透明にする"
              inputLabel="レス背景の不透明度"
              onCommit={(opacity) =>
                void saveSetting(
                  () => setResponseSurfaceOpacity(opacity / 100),
                  "レス背景の不透明度を保存できませんでした",
                )
              }
            />
          </View>
          <View style={styles.opacitySetting}>
            <Text style={[styles.colorLabel, isDark && styles.textDark]}>既読背景の不透明度</Text>
            <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
              背景画像の使用中に、既読の板・スレッド背景をどの程度残すか設定します。
            </Text>
            <NumericStepper
              value={Math.round(settings.visitedSurfaceOpacity * 100)}
              minimum={0}
              maximum={100}
              step={5}
              suffix="%"
              decreaseLabel="既読背景を透明にする"
              increaseLabel="既読背景を不透明にする"
              inputLabel="既読背景の不透明度"
              onCommit={(opacity) =>
                void saveSetting(
                  () => setVisitedSurfaceOpacity(opacity / 100),
                  "既読背景の不透明度を保存できませんでした",
                )
              }
            />
          </View>
        </View>

        {Platform.OS === "android" ? (
          <View style={[styles.card, isDark && styles.cardDark]}>
            <View style={styles.opacitySetting}>
              <Text style={[styles.label, isDark && styles.textDark]}>フルスクリーン</Text>
              <Host matchContents={{ vertical: true }} style={{ width: 64 }} colorScheme={isDark ? "dark" : "light"}>
                <NativeSwitch
                  value={settings.fullscreenEnabled}
                  onValueChange={(enabled) =>
                    void saveSetting(() => setFullscreenEnabled(enabled), "フルスクリーン設定を保存できませんでした")
                  }
                />
              </Host>
              <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
                ステータスバーとナビゲーションバーを隠します。画面端からスワイプすると一時表示できます。
              </Text>
            </View>
          </View>
        ) : null}

        <View style={[styles.card, isDark && styles.cardDark]}>
          <Text style={[styles.heading, isDark && styles.textDark]}>外周・システムバー</Text>
          <Text style={[styles.cardDescription, isDark && styles.secondaryTextDark]}>
            ステータスバーの背景と文字色を設定します。自動では表示テーマと同じ配色になります。
          </Text>
          <ThemeModeOptions
            groupLabel="外周テーマ"
            isDark={isDark}
            options={OUTER_THEME_OPTIONS}
            value={outerMode}
            onChange={(nextMode) => void changeOuterMode(nextMode)}
          />
        </View>
        {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroller: { flex: 1, backgroundColor: "#f8fafc" },
  container: { padding: 16, gap: 14 },
  containerDark: { backgroundColor: "#0b0f16" },
  card: { overflow: "hidden", borderRadius: 16, backgroundColor: "#fff" },
  buttonHeightRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  buttonHeightLabel: { flexShrink: 1, color: "#111827", fontSize: 16, fontWeight: "600" },
  cardDark: { backgroundColor: "#171c26", borderWidth: 1, borderColor: "#303846" },
  heading: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    color: "#111827",
    fontSize: 17,
    fontWeight: "700",
  },
  inlineHeading: { color: "#111827", fontSize: 17, fontWeight: "700" },
  cardDescription: { paddingHorizontal: 16, paddingBottom: 8, color: "#64748b", fontSize: 12, lineHeight: 18 },
  sectionHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
  },
  sectionHeadingCopy: { flex: 1, minWidth: 0, gap: 4 },
  option: { minHeight: 68, flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10 },
  optionDark: { backgroundColor: "#171c26" },
  selectedOption: { backgroundColor: "#eff6ff" },
  selectedOptionDark: { backgroundColor: "#172554" },
  pressed: { opacity: 0.72 },
  indicator: { marginRight: 14 },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  label: { color: "#111827", fontSize: 16, fontWeight: "600" },
  description: { color: "#64748b", fontSize: 12, lineHeight: 17 },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  variantTabs: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
  variantTab: {
    flex: 1,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    backgroundColor: "#f8fafc",
  },
  variantTabDark: { borderColor: "#475569", backgroundColor: "#202631" },
  variantTabSelected: { borderColor: "#2563eb", backgroundColor: "#dbeafe" },
  variantTabSelectedDark: { borderColor: "#60a5fa", backgroundColor: "#172554" },
  variantTabText: { color: "#475569", fontSize: 13, fontWeight: "700" },
  variantTabTextSelected: { color: "#1d4ed8" },
  variantTabTextSelectedDark: { color: "#bfdbfe" },
  paletteFields: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "#cbd5e1" },
  paletteFieldsDark: { borderTopColor: "#303846" },
  colorRow: {
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  colorRowDark: { borderBottomColor: "#303846" },
  disabledSection: { opacity: 0.5 },
  colorCopy: { flex: 1, minWidth: 0, gap: 2 },
  colorLabel: { color: "#111827", fontSize: 14, fontWeight: "700" },
  swatch: { width: 32, height: 32, borderWidth: 1, borderColor: "#94a3b8", borderRadius: 8 },
  colorInput: {
    width: 96,
    height: 40,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#94a3b8",
    borderRadius: 8,
    color: "#111827",
    backgroundColor: "#fff",
    fontSize: 14,
    textAlignVertical: "center",
  },
  colorInputDark: { borderColor: "#475569", backgroundColor: "#202631" },
  resetButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    margin: 16,
    paddingHorizontal: 16,
    borderRadius: 9,
    backgroundColor: "#e2e8f0",
  },
  secondaryButtonDark: { backgroundColor: "#303846" },
  secondaryButtonText: { color: "#111827", fontWeight: "700" },
  imagePreview: {
    height: 220,
    overflow: "hidden",
    marginHorizontal: 16,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: "#94a3b8",
    borderRadius: 12,
  },
  imagePreviewContent: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  compositePreviewContent: { flex: 1, justifyContent: "center", gap: 10, padding: 14 },
  previewTitle: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    fontSize: 13,
    fontWeight: "800",
  },
  previewResponse: { gap: 5, padding: 10, borderRadius: 8 },
  previewVisited: {
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 10,
    borderLeftWidth: 4,
    borderLeftColor: "#60a5fa",
    borderRadius: 7,
  },
  previewVisitedText: { flex: 1, fontSize: 13, fontWeight: "700" },
  previewMeta: { fontSize: 11 },
  previewBody: { fontSize: 13, lineHeight: 19 },
  noImage: { paddingHorizontal: 16, paddingVertical: 12, color: "#64748b", fontSize: 13 },
  imageActions: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  primaryButton: {
    minHeight: 44,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 9,
    backgroundColor: "#2563eb",
  },
  primaryButtonText: { color: "#fff", fontWeight: "700" },
  deleteButton: {
    minWidth: 74,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#dc2626",
    borderRadius: 9,
    backgroundColor: "#fff",
  },
  deleteButtonDark: { borderColor: "#f87171", backgroundColor: "#171c26" },
  deleteButtonText: { color: "#b91c1c", fontWeight: "700" },
  deleteButtonTextDark: { color: "#fca5a5" },
  disabledButton: { opacity: 0.45 },
  opacitySetting: { gap: 7, padding: 16, paddingTop: 8 },
  error: { padding: 16, color: "#b91c1c" },
  errorDark: { color: "#fca5a5" },
});
