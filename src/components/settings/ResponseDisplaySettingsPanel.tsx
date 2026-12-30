/** レスの文字・行高・余白の設定をプレビュー付きで表示する。 */
import { Host, Switch as NativeSwitch } from "@expo/ui";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { NumericStepper } from "@/components/common/NumericStepper";
import { ResponseDisplayPreview } from "@/components/settings/ResponseDisplayPreview";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import {
  DEFAULT_INTERACTION_SETTINGS,
  type InteractionSettings,
  LONG_RESPONSE_THRESHOLD_STEP,
  MAX_LONG_RESPONSE_THRESHOLD,
  MAX_RESPONSE_BODY_FONT_SIZE,
  MAX_RESPONSE_BODY_LINE_HEIGHT,
  MAX_RESPONSE_BODY_TOP_MARGIN,
  MAX_RESPONSE_HEADER_FONT_SIZE,
  MAX_RESPONSE_HEADER_LINE_HEIGHT,
  MAX_RESPONSE_HORIZONTAL_PADDING,
  MAX_RESPONSE_VERTICAL_PADDING,
  MIN_LONG_RESPONSE_THRESHOLD,
  MIN_RESPONSE_BODY_FONT_SIZE,
  MIN_RESPONSE_BODY_LINE_HEIGHT,
  MIN_RESPONSE_BODY_TOP_MARGIN,
  MIN_RESPONSE_HEADER_FONT_SIZE,
  MIN_RESPONSE_HEADER_LINE_HEIGHT,
  MIN_RESPONSE_HORIZONTAL_PADDING,
  RESPONSE_BODY_FONT_SIZE_STEP,
  RESPONSE_BODY_LINE_HEIGHT_STEP,
  RESPONSE_BODY_TOP_MARGIN_STEP,
  RESPONSE_HEADER_FONT_SIZE_STEP,
  RESPONSE_HEADER_LINE_HEIGHT_STEP,
  RESPONSE_HORIZONTAL_PADDING_STEP,
  RESPONSE_VERTICAL_PADDING_STEP,
} from "@/functions/settings/interactionSettings";

import { useInteractionSettingsEditor } from "./useInteractionSettingsEditor";

type Props = {
  settings: InteractionSettings;
  onSave: (settings: InteractionSettings) => Promise<void>;
};

type SettingLabelProps = {
  currentValue: number;
  defaultValue: number;
  isDark: boolean;
  label: string;
  onReset: () => void;
};

/** 数値設定の見出しと、その項目だけを既定値へ戻す操作を表示する。 */
function SettingLabel({ currentValue, defaultValue, isDark, label, onReset }: SettingLabelProps) {
  const disabled = currentValue === defaultValue;
  return (
    <View style={styles.labelRow}>
      <Text style={[styles.label, isDark && settingsPanelStyles.textDark]}>{label}</Text>
      <Pressable
        accessibilityLabel={`${label}をデフォルトの${defaultValue}pxに戻す`}
        accessibilityRole="button"
        disabled={disabled}
        onPress={onReset}
        style={[styles.defaultButton, isDark && styles.defaultButtonDark, disabled && styles.disabled]}
      >
        <Text style={[styles.defaultButtonText, isDark && styles.defaultButtonTextDark]}>
          デフォルト {defaultValue}px
        </Text>
      </Pressable>
    </View>
  );
}

