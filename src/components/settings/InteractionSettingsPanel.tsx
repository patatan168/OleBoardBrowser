/** スクロール・更新操作・レス強調の設定を表示する。 */
import { Host, Switch as NativeSwitch } from "@expo/ui";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { NumericStepper } from "@/components/common/NumericStepper";
import { BoardUpdateSoundSettingsPanel } from "@/components/settings/BoardUpdateSoundSettingsPanel";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import {
  AUTO_SCROLL_REFRESH_SECONDS,
  AUTO_SCROLL_SPEED,
  getResponseHighlightPalette,
  getSearchHighlightPalette,
  type InteractionSettings,
  MAX_PULL_UP_REFRESH_DISTANCE,
  MAX_RESPONSE_HIGHLIGHT_LEVELS,
  MAX_RESPONSE_REFERENCE_THRESHOLD,
  MAX_THREAD_SCROLL_STOP_STRENGTH,
  MAX_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP,
  MAX_THREAD_SCROLLBAR_WIDTH,
  MIN_PULL_UP_REFRESH_DISTANCE,
  MIN_RESPONSE_REFERENCE_THRESHOLD,
  MIN_THREAD_SCROLL_STOP_STRENGTH,
  MIN_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP,
  MIN_THREAD_SCROLLBAR_WIDTH,
  PULL_UP_REFRESH_DISTANCE_STEP,
  RESPONSE_HIGHLIGHT_COLORS,
  type ResponseHighlightColor,
  type ResponseHighlightLevel,
  THREAD_SCROLL_STOP_STRENGTH_STEP,
  THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP_STEP,
  THREAD_SCROLLBAR_WIDTH_STEP,
  type ThreadRefreshPosition,
  type ThreadScrollbarSide,
} from "@/functions/settings/interactionSettings";
import { MAX_ANCHOR_TARGETS, MIN_ANCHOR_TARGET_LIMIT } from "@/functions/thread/responseAnchor";
import {
  MAX_THREAD_ACTION_LONG_PRESS_DELAY_MS,
  MIN_THREAD_ACTION_LONG_PRESS_DELAY_MS,
  THREAD_ACTION_LONG_PRESS_DELAY_STEP_MS,
} from "@/functions/thread/threadInteractionTiming";
import { SettingsSegmentedControl } from "./SettingsSegmentedControl";
import { useInteractionSettingsEditor } from "./useInteractionSettingsEditor";

type Props = {
  settings: InteractionSettings;
  onSave: (settings: InteractionSettings) => Promise<void>;
};

/** 選択ボタン専用の蛍光色。ライト・ダーク共通で鮮やかな面と濃い文字を使う。 */
const SELECTED_HIGHLIGHT_NEON_BACKGROUNDS: Record<ResponseHighlightColor, string> = {
  yellow: "#eaff00",
  orange: "#ffab24",
  red: "#ff5476",
  blue: "#24d6ff",
  purple: "#e66cff",
};

const REFRESH_POSITION_OPTIONS = [
  { value: "stay", label: "その場を維持", accessibilityLabel: "更新後にその場を維持" },
  { value: "latest", label: "末尾へ移動", accessibilityLabel: "更新後に末尾へ移動" },
] as const satisfies readonly { value: ThreadRefreshPosition; label: string; accessibilityLabel: string }[];

const SCROLLBAR_SIDE_OPTIONS = [
  { value: "left", label: "左", accessibilityLabel: "スクロールバーを左側に表示" },
  { value: "right", label: "右", accessibilityLabel: "スクロールバーを右側に表示" },
] as const;

/** マーカー表示が全解除された場合は、最大しきい値だけを選択状態に戻す。 */
function ensureScrollbarMarkerSelection(levels: ResponseHighlightLevel[]) {
  if (levels.some((level) => level.showInScrollbar)) return levels;
  return levels.map((level, index) => ({ ...level, showInScrollbar: index === levels.length - 1 }));
}

