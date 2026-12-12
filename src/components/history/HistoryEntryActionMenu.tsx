/** メモとアップロード履歴が共用する長押し操作メニュー。 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionMenuModal } from "@/components/common/ActionMenuModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";

type Props = {
  visible: boolean;
  closeLabel: string;
  title: string;
  subtitle?: string;
  selectableUrl?: string;
  errorMessage?: string;
  actions: readonly MenuActionProps[];
  onClose: () => void;
};

/** 操作順を維持し、横画面のスクロール、暗色表示、背景・キャンセルからの閉じ方を統一する。 */
export function HistoryEntryActionMenu({
  visible,
  closeLabel,
  title,
  subtitle,
  selectableUrl,
  errorMessage,
  actions,
  onClose,
}: Props) {
  const { isDark } = useAppTheme();
  return (
    <ActionMenuModal visible={visible} closeLabel={closeLabel} isDark={isDark} onClose={onClose}>
      <View style={[styles.heading, isDark && styles.headingDark]}>
        <Text numberOfLines={2} style={[styles.title, isDark && styles.textDark]}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={2} style={[styles.secondary, isDark && styles.secondaryDark]}>
            {subtitle}
          </Text>
        ) : null}
        {selectableUrl ? (
          <Text numberOfLines={3} selectable style={[styles.url, isDark && styles.secondaryDark]}>
            {selectableUrl}
          </Text>
        ) : null}
        {errorMessage ? (
          <Text
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[styles.error, isDark && styles.errorDark]}
          >
            {errorMessage}
          </Text>
        ) : null}
      </View>
      {actions.map((action) => (
        <MenuAction key={action.title} {...action} dark={isDark} />
      ))}
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={({ pressed }) => [
          styles.cancel,
          isDark && styles.borderDark,
          pressed && styles.pressed,
          isDark && pressed && styles.pressedDark,
        ]}
      >
        <Text style={[styles.cancelText, isDark && styles.textDark]}>キャンセル</Text>
      </Pressable>
    </ActionMenuModal>
  );
}

type MenuActionProps = {
  description?: string;
  destructive?: boolean;
  onPress: () => void;
  title: string;
};

/** 説明付きの履歴操作行。 */
function MenuAction({ dark, description, destructive = false, onPress, title }: MenuActionProps & { dark: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        dark && styles.borderDark,
        pressed && styles.pressed,
        dark && pressed && styles.pressedDark,
      ]}
    >
      <Text style={[styles.actionTitle, dark && styles.actionTitleDark, destructive && styles.destructive]}>
        {title}
      </Text>
      {description ? <Text style={[styles.description, dark && styles.secondaryDark]}>{description}</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 12, backgroundColor: "#f8fafc" },
  headingDark: { backgroundColor: "#11161f" },
  title: { color: "#0f172a", fontSize: 16, fontWeight: "700" },
  secondary: { marginTop: 4, color: "#64748b", fontSize: 12 },
  url: { marginTop: 5, color: "#475569", fontSize: 12 },
  secondaryDark: { color: "#a8b3c4" },
  textDark: { color: "#f1f5f9" },
  error: { marginTop: 4, color: "#b91c1c", fontSize: 12 },
  errorDark: { color: "#fca5a5" },
  action: {
    minHeight: 62,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  borderDark: { borderTopColor: "#303846" },
  actionTitle: { color: LINK_COLORS.light, fontSize: 15, fontWeight: "700" },
  actionTitleDark: { color: LINK_COLORS.dark },
  destructive: { color: "#dc2626" },
  description: { marginTop: 3, color: "#64748b", fontSize: 12 },
  cancel: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#cbd5e1",
  },
  cancelText: { color: "#334155", fontSize: 14, fontWeight: "700" },
  pressed: { backgroundColor: "#eff6ff" },
  pressedDark: { backgroundColor: "#252c38" },
});