/** レス本文の文字サイズ、行高、内側余白を設定する。 */
export function ResponseDisplaySettingsPanel({ settings, onSave }: Props) {
  const { isDark } = useAppTheme();
  const { displaySettings, error, update } = useInteractionSettingsEditor(settings, onSave);

  /** 区切り線の上下連動を、直前までの編集内容に基づいて反映する。 */
  const updateSetting = (change: Parameters<typeof update>[0]) => {
    void update((current) => {
      const patch = typeof change === "function" ? change(current) : change;
      const linked = patch.responseSeparatorPaddingLinked ?? current.responseSeparatorPaddingLinked;
      const padding = patch.responseSeparatorTopPadding ?? patch.responseSeparatorBottomPadding;
      return linked && padding !== undefined
        ? { ...patch, responseSeparatorTopPadding: padding, responseSeparatorBottomPadding: padding }
        : patch;
    });
  };

  return (
    <View style={styles.root}>
      <ResponseDisplayPreview settings={displaySettings} />
      <ScrollView style={styles.root} contentContainerStyle={settingsPanelStyles.container}>
        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <View style={settingsPanelStyles.settingRow}>
            <View style={settingsPanelStyles.settingCopy}>
              <Text style={[styles.label, isDark && settingsPanelStyles.textDark]}>シンプル表示</Text>
              <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
                レス番号と本文だけを表示します。フッターの「ツリー表示」「通常表示」の長押しでも切り替えられます。
              </Text>
            </View>
            <Switch
              accessibilityLabel="シンプル表示"
              value={displaySettings.simpleResponseDisplay}
              onValueChange={(simpleResponseDisplay) => updateSetting({ simpleResponseDisplay })}
            />
          </View>
        </View>
        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>レス本文の空白</Text>
          <View style={settingsPanelStyles.settingRow}>
            <View style={settingsPanelStyles.settingCopy}>
              <Text style={[styles.label, isDark && settingsPanelStyles.textDark]}>3行以上の連続空行を1行にする</Text>
              <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
                通常のレスだけに適用します。AA表示の空行は維持します。
              </Text>
            </View>
            <Switch
              accessibilityLabel="3行以上の連続空行を1行にする"
              value={displaySettings.collapseLargeResponseBlankLineRuns}
              onValueChange={(collapseLargeResponseBlankLineRuns) =>
                updateSetting({ collapseLargeResponseBlankLineRuns })
              }
            />
          </View>
          <View style={settingsPanelStyles.settingRow}>
            <View style={settingsPanelStyles.settingCopy}>
              <Text style={[styles.label, isDark && settingsPanelStyles.textDark]}>末尾の空行を表示しない</Text>
            </View>
            <Switch
              accessibilityLabel="レス末尾の空行を表示しない"
              value={displaySettings.trimResponseTrailingBlankLines}
              onValueChange={(trimResponseTrailingBlankLines) => updateSetting({ trimResponseTrailingBlankLines })}
            />
          </View>
          <View style={settingsPanelStyles.settingRow}>
            <View style={settingsPanelStyles.settingCopy}>
              <Text style={[styles.label, isDark && settingsPanelStyles.textDark]}>行末の空白を表示しない</Text>
            </View>
            <Switch
              accessibilityLabel="レス各行の行末空白を表示しない"
              value={displaySettings.trimResponseLineEndWhitespace}
              onValueChange={(trimResponseLineEndWhitespace) => updateSetting({ trimResponseLineEndWhitespace })}
            />
          </View>
        </View>
        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>長文の省略</Text>
          <Host matchContents={{ vertical: true }} style={{ width: "100%" }} colorScheme={isDark ? "dark" : "light"}>
            <NativeSwitch
              label="長文を省略する"
              value={displaySettings.longResponseCollapseEnabled}
              onValueChange={(longResponseCollapseEnabled) => updateSetting({ longResponseCollapseEnabled })}
            />
          </Host>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            指定文字数を超えるレスは先頭を残して省略します。レスの「全文を表示」で開けます。
          </Text>
          <Text style={[styles.label, isDark && settingsPanelStyles.textDark]}>省略を始める文字数</Text>
          <NumericStepper
            value={displaySettings.longResponseThreshold}
            minimum={MIN_LONG_RESPONSE_THRESHOLD}
            maximum={MAX_LONG_RESPONSE_THRESHOLD}
            step={LONG_RESPONSE_THRESHOLD_STEP}
            suffix="文字"
            decreaseLabel="省略を始める文字数を減らす"
            increaseLabel="省略を始める文字数を増やす"
            inputLabel="省略を始める文字数を入力"
            onCommit={(longResponseThreshold) => updateSetting({ longResponseThreshold })}
          />
        </View>
        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>名前欄（ヘッダー）</Text>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            レス番号、名前、日時、IDなどを表示する部分です。名前は現在と同じく基準より少し大きく表示します。
          </Text>
          <Host matchContents={{ vertical: true }} style={{ width: "100%" }} colorScheme={isDark ? "dark" : "light"}>
            <NativeSwitch
              label="名無しを省略"
              value={displaySettings.hideDefaultResponseName}
              onValueChange={(hideDefaultResponseName) => updateSetting({ hideDefaultResponseName })}
            />
          </Host>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            板が指定した名無し名を省略します。ぷにぷに板ではスレッドごとの名無し設定も使います。
          </Text>
          <SettingLabel
            currentValue={displaySettings.responseHeaderFontSize}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseHeaderFontSize}
            isDark={isDark}
            label="ヘッダーの文字サイズ"
            onReset={() =>
              updateSetting((current) => ({
                responseHeaderFontSize: DEFAULT_INTERACTION_SETTINGS.responseHeaderFontSize,
                responseHeaderLineHeight: Math.max(
                  DEFAULT_INTERACTION_SETTINGS.responseHeaderFontSize,
                  current.responseHeaderLineHeight,
                ),
              }))
            }
          />
          <NumericStepper
            value={displaySettings.responseHeaderFontSize}
            minimum={MIN_RESPONSE_HEADER_FONT_SIZE}
            maximum={MAX_RESPONSE_HEADER_FONT_SIZE}
            step={RESPONSE_HEADER_FONT_SIZE_STEP}
            suffix="px"
            decreaseLabel="レスヘッダーの文字を小さくする"
            increaseLabel="レスヘッダーの文字を大きくする"
            inputLabel="レスヘッダーの文字サイズを入力"
            onCommit={(responseHeaderFontSize) =>
              updateSetting((current) => ({
                responseHeaderFontSize,
                responseHeaderLineHeight: Math.max(responseHeaderFontSize, current.responseHeaderLineHeight),
              }))
            }
          />
          <SettingLabel
            currentValue={displaySettings.responseHeaderLineHeight}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseHeaderLineHeight}
            isDark={isDark}
            label="ヘッダーの行高"
            onReset={() =>
              updateSetting({ responseHeaderLineHeight: DEFAULT_INTERACTION_SETTINGS.responseHeaderLineHeight })
            }
          />
          <NumericStepper
            value={displaySettings.responseHeaderLineHeight}
            minimum={Math.max(MIN_RESPONSE_HEADER_LINE_HEIGHT, displaySettings.responseHeaderFontSize)}
            maximum={MAX_RESPONSE_HEADER_LINE_HEIGHT}
            step={RESPONSE_HEADER_LINE_HEIGHT_STEP}
            suffix="px"
            decreaseLabel="レスヘッダーの行間を狭くする"
            increaseLabel="レスヘッダーの行間を広くする"
            inputLabel="レスヘッダーの行高を入力"
            onCommit={(responseHeaderLineHeight) => updateSetting({ responseHeaderLineHeight })}
          />
        </View>

        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>本文</Text>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            通常レス本文の文字と行間を1px単位で調整できます。AAの文字サイズと行高は専用表示を維持します。
          </Text>
          <SettingLabel
            currentValue={displaySettings.responseBodyFontSize}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseBodyFontSize}
            isDark={isDark}
            label="本文の文字サイズ"
            onReset={() =>
              updateSetting((current) => ({
                responseBodyFontSize: DEFAULT_INTERACTION_SETTINGS.responseBodyFontSize,
                responseBodyLineHeight: Math.max(
                  DEFAULT_INTERACTION_SETTINGS.responseBodyFontSize,
                  current.responseBodyLineHeight,
                ),
              }))
            }
          />
          <NumericStepper
            value={displaySettings.responseBodyFontSize}
            minimum={MIN_RESPONSE_BODY_FONT_SIZE}
            maximum={MAX_RESPONSE_BODY_FONT_SIZE}
            step={RESPONSE_BODY_FONT_SIZE_STEP}
            suffix="px"
            decreaseLabel="レス本文の文字を小さくする"
            increaseLabel="レス本文の文字を大きくする"
            inputLabel="レス本文の文字サイズを入力"
            onCommit={(responseBodyFontSize) =>
              updateSetting((current) => ({
                responseBodyFontSize,
                responseBodyLineHeight: Math.max(responseBodyFontSize, current.responseBodyLineHeight),
              }))
            }
          />
          <SettingLabel
            currentValue={displaySettings.responseBodyLineHeight}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseBodyLineHeight}
            isDark={isDark}
            label="本文の行高"
            onReset={() =>
              updateSetting({ responseBodyLineHeight: DEFAULT_INTERACTION_SETTINGS.responseBodyLineHeight })
            }
          />
          <NumericStepper
            value={displaySettings.responseBodyLineHeight}
            minimum={Math.max(MIN_RESPONSE_BODY_LINE_HEIGHT, displaySettings.responseBodyFontSize)}
            maximum={MAX_RESPONSE_BODY_LINE_HEIGHT}
            step={RESPONSE_BODY_LINE_HEIGHT_STEP}
            suffix="px"
            decreaseLabel="レス本文の行間を狭くする"
            increaseLabel="レス本文の行間を広くする"
            inputLabel="レス本文の行高を入力"
            onCommit={(responseBodyLineHeight) => updateSetting({ responseBodyLineHeight })}
          />
          <SettingLabel
            currentValue={displaySettings.responseBodyTopMargin}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseBodyTopMargin}
            isDark={isDark}
            label="ヘッダーと本文の間隔"
            onReset={() => updateSetting({ responseBodyTopMargin: DEFAULT_INTERACTION_SETTINGS.responseBodyTopMargin })}
          />
          <NumericStepper
            value={displaySettings.responseBodyTopMargin}
            minimum={MIN_RESPONSE_BODY_TOP_MARGIN}
            maximum={MAX_RESPONSE_BODY_TOP_MARGIN}
            step={RESPONSE_BODY_TOP_MARGIN_STEP}
            suffix="px"
            decreaseLabel="ヘッダーと本文の間隔を狭くする"
            increaseLabel="ヘッダーと本文の間隔を広くする"
            inputLabel="ヘッダーと本文の間隔を入力"
            onCommit={(responseBodyTopMargin) => updateSetting({ responseBodyTopMargin })}
          />
        </View>

        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>レス内の余白</Text>
          <SettingLabel
            currentValue={displaySettings.responseHorizontalPadding}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseHorizontalPadding}
            isDark={isDark}
            label="レス内の左右余白"
            onReset={() =>
              updateSetting({ responseHorizontalPadding: DEFAULT_INTERACTION_SETTINGS.responseHorizontalPadding })
            }
          />
          <NumericStepper
            value={displaySettings.responseHorizontalPadding}
            minimum={MIN_RESPONSE_HORIZONTAL_PADDING}
            maximum={MAX_RESPONSE_HORIZONTAL_PADDING}
            step={RESPONSE_HORIZONTAL_PADDING_STEP}
            suffix="px"
            decreaseLabel="レス内の左右余白を狭くする"
            increaseLabel="レス内の左右余白を広くする"
            inputLabel="レス内の左右余白を入力"
            onCommit={(responseHorizontalPadding) => updateSetting({ responseHorizontalPadding })}
          />
        </View>
        <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>仕切り線の上下余白</Text>
          <Host matchContents={{ vertical: true }} style={{ width: "100%" }} colorScheme={isDark ? "dark" : "light"}>
            <NativeSwitch
              label="上下の余白を連動する"
              value={displaySettings.responseSeparatorPaddingLinked}
              onValueChange={(responseSeparatorPaddingLinked) =>
                updateSetting((current) => ({
                  responseSeparatorPaddingLinked,
                  ...(responseSeparatorPaddingLinked
                    ? { responseSeparatorTopPadding: current.responseSeparatorTopPadding }
                    : {}),
                }))
              }
            />
          </Host>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            ONではどちらを変更しても上下に反映します。ONに切り替えると、上の余白に揃えます。
          </Text>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            上は本文の終わりから線まで、下は線から次のレスのヘッダーまでの内側余白です。本文中の空行は別に調整できます。
          </Text>
          <SettingLabel
            currentValue={displaySettings.responseSeparatorTopPadding}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseSeparatorTopPadding}
            isDark={isDark}
            label="仕切り線の上の余白"
            onReset={() =>
              updateSetting({ responseSeparatorTopPadding: DEFAULT_INTERACTION_SETTINGS.responseSeparatorTopPadding })
            }
          />
          <NumericStepper
            value={displaySettings.responseSeparatorTopPadding}
            minimum={0}
            maximum={MAX_RESPONSE_VERTICAL_PADDING}
            step={RESPONSE_VERTICAL_PADDING_STEP}
            suffix="px"
            decreaseLabel="仕切り線の上の余白を狭くする"
            increaseLabel="仕切り線の上の余白を広くする"
            inputLabel="仕切り線の上の余白を入力"
            onCommit={(responseSeparatorTopPadding) => updateSetting({ responseSeparatorTopPadding })}
          />
          <SettingLabel
            currentValue={displaySettings.responseSeparatorBottomPadding}
            defaultValue={DEFAULT_INTERACTION_SETTINGS.responseSeparatorBottomPadding}
            isDark={isDark}
            label="仕切り線の下の余白"
            onReset={() =>
              updateSetting({
                responseSeparatorBottomPadding: DEFAULT_INTERACTION_SETTINGS.responseSeparatorBottomPadding,
              })
            }
          />
          <NumericStepper
            value={displaySettings.responseSeparatorBottomPadding}
            minimum={0}
            maximum={MAX_RESPONSE_VERTICAL_PADDING}
            step={RESPONSE_VERTICAL_PADDING_STEP}
            suffix="px"
            decreaseLabel="仕切り線の下の余白を狭くする"
            increaseLabel="仕切り線の下の余白を広くする"
            inputLabel="仕切り線の下の余白を入力"
            onCommit={(responseSeparatorBottomPadding) => updateSetting({ responseSeparatorBottomPadding })}
          />
        </View>
        {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  labelRow: { minHeight: 34, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  label: { flex: 1, color: "#334155", fontSize: 13, fontWeight: "700" },
  defaultButton: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, backgroundColor: "#e2e8f0" },
  defaultButtonDark: { backgroundColor: "#303846" },
  defaultButtonText: { color: "#334155", fontSize: 11, fontWeight: "700" },
  defaultButtonTextDark: { color: "#e2e8f0" },
  disabled: { opacity: 0.4 },
  error: { color: "#b91c1c", fontSize: 12 },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
});
