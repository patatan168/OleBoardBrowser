import { Host, Slider } from "@expo/ui";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import {
  AUTO_SCROLL_SPEED_STEP,
  MAX_AUTO_SCROLL_SPEED,
  MIN_AUTO_SCROLL_SPEED,
} from "@/functions/settings/interactionSettings";

type Props = {
  speed: number;
  onClose: (speed: number) => void;
};

/** 自動スクロールの速度をスライダーで調整する。 */
export function ThreadAutoScrollSpeedModal({ speed: initialSpeed, onClose }: Props) {
  const [speed, setSpeed] = useState(initialSpeed);
  const { isDark, palette } = useAppTheme();
  return (
    <Modal transparent animationType="fade" onRequestClose={() => onClose(speed)}>
      <View style={styles.backdrop}>
        <View accessibilityViewIsModal style={[styles.panel, { backgroundColor: palette.surface }]}>
          <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
            自動スクロールの速度
          </Text>
          <Text style={{ color: palette.secondaryText }}>{speed} dp/秒</Text>
          <Host colorScheme={isDark ? "dark" : "light"} matchContents={{ vertical: true }} style={styles.slider}>
            <Slider
              min={MIN_AUTO_SCROLL_SPEED}
              max={MAX_AUTO_SCROLL_SPEED}
              step={AUTO_SCROLL_SPEED_STEP}
              value={speed}
              onValueChange={setSpeed}
              testID="thread-auto-scroll-speed"
            />
          </Host>
          <View style={styles.labels}>
            <Text style={{ color: palette.secondaryText }}>遅い</Text>
            <Text style={{ color: palette.secondaryText }}>速い</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => onClose(speed)} style={styles.close}>
            <Text style={[styles.title, { color: palette.link }]}>完了</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: "center", justifyContent: "center", padding: 20, backgroundColor: "#0008" },
  panel: { width: "100%", maxWidth: 360, padding: 20, gap: 8, borderRadius: 16 },
  title: { fontSize: 16, fontWeight: "700" },
  slider: { width: "100%" },
  labels: { flexDirection: "row", justifyContent: "space-between" },
  close: { alignSelf: "flex-end", minHeight: 44, justifyContent: "center", paddingHorizontal: 12 },
});
