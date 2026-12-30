/** スレッドを開いたまま自動スクロールの速度と末尾でのレス取得間隔を調整する。 */
import { Host, Slider } from "@expo/ui";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import {
  AUTO_SCROLL_REFRESH_SECONDS,
  AUTO_SCROLL_SPEED,
  type AutoScrollSettings,
} from "@/functions/settings/interactionSettings";

type Props = {
  settings: AutoScrollSettings;
  onClose: (changes?: Partial<AutoScrollSettings>) => void;
};

type AdjustmentProps = {
  title: string;
  value: number;
  suffix: string;
  range: { minimum: number; maximum: number; step: number };
  testID: string;
  onChange: (value: number) => void;
};

/** スライダーで大きく動かし、左右のボタンで1段階ずつ微調整する。 */
function Adjustment({ title, value, suffix, range, testID, onChange }: AdjustmentProps) {
  const { isDark, palette } = useAppTheme();
  const { minimum, maximum, step } = range;
  return (
    <View style={styles.adjustment}>
      <View style={styles.row}>
        <Text style={[styles.label, { color: palette.text }]}>{title}</Text>
        <Text style={{ color: palette.secondaryText }}>
          {value} {suffix}
        </Text>
      </View>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}を減らす`}
          disabled={value <= minimum}
          style={styles.step}
          onPress={() => onChange(value - step)}
        >
          <Text style={[styles.symbol, { color: value <= minimum ? palette.secondaryText : palette.link }]}>−</Text>
        </Pressable>
        <Host colorScheme={isDark ? "dark" : "light"} matchContents={{ vertical: true }} style={styles.slider}>
          <Slider min={minimum} max={maximum} step={step} value={value} onValueChange={onChange} testID={testID} />
        </Host>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}を増やす`}
          disabled={value >= maximum}
          style={styles.step}
          onPress={() => onChange(value + step)}
        >
          <Text style={[styles.symbol, { color: value >= maximum ? palette.secondaryText : palette.link }]}>＋</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** 完了と端末の戻る操作で、変更した項目だけを一度に保存する。 */
export function ThreadAutoScrollSettingsModal({ settings, onClose }: Props) {
  const [initial] = useState(settings);
  const [speed, setSpeed] = useState(initial.autoScrollSpeed);
  const [seconds, setSeconds] = useState(initial.autoScrollRefreshIntervalSeconds);
  const { palette } = useAppTheme();
  const finish = () => {
    const changes: Partial<AutoScrollSettings> = {};
    if (speed !== initial.autoScrollSpeed) changes.autoScrollSpeed = speed;
    if (seconds !== initial.autoScrollRefreshIntervalSeconds) changes.autoScrollRefreshIntervalSeconds = seconds;
    onClose(Object.keys(changes).length ? changes : undefined);
  };
  return (
    <Modal transparent animationType="fade" onRequestClose={finish}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: palette.surface }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            自動スクロール
          </Text>
          <ScrollView style={styles.controls} contentContainerStyle={styles.fields}>
            <Adjustment
              title="速度"
              value={speed}
              suffix="dp/秒"
              range={AUTO_SCROLL_SPEED}
              testID="thread-auto-scroll-speed"
              onChange={setSpeed}
            />
            <Adjustment
              title="レス取得間隔"
              value={seconds}
              suffix="秒"
              range={AUTO_SCROLL_REFRESH_SECONDS}
              testID="thread-auto-scroll-refresh-interval"
              onChange={setSeconds}
            />
            <Text style={{ color: palette.secondaryText }}>
              末尾で新着を確認します（{AUTO_SCROLL_REFRESH_SECONDS.minimum}〜{AUTO_SCROLL_REFRESH_SECONDS.maximum}秒）。
            </Text>
          </ScrollView>
          <Pressable accessibilityRole="button" onPress={finish} style={styles.close}>
            <Text style={[styles.title, { color: palette.link }]}>完了</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20, backgroundColor: "#0008" },
  panel: { width: "100%", maxWidth: 360, maxHeight: "100%", padding: 20, gap: 12, borderRadius: 16 },
  title: { fontSize: 16, fontWeight: "700" },
  controls: { flexGrow: 0, flexShrink: 1 },
  fields: { gap: 10 },
  adjustment: { gap: 4 },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" },
  label: { fontSize: 15, fontWeight: "600" },
  step: { width: 44, height: 44, justifyContent: "center", alignItems: "center" },
  symbol: { fontSize: 22, fontWeight: "600" },
  slider: { flex: 1 },
  close: { alignSelf: "flex-end", minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
});
