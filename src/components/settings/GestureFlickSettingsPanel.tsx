/** 左右スワイプ・曲げジェスチャー・長押しフリックの設定を表示する。 */
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { NumericStepper } from "@/components/common/NumericStepper";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import {
  HISTORY_SWIPE_ACTION_OPTIONS,
  HISTORY_SWIPE_DISTANCE_STEP,
  type HistorySwipeMapping,
  MAX_HISTORY_SWIPE_DISTANCE,
  MIN_HISTORY_SWIPE_DISTANCE,
} from "@/functions/settings/historySwipe";
import {
  EDGE_NAVIGATION_GESTURE_DISTANCE_STEP,
  type InteractionSettings,
  MAX_EDGE_NAVIGATION_GESTURE_DISTANCE,
  MIN_EDGE_NAVIGATION_GESTURE_DISTANCE,
} from "@/functions/settings/interactionSettings";
import {
  assignResponseActionFlick,
  RESPONSE_ACTION_FLICK_OPTIONS,
  type ResponseActionFlickAction,
  type ResponseActionFlickDirection,
  type ResponseActionFlickMapping,
} from "@/functions/thread/responseActionFlick";

import { useInteractionSettingsEditor } from "./useInteractionSettingsEditor";

type Props = {
  settings: InteractionSettings;
  onSave: (settings: InteractionSettings) => Promise<void>;
};

const FLICK_DIRECTION_OPTIONS: { value: ResponseActionFlickDirection; label: string; arrow: string }[] = [
  { value: "up", label: "上", arrow: "↑" },
  { value: "left", label: "左", arrow: "←" },
  { value: "right", label: "右", arrow: "→" },
  { value: "down", label: "下", arrow: "↓" },
];

const HISTORY_SWIPE_DIRECTIONS = [
  { key: "left", label: "左へスワイプ" },
  { key: "right", label: "右へスワイプ" },
] as const;

