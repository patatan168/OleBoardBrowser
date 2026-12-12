/** 全画面モーダルのセーフエリア、見出し、閉じる操作を共通化する。 */
import type { ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LINK_COLORS } from "@/constants/theme";

type Props = {
  visible: boolean;
  title: string;
  closeLabel: string;
  children: ReactNode;
  onClose: () => void;
  onRequestClose?: () => void;
  showClosePressedState?: boolean;
  appearance?: "document" | "settings";
  fitTitle?: boolean;
};

/** 見出しと閉じるボタンを表示する。端末の戻る操作に、画面内の戻り処理も指定できる。 */
export function FullScreenModal({
  visible,
  title,
  closeLabel,
  children,
  onClose,
  onRequestClose = onClose,
  appearance = "document",
  showClosePressedState = appearance === "document",
  fitTitle = true,
}: Props) {
  const { isDark } = useAppTheme();
  const isSettings = appearance === "settings";
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onRequestClose}>
      <OuterThemedSafeAreaView
        style={[styles.container, isDark && (isSettings ? styles.settingsContainerDark : styles.containerDark)]}
      >
        <View style={[styles.header, isSettings && styles.settingsHeader, isDark && styles.headerDark]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={onClose}
            style={({ pressed }) => [styles.closeButton, pressed && showClosePressedState && styles.closeButtonPressed]}
          >
            <Text allowFontScaling={false} style={[styles.closeIcon, isDark && styles.linkTextDark]}>
              ‹
            </Text>
          </Pressable>
          <Text
            adjustsFontSizeToFit={fitTitle}
            maxFontSizeMultiplier={fitTitle ? 1.2 : undefined}
            minimumFontScale={fitTitle ? 0.75 : undefined}
            numberOfLines={1}
            style={[
              styles.title,
              isSettings && styles.settingsTitle,
              fitTitle && styles.fitTitle,
              isDark && styles.primaryTextDark,
            ]}
          >
            {title}
          </Text>
          <View style={styles.headerSpacer} />
        </View>
        {children}
      </OuterThemedSafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  settingsContainerDark: { backgroundColor: "#0b0f16" },
  containerDark: { backgroundColor: "#11161f" },
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: "#dbe3ec",
    backgroundColor: "#fff",
  },
  settingsHeader: { borderBottomColor: "#cbd5e1" },
  headerDark: { borderBottomColor: "#303846", backgroundColor: "#171c26" },
  title: { flex: 1, color: "#0f172a", fontSize: 18, fontWeight: "700", textAlign: "center" },
  settingsTitle: { fontSize: 20 },
  fitTitle: { minWidth: 0 },
  closeButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  closeButtonPressed: { opacity: 0.55 },
  closeIcon: { color: "#2563eb", fontSize: 34, lineHeight: 38 },
  headerSpacer: { width: 64 },
  primaryTextDark: { color: "#f1f5f9" },
  linkTextDark: { color: LINK_COLORS.dark },
});
