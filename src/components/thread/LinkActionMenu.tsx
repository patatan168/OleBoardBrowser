/** 本文中のリンクを長押ししたときに使える操作を表示する。 */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { ActionMenuModal } from "@/components/common/ActionMenuModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";
import { threadActionMenuStyles } from "./threadActionMenuStyles";

type Props = {
  url: string | null;
  onCopy: () => void;
  onAddNgRule: () => void;
  onShare: () => void;
  onClose: () => void;
};

/** リンク操作の見出しと説明を、共通の押下状態と配色で表示する。 */
function LinkActionRow({
  isDark,
  title,
  description,
  onPress,
}: {
  isDark: boolean;
  title: string;
  description: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        isDark && threadActionMenuStyles.borderDark,
        pressed && styles.actionPressed,
        isDark && pressed && threadActionMenuStyles.actionPressedDark,
      ]}
    >
      <Text style={[styles.actionTitle, isDark && styles.actionTitleDark]}>{title}</Text>
      <Text style={[styles.actionDescription, isDark && threadActionMenuStyles.secondaryTextDark]}>{description}</Text>
    </Pressable>
  );
}

/** 長押ししたURLに対するコピー、NG登録、共有操作を表示する。 */
export function LinkActionMenu({ url, onCopy, onAddNgRule, onShare, onClose }: Props) {
  const { isDark } = useAppTheme();
  return (
    <ActionMenuModal visible={url !== null} closeLabel="リンク操作メニューを閉じる" isDark={isDark} onClose={onClose}>
      <View style={[threadActionMenuStyles.heading, isDark && threadActionMenuStyles.headingDark]}>
        <Text style={[threadActionMenuStyles.title, isDark && threadActionMenuStyles.textDark]}>リンク操作</Text>
        <Text numberOfLines={3} selectable style={[styles.url, isDark && threadActionMenuStyles.secondaryTextDark]}>
          {url}
        </Text>
      </View>
      <LinkActionRow
        isDark={isDark}
        title="コピー"
        description="リンクをクリップボードへコピーします"
        onPress={onCopy}
      />
      <LinkActionRow
        isDark={isDark}
        title="NGに設定"
        description="本文のNG条件としてリンクを登録します"
        onPress={onAddNgRule}
      />
      <LinkActionRow isDark={isDark} title="共有" description="端末の共有メニューを開きます" onPress={onShare} />
      <Pressable
        accessibilityRole="button"
        onPress={onClose}
        style={({ pressed }) => [
          styles.cancel,
          isDark && threadActionMenuStyles.borderDark,
          pressed && styles.cancelPressed,
          isDark && pressed && threadActionMenuStyles.actionPressedDark,
        ]}
      >
        <Text style={[styles.cancelText, isDark && threadActionMenuStyles.textDark]}>キャンセル</Text>
      </Pressable>
    </ActionMenuModal>
  );
}

const styles = StyleSheet.create({
  url: { marginTop: 5, color: "#475569", fontSize: 12 },
  action: {
    minHeight: 64,
    justifyContent: "center",
    paddingHorizontal: 18,
    borderTopWidth: 1,
    borderTopColor: "#e2e8f0",
  },
  actionPressed: { backgroundColor: "#eff6ff" },
  actionTitle: { color: "#1d4ed8", fontSize: 15, fontWeight: "700" },
  actionTitleDark: { color: LINK_COLORS.dark },
  actionDescription: { marginTop: 3, color: "#64748b", fontSize: 12 },
  cancel: {
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderTopWidth: 1,
    borderTopColor: "#cbd5e1",
  },
  cancelPressed: { backgroundColor: "#f1f5f9" },
  cancelText: { color: "#334155", fontSize: 14, fontWeight: "700" },
});