/** 左右それぞれに割り当てる閲覧画面の移動操作を表示する。 */
function HistorySwipeSelector({
  value,
  onChange,
  distance,
  onDistanceChange,
}: {
  value: HistorySwipeMapping;
  onChange: (value: HistorySwipeMapping) => void;
  distance: number;
  onDistanceChange: (value: number) => void;
}) {
  const { isDark } = useAppTheme();
  return (
    <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
      <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>左右スワイプで戻る・進む</Text>
      <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
        板一覧・スレッド一覧・レス一覧で使えます。「進む」で、戻る操作で閉じた板やスレッドを開きます。画像・動画の上は対象外です。
      </Text>
      {HISTORY_SWIPE_DIRECTIONS.map(({ key, label }) => (
        <View key={key} style={styles.flickSettings}>
          <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>{label}</Text>
          <View style={styles.flickActionOptions}>
            {HISTORY_SWIPE_ACTION_OPTIONS.map((option) => {
              const selected = value[key] === option.value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="button"
                  accessibilityLabel={`${label}を${option.label}にする`}
                  accessibilityState={{ selected }}
                  onPress={() => onChange({ ...value, [key]: option.value })}
                  style={[
                    styles.flickAction,
                    isDark && styles.segmentDark,
                    selected && styles.selectedSegment,
                    isDark && selected && styles.selectedSegmentDark,
                  ]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      isDark && settingsPanelStyles.textDark,
                      selected && styles.selectedSegmentText,
                      isDark && selected && styles.selectedSegmentTextDark,
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
      <View style={styles.flickSettings}>
        <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>左右スワイプ感度</Text>
        <NumericStepper
          value={distance}
          minimum={MIN_HISTORY_SWIPE_DISTANCE}
          maximum={MAX_HISTORY_SWIPE_DISTANCE}
          step={HISTORY_SWIPE_DISTANCE_STEP}
          suffix="px"
          decreaseLabel="左右スワイプの感度を高くする"
          increaseLabel="左右スワイプの感度を低くする"
          inputLabel="左右スワイプの反応距離を入力"
          onCommit={onDistanceChange}
        />
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          数値が小さいほど、短いスワイプで戻る・進む操作が反応します。
        </Text>
      </View>
    </View>
  );
}

type ResponseActionFlickSelectorProps = {
  value: ResponseActionFlickMapping;
  onChange: (value: ResponseActionFlickMapping) => void;
};

/** レス長押し後の上下左右へ割り当てる操作を、重複なしで選択する。 */
function ResponseActionFlickSelector({ value, onChange }: ResponseActionFlickSelectorProps) {
  const { isDark } = useAppTheme();
  const [direction, setDirection] = useState<ResponseActionFlickDirection>("up");
  const labelFor = (action: ResponseActionFlickAction) =>
    RESPONSE_ACTION_FLICK_OPTIONS.find((option) => option.value === action)?.label ?? action;

  return (
    <View style={styles.flickSettings}>
      <View style={styles.flickDirectionOptions}>
        {FLICK_DIRECTION_OPTIONS.map((option) => {
          const selected = direction === option.value;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${option.label}方向の操作を変更`}
              accessibilityState={{ selected }}
              key={option.value}
              onPress={() => setDirection(option.value)}
              style={[
                styles.flickDirection,
                isDark && styles.segmentDark,
                selected && styles.selectedSegment,
                isDark && selected && styles.selectedSegmentDark,
              ]}
            >
              <Text style={[styles.flickArrow, isDark && settingsPanelStyles.textDark]}>{option.arrow}</Text>
              <Text
                numberOfLines={1}
                style={[
                  styles.flickDirectionText,
                  isDark && settingsPanelStyles.textDark,
                  selected && styles.selectedSegmentText,
                  isDark && selected && styles.selectedSegmentTextDark,
                ]}
              >
                {labelFor(value[option.value])}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>
        {FLICK_DIRECTION_OPTIONS.find((option) => option.value === direction)?.label}方向へ割り当てる操作
      </Text>
      <View style={styles.flickActionOptions}>
        {RESPONSE_ACTION_FLICK_OPTIONS.map((option) => {
          const selected = value[direction] === option.value;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${FLICK_DIRECTION_OPTIONS.find((candidate) => candidate.value === direction)?.label}方向を${option.label}にする`}
              accessibilityState={{ selected }}
              key={option.value}
              onPress={() => onChange(assignResponseActionFlick(value, direction, option.value))}
              style={[
                styles.flickAction,
                isDark && styles.segmentDark,
                selected && styles.selectedSegment,
                isDark && selected && styles.selectedSegmentDark,
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  isDark && settingsPanelStyles.textDark,
                  selected && styles.selectedSegmentText,
                  isDark && selected && styles.selectedSegmentTextDark,
                ]}
              >
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * 左右スワイプ、曲げジェスチャー、レス長押しフリックの設定を表示する。
 * @param props 現在の操作設定と保存処理。
 * @returns ジェスチャー・フリック設定画面。
 */
export function GestureFlickSettingsPanel({ settings, onSave }: Props) {
  const { isDark } = useAppTheme();
  const { displaySettings, error, update: updateSetting } = useInteractionSettingsEditor(settings, onSave);

  return (
    <ScrollView contentContainerStyle={settingsPanelStyles.container}>
      <HistorySwipeSelector
        distance={displaySettings.historySwipeDistance}
        onDistanceChange={(historySwipeDistance) => updateSetting({ historySwipeDistance })}
        value={displaySettings.historySwipeMapping}
        onChange={(historySwipeMapping) => updateSetting({ historySwipeMapping })}
      />
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <View style={settingsPanelStyles.settingRow}>
          <View style={settingsPanelStyles.settingCopy}>
            <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
              曲げジェスチャーで先頭・末尾へ移動
            </Text>
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              画面の好きな位置から右へ動かし、上へ曲げると末尾、下へ曲げると先頭へ移動します。
            </Text>
          </View>
          <Switch
            accessibilityLabel="曲げジェスチャーで先頭・末尾へ移動"
            value={displaySettings.edgeNavigationGestureEnabled}
            onValueChange={(edgeNavigationGestureEnabled) => updateSetting({ edgeNavigationGestureEnabled })}
          />
        </View>
        {displaySettings.edgeNavigationGestureEnabled ? (
          <>
            <Text style={[settingsPanelStyles.label, isDark && settingsPanelStyles.textDark]}>ジェスチャー感度</Text>
            <NumericStepper
              value={displaySettings.edgeNavigationGestureDistance}
              minimum={MIN_EDGE_NAVIGATION_GESTURE_DISTANCE}
              maximum={MAX_EDGE_NAVIGATION_GESTURE_DISTANCE}
              step={EDGE_NAVIGATION_GESTURE_DISTANCE_STEP}
              suffix="px"
              decreaseLabel="ジェスチャー感度を高くする"
              increaseLabel="ジェスチャー感度を低くする"
              inputLabel="ジェスチャーの反応距離を入力"
              onCommit={(edgeNavigationGestureDistance) => updateSetting({ edgeNavigationGestureDistance })}
            />
            <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
              設定範囲は8〜160pxです。小さいほど曲がった後の短い移動で反応します。軌道は「右へ進んでから上または下」です。
            </Text>
          </>
        ) : null}
      </View>
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.title, isDark && settingsPanelStyles.textDark]}>
          レス長押しのフリック操作
        </Text>
        <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
          長押し後のパレットはタップでも操作できます。パレット上を上下左右へ滑らせると、選んだ操作を素早く実行します。
        </Text>
        <ResponseActionFlickSelector
          value={displaySettings.responseActionFlickMapping}
          onChange={(responseActionFlickMapping) => updateSetting({ responseActionFlickMapping })}
        />
      </View>
      {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  segmentDark: { borderColor: "#475569", backgroundColor: "#202631" },
  selectedSegment: { borderColor: "#2563eb", backgroundColor: "#dbeafe" },
  selectedSegmentDark: { borderColor: "#60a5fa", backgroundColor: "#172554" },
  segmentText: { color: "#475569", fontSize: 13, fontWeight: "700" },
  selectedSegmentText: { color: "#1d4ed8" },
  selectedSegmentTextDark: { color: "#dbeafe" },
  flickSettings: { gap: 12 },
  flickDirectionOptions: { flexDirection: "row", gap: 7 },
  flickDirection: {
    flex: 1,
    minWidth: 0,
    minHeight: 58,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 9,
    backgroundColor: "#f8fafc",
  },
  flickArrow: { color: "#334155", fontSize: 18, fontWeight: "800" },
  flickDirectionText: { color: "#475569", fontSize: 11, fontWeight: "700" },
  flickActionOptions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  flickAction: {
    minHeight: 40,
    minWidth: 78,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 8,
    backgroundColor: "#f8fafc",
  },
  error: { color: "#b91c1c" },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
});
