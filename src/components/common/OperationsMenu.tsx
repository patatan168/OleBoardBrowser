/** 板とスレッドの操作を共通の見出しとボタンで表示する。 */
import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionMenuModal } from "@/components/common/ActionMenuModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";

type Action = {
  title: string;
  description: string;
  run: (() => void) | undefined;
  disabled?: boolean;
};

type Props = {
  visible: boolean;
  title: string;
  closeLabel: string;
  actions: readonly Action[];
  children?: ReactNode;
  scrollEnabled?: boolean;
  onClose: () => void;
};

/** 操作を選択したらメニューを閉じてから遷移する。 */
export function OperationsMenu({ visible, title, closeLabel, actions, children, scrollEnabled, onClose }: Props) {
  const { customColorsEnabled, isDark, palette } = useAppTheme();
  return (
    <ActionMenuModal
      visible={visible}
      scrollEnabled={scrollEnabled}
      closeLabel={closeLabel}
      isDark={isDark}
      onClose={onClose}
      panelStyle={customColorsEnabled && { backgroundColor: palette.surface }}
    >
      <View
        style={[
          styles.heading,
          isDark && styles.headingDark,
          customColorsEnabled && { backgroundColor: palette.background },
        ]}
      >
        <Text style={[styles.title, isDark && styles.textDark, customColorsEnabled && { color: palette.text }]}>
          {title}
        </Text>
      </View>
      {children}
      {actions.map((action) => (
        <Pressable
          key={action.title}
          accessibilityRole="button"
          accessibilityState={action.disabled === undefined ? undefined : { disabled: action.disabled }}
          disabled={action.disabled}
          onPress={() => {
            if (!action.run) return;
            onClose();
            action.run();
          }}
          style={({ pressed }) => [
            styles.action,
            isDark && styles.borderDark,
            pressed && (isDark ? styles.actionPressedDark : styles.actionPressed),
            action.disabled && styles.disabled,
          ]}
        >
          <Text
            style={[
              styles.actionTitle,
              isDark && styles.actionTitleDark,
              customColorsEnabled && { color: palette.link },
            ]}
          >
            {action.title}
          </Text>
          <Text
            style={[
              styles.actionDescription,
              isDark && styles.secondaryTextDark,
              customColorsEnabled && { color: palette.secondaryText },
            ]}
          >
            {action.description}
          </Text>
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={({ pressed }) => [
          styles.cancel,
          isDark && styles.borderDark,
          pressed && (isDark ? styles.actionPressedDark : styles.actionPressed),
        ]}
      >
        <Text style={[styles.cancelText, isDark && styles.textDark, customColorsEnabled && { color: palette.text }]}>
          キャンセル
        </Text>
      </Pressable>
    </ActionMenuModal>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 18, paddingVertical: 16, backgroundColor: "#f8fafc" },
  headingDark: { backgroundColor: "#11161f" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  borderDark: { borderTopColor: "#303846" },
  action: {
    minHeight: 68,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  actionTitle: { color: LINK_COLORS.light, fontSize: 15, fontWeight: "700" },
  actionTitleDark: { color: LINK_COLORS.dark },
  actionDescription: { marginTop: 3, color: "#64748b", fontSize: 12 },
  actionPressed: { backgroundColor: "#eff6ff" },
  actionPressedDark: { backgroundColor: "#252c38" },
  disabled: { opacity: 0.4 },
  cancel: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  cancelText: { color: "#334155", fontSize: 14, fontWeight: "700" },
});