type ScrollbarSideSelectorProps = {
  disabled: boolean;
  value: ThreadScrollbarSide;
  onChange: (value: ThreadScrollbarSide) => void;
};

/** スクロールバーを表示する画面端を選択する。 */
function ScrollbarSideSelector({ disabled, value, onChange }: ScrollbarSideSelectorProps) {
  const { isDark } = useAppTheme();
  return (
    <View style={styles.refreshPositionGroup}>
      <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>表示位置</Text>
      <SettingsSegmentedControl
        disabled={disabled}
        options={SCROLLBAR_SIDE_OPTIONS}
        value={value}
        onChange={onChange}
      />
    </View>
  );
}

/** 通常の操作設定と初回案内で同じスクロールバー設定を使う。変更の保存は呼び出し側が行う。 */
export function ScrollbarSettingsControls({
  settings: displaySettings,
  onChange: updateSetting,
}: {
  settings: InteractionSettings;
  onChange: (patch: Partial<InteractionSettings>) => void;
}) {
  const { isDark } = useAppTheme();
  return (
    <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
      <View style={settingsPanelStyles.settingRow}>
        <View style={settingsPanelStyles.settingCopy}>
          <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
            カスタムスクロールバー
          </Text>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            レス表示・板一覧・スレッド一覧で共通して使います。レス表示では投稿速度と安価マーカーも表示します。
          </Text>
        </View>
        <Switch
          accessibilityLabel="カスタムスクロールバーを表示"
          value={displaySettings.threadScrollbarEnabled}
          onValueChange={(threadScrollbarEnabled) => updateSetting({ threadScrollbarEnabled })}
        />
      </View>
      {displaySettings.threadScrollbarEnabled ? (
        <>
          <ScrollbarSideSelector
            disabled={false}
            value={displaySettings.threadScrollbarSide}
            onChange={(threadScrollbarSide) => updateSetting({ threadScrollbarSide })}
          />
          <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>スクロールバーの幅</Text>
          <NumericStepper
            value={displaySettings.threadScrollbarWidth}
            minimum={MIN_THREAD_SCROLLBAR_WIDTH}
            maximum={MAX_THREAD_SCROLLBAR_WIDTH}
            step={THREAD_SCROLLBAR_WIDTH_STEP}
            suffix="px"
            decreaseLabel="スクロールバーを細くする"
            increaseLabel="スクロールバーを太くする"
            inputLabel="スクロールバーの幅を入力"
            onCommit={(threadScrollbarWidth) => updateSetting({ threadScrollbarWidth })}
          />
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            設定範囲は20〜64pxです。太いほどスマホでつまみやすくなります。自分のレスは赤い三角、自分への返信は緑の三角で表示します。
          </Text>
          <Host
            matchContents={{ vertical: true }}
            style={styles.linkMarkerSwitch}
            colorScheme={isDark ? "dark" : "light"}
          >
            <NativeSwitch
              label="リンクの位置を表示"
              value={displaySettings.threadScrollbarLinkMarkersEnabled}
              onValueChange={(threadScrollbarLinkMarkersEnabled) =>
                updateSetting({ threadScrollbarLinkMarkersEnabled })
              }
            />
          </Host>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            本文リンクと同じ色の丸で表示します。1レスに複数ある場合は掲示板、X、YouTube、画像、その他のリンクの順で優先します。
          </Text>
          <View style={settingsPanelStyles.settingRow}>
            <View style={settingsPanelStyles.settingCopy}>
              <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>
                タップした位置へジャンプ
              </Text>
              <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
                OFFにすると、トラックの空白部分をタップしても移動しません。ONでは短く静止してもジャンプし、横スライド時はジャンプしません。
              </Text>
            </View>
            <Switch
              accessibilityLabel="スクロールバーをタップした位置へジャンプ"
              value={displaySettings.threadScrollbarTrackTapEnabled}
              onValueChange={(threadScrollbarTrackTapEnabled) => updateSetting({ threadScrollbarTrackTapEnabled })}
            />
          </View>
          {displaySettings.threadScrollbarTrackTapEnabled ? (
            <>
              <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>
                静止ジャンプの指ぶれ許容
              </Text>
              <NumericStepper
                value={displaySettings.threadScrollbarStationaryTouchSlop}
                minimum={MIN_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP}
                maximum={MAX_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP}
                step={THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP_STEP}
                suffix="px"
                decreaseLabel="静止ジャンプの判定を厳しくする"
                increaseLabel="静止ジャンプの判定を緩くする"
                inputLabel="静止ジャンプの指ぶれ許容を入力"
                onCommit={(threadScrollbarStationaryTouchSlop) => updateSetting({ threadScrollbarStationaryTouchSlop })}
              />
              <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
                設定範囲は2〜16pxです。大きいほど、指が少し動いても静止中としてジャンプします。
              </Text>
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/**
 * スクロール操作と更新ジェスチャーの設定を表示する。
 * @param props 現在の操作設定と保存処理。
 * @returns 操作設定画面。
 */
export function InteractionSettingsPanel({ settings, onSave }: Props) {
  const { isDark } = useAppTheme();
  const { displaySettings, error, update: updateSetting } = useInteractionSettingsEditor(settings, onSave);

  /** 指定した強調段階の一部だけを最新値へ合成して保存する。 */
  const updateHighlightLevel = (index: number, patch: Partial<ResponseHighlightLevel>) => {
    void updateSetting((current) => ({
      responseHighlightLevels: current.responseHighlightLevels.map((level, currentIndex) =>
        currentIndex === index ? { ...level, ...patch } : level,
      ),
    }));
  };

  /** 指定段階のマーカー表示を変更し、最低1段階は表示対象として維持する。 */
  const updateScrollbarMarkerVisibility = (index: number, showInScrollbar: boolean) => {
    void updateSetting((current) => ({
      responseHighlightLevels: ensureScrollbarMarkerSelection(
        current.responseHighlightLevels.map((level, currentIndex) =>
          currentIndex === index ? { ...level, showInScrollbar } : level,
        ),
      ),
    }));
  };

  /** 末尾へ前段階より1件大きい強調段階を追加する。 */
  const addHighlightLevel = () => {
    void updateSetting(({ responseHighlightLevels }) => {
      const lastThreshold = responseHighlightLevels.at(-1)?.threshold ?? 0;
      const color = RESPONSE_HIGHLIGHT_COLORS[responseHighlightLevels.length % RESPONSE_HIGHLIGHT_COLORS.length];
      return {
        responseHighlightLevels: [
          ...responseHighlightLevels,
          { threshold: lastThreshold + 1, color: color.value, showInScrollbar: false },
        ],
      };
    });
  };

  return (
    <ScrollView contentContainerStyle={settingsPanelStyles.container}>
      <BoardUpdateSoundSettingsPanel />
      <ScrollbarSettingsControls settings={displaySettings} onChange={updateSetting} />
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <View style={settingsPanelStyles.settingRow}>
          <View style={settingsPanelStyles.settingCopy}>
            <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
              返信先が多いレスの安価を無視
            </Text>
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              1レスの返信先が上限を超えたら、そのレスの安価をすべて無視します。返信数、ツリー、ポップアップに反映しません。
            </Text>
          </View>
          <Switch
            accessibilityLabel="返信先が多いレスの安価を無視"
            value={displaySettings.anchorTargetLimitEnabled}
            onValueChange={(anchorTargetLimitEnabled) => updateSetting({ anchorTargetLimitEnabled })}
          />
        </View>
        {displaySettings.anchorTargetLimitEnabled ? (
          <>
            <NumericStepper
              value={displaySettings.anchorTargetLimit}
              minimum={MIN_ANCHOR_TARGET_LIMIT}
              maximum={MAX_ANCHOR_TARGETS}
              step={1}
              suffix="件"
              decreaseLabel="返信先の上限を減らす"
              increaseLabel="返信先の上限を増やす"
              inputLabel="返信先の上限を入力"
              onCommit={(anchorTargetLimit) => updateSetting({ anchorTargetLimit })}
            />
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              範囲指定や複数行の安価を合計し、同じ返信先は1件と数えます。
            </Text>
          </>
        ) : null}
      </View>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>自動スクロールの速度</Text>
        <NumericStepper
          value={displaySettings.autoScrollSpeed}
          {...AUTO_SCROLL_SPEED}
          suffix="dp/秒"
          decreaseLabel="自動スクロールを遅くする"
          increaseLabel="自動スクロールを速くする"
          inputLabel="自動スクロールの速度を入力"
          onCommit={(autoScrollSpeed) => updateSetting({ autoScrollSpeed })}
        />
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
          自動スクロールのレス取得間隔
        </Text>
        <NumericStepper
          value={displaySettings.autoScrollRefreshIntervalSeconds}
          {...AUTO_SCROLL_REFRESH_SECONDS}
          suffix="秒"
          decreaseLabel="レス取得間隔を短くする"
          increaseLabel="レス取得間隔を長くする"
          inputLabel="レス取得間隔を秒で入力"
          onCommit={(autoScrollRefreshIntervalSeconds) => updateSetting({ autoScrollRefreshIntervalSeconds })}
        />
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          末尾で新着レスを確認する間隔です（{AUTO_SCROLL_REFRESH_SECONDS.minimum}〜{AUTO_SCROLL_REFRESH_SECONDS.maximum}
          秒）。フッターの「自動スクロール」長押しでも速度と間隔を変更できます。
        </Text>
      </View>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
          スクロールの止まりやすさ
        </Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          指を離した後の慣性を弱め、狙った位置で止まりやすくします。曲げジェスチャー以外の通常スクロールにも適用されます。
        </Text>
        <NumericStepper
          value={displaySettings.threadScrollStopStrength}
          minimum={MIN_THREAD_SCROLL_STOP_STRENGTH}
          maximum={MAX_THREAD_SCROLL_STOP_STRENGTH}
          step={THREAD_SCROLL_STOP_STRENGTH_STEP}
          decreaseLabel="スクロールを止まりにくくする"
          increaseLabel="スクロールを止まりやすくする"
          inputLabel="スクロールの止まりやすさを入力"
          onCommit={(threadScrollStopStrength) => updateSetting({ threadScrollStopStrength })}
        />
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          0は端末標準、1はやや止まりやすく、4に近いほど短く止まります。
        </Text>
      </View>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>レス・URLの長押し時間</Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          コピー・NG・共有などの操作メニューが開くまでの時間です。
        </Text>
        <NumericStepper
          value={displaySettings.threadActionLongPressDelay}
          minimum={MIN_THREAD_ACTION_LONG_PRESS_DELAY_MS}
          maximum={MAX_THREAD_ACTION_LONG_PRESS_DELAY_MS}
          step={THREAD_ACTION_LONG_PRESS_DELAY_STEP_MS}
          suffix="ms"
          decreaseLabel="長押し時間を短くする"
          increaseLabel="長押し時間を長くする"
          inputLabel="長押し時間を入力"
          onCommit={(threadActionLongPressDelay) => updateSetting({ threadActionLongPressDelay })}
        />
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          短いほど素早く反応します。設定範囲は160〜800ms、初期値は320msです。
        </Text>
      </View>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>レス更新後の位置</Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          更新後に現在位置を保つか、新しいレスの末尾へ移動するか選べます。
        </Text>
        <SettingsSegmentedControl
          options={REFRESH_POSITION_OPTIONS}
          value={displaySettings.refreshPosition}
          onChange={(refreshPosition) => updateSetting({ refreshPosition })}
        />
        <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>引っ張り更新の反応距離</Text>
        <NumericStepper
          value={displaySettings.pullUpRefreshDistance}
          minimum={MIN_PULL_UP_REFRESH_DISTANCE}
          maximum={MAX_PULL_UP_REFRESH_DISTANCE}
          step={PULL_UP_REFRESH_DISTANCE_STEP}
          suffix="px"
          decreaseLabel="引っ張り更新の感度を高くする"
          increaseLabel="引っ張り更新の感度を低くする"
          inputLabel="引っ張り更新の反応距離を入力"
          onCommit={(pullUpRefreshDistance) => updateSetting({ pullUpRefreshDistance })}
        />
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          設定範囲は64〜160pxです。現在の64pxが最も反応しやすく、大きいほど強く引いたときだけ更新します。
        </Text>
      </View>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>検索ワードのマーカー</Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          板名・スレッド名・レス内で、検索ワードに一致した箇所の色です。
        </Text>
        <View style={styles.colorOptions}>
          {RESPONSE_HIGHLIGHT_COLORS.map((option) => {
            const selected = displaySettings.searchHighlightColor === option.value;
            const palette = getSearchHighlightPalette(option.value, isDark ? "dark" : "light");
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`検索ワードのマーカーを${option.label}色にする`}
                accessibilityState={{ selected }}
                key={option.value}
                onPress={() => updateSetting({ searchHighlightColor: option.value })}
                style={[
                  styles.colorOption,
                  { backgroundColor: palette.backgroundColor, borderColor: palette.accentColor },
                  selected && styles.selectedColor,
                ]}
              >
                <Text style={[styles.colorLabel, { color: palette.textColor }]}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>安価がついたレスの強調</Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          最大4段階まで設定できます。安価数が複数の条件を満たす場合は、最も高い段階の色を使います。
          スクロールバーへ表示する段階を選べます。未設定の場合は最大しきい値だけを表示します。
        </Text>
        {displaySettings.responseHighlightLevels.map((level, index) => {
          const previousThreshold = displaySettings.responseHighlightLevels[index - 1]?.threshold;
          const nextThreshold = displaySettings.responseHighlightLevels[index + 1]?.threshold;
          const minimum = Math.max(MIN_RESPONSE_REFERENCE_THRESHOLD, (previousThreshold ?? 0) + 1);
          const maximum = Math.min(
            MAX_RESPONSE_REFERENCE_THRESHOLD,
            (nextThreshold ?? MAX_RESPONSE_REFERENCE_THRESHOLD + 1) - 1,
          );
          return (
            <View key={`highlight-level-${level.threshold}`} style={[styles.levelCard, isDark && styles.levelCardDark]}>
              <View style={styles.levelHeader}>
                <Text style={[styles.levelTitle, isDark && settingsPanelStyles.textDark]}>段階 {index + 1}</Text>
                {displaySettings.responseHighlightLevels.length > 1 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`強調の段階${index + 1}を削除`}
                    onPress={() => {
                      void updateSetting((current) => ({
                        responseHighlightLevels: ensureScrollbarMarkerSelection(
                          current.responseHighlightLevels.filter((_, currentIndex) => currentIndex !== index),
                        ),
                      }));
                    }}
                    style={[styles.removeButton, isDark && styles.removeButtonDark]}
                  >
                    <Text style={[styles.removeButtonText, isDark && styles.removeButtonTextDark]}>削除</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={settingsPanelStyles.settingRow}>
                <View style={settingsPanelStyles.settingCopy}>
                  <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>
                    スクロールバーに表示
                  </Text>
                  <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
                    このしきい値以上のレスを横線で表示します。
                  </Text>
                </View>
                <Switch
                  accessibilityLabel={`段階${index + 1}をスクロールバーに表示`}
                  value={level.showInScrollbar}
                  onValueChange={(showInScrollbar) => updateScrollbarMarkerVisibility(index, showInScrollbar)}
                />
              </View>
              <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>しきい値</Text>
              <NumericStepper
                value={level.threshold}
                minimum={minimum}
                maximum={maximum}
                step={1}
                suffix="件"
                decreaseLabel={`段階${index + 1}のしきい値を1減らす`}
                increaseLabel={`段階${index + 1}のしきい値を1増やす`}
                inputLabel={`段階${index + 1}のしきい値を入力`}
                onCommit={(threshold) => updateHighlightLevel(index, { threshold })}
              />
              <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>
                強調色（選択中：{RESPONSE_HIGHLIGHT_COLORS.find((option) => option.value === level.color)?.label}）
              </Text>
              <View style={styles.colorOptions}>
                {RESPONSE_HIGHLIGHT_COLORS.map((option) => {
                  const selected = level.color === option.value;
                  const palette = getResponseHighlightPalette(option.value, isDark ? "dark" : "light");
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`段階${index + 1}の強調色：${option.label}`}
                      accessibilityState={{ selected }}
                      key={option.value}
                      onPress={() => updateHighlightLevel(index, { color: option.value })}
                      style={[
                        styles.colorOption,
                        {
                          backgroundColor: selected
                            ? SELECTED_HIGHLIGHT_NEON_BACKGROUNDS[option.value]
                            : palette.backgroundColor,
                          borderColor: palette.accentColor,
                        },
                        selected && styles.selectedColor,
                      ]}
                    >
                      <Text style={[styles.colorLabel, { color: selected ? "#111827" : palette.textColor }]}>
                        {selected ? `✓ ${option.label}` : option.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}
        <Pressable
          accessibilityRole="button"
          disabled={
            displaySettings.responseHighlightLevels.length >= MAX_RESPONSE_HIGHLIGHT_LEVELS ||
            (displaySettings.responseHighlightLevels.at(-1)?.threshold ?? 0) >= MAX_RESPONSE_REFERENCE_THRESHOLD
          }
          onPress={addHighlightLevel}
          style={[
            styles.addButton,
            isDark && styles.addButtonDark,
            (displaySettings.responseHighlightLevels.length >= MAX_RESPONSE_HIGHLIGHT_LEVELS ||
              (displaySettings.responseHighlightLevels.at(-1)?.threshold ?? 0) >= MAX_RESPONSE_REFERENCE_THRESHOLD) &&
              styles.disabled,
          ]}
        >
          <Text style={[styles.addButtonText, isDark && styles.addButtonTextDark]}>＋ 段階を追加</Text>
        </Pressable>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          安価数はしきい値未満でも表示されます。しきい値は1〜20件です。
        </Text>
      </View>
      {error && <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  linkMarkerSwitch: { width: "100%" },
  refreshPositionGroup: { gap: 7 },
  levelCard: { padding: 12, gap: 10, borderWidth: 1, borderColor: "#dbe3ec", borderRadius: 10 },
  levelCardDark: { borderColor: "#3b4554", backgroundColor: "#151a23" },
  levelHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  levelTitle: { color: "#0f172a", fontSize: 14, fontWeight: "800" },
  removeButton: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 7, backgroundColor: "#fee2e2" },
  removeButtonDark: { backgroundColor: "#450a0a" },
  removeButtonText: { color: "#b91c1c", fontSize: 12, fontWeight: "700" },
  removeButtonTextDark: { color: FEEDBACK_COLORS.dark.danger },
  colorOptions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  colorOption: {
    minWidth: 52,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderRadius: 9,
  },
  selectedColor: { borderWidth: 4 },
  colorLabel: { fontWeight: "800" },
  addButton: { alignItems: "center", paddingVertical: 11, borderRadius: 9, backgroundColor: "#dbeafe" },
  addButtonDark: { backgroundColor: "#172554" },
  addButtonText: { color: "#1d4ed8", fontWeight: "800" },
  addButtonTextDark: { color: "#dbeafe" },
  disabled: { opacity: 0.4 },
  error: { color: "#b91c1c" },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
});
