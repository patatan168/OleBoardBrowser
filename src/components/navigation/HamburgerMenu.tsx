/** 設定や履歴などへ移動する、左側のメニューを表示する。 */

import { StatusBar } from "expo-status-bar";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { useOpenTutorial } from "@/components/tutorial/TutorialProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { LINK_COLORS } from "@/constants/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onOpenNgSettings: () => void;
  onOpenAliasSettings: () => void;
  onOpenWordMarkerSettings?: () => void;
  onOpenMemoPad: () => void;
  onOpenUploadHistory: () => void;
  onOpenArchives: () => void;
  onOpenDisclaimer: () => void;
  onOpenLicenses: () => void;
  onOpenUserPolicy: () => void;
};

type MenuItem = {
  title: string;
  onPress: (() => void) | undefined;
  accessibilityLabel?: string;
  pressFeedback?: "light" | "none";
};

/**
 * 画面左側から設定へ移動するハンバーガーメニューを表示する。
 * @param props 表示状態、終了処理、設定画面への遷移処理。
 * @returns オーバーレイ付きのサイドメニュー。
 */
export function HamburgerMenu({
  visible,
  onClose,
  onOpenSettings,
  onOpenNgSettings,
  onOpenAliasSettings,
  onOpenWordMarkerSettings,
  onOpenMemoPad,
  onOpenUploadHistory,
  onOpenArchives,
  onOpenDisclaimer,
  onOpenLicenses,
  onOpenUserPolicy,
}: Props) {
  const { isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const openTutorial = useOpenTutorial();
  const items: readonly MenuItem[] = [
    { title: "設定", onPress: onOpenSettings },
    {
      title: "キーワードマーカー",
      accessibilityLabel: "キーワードマーカーを開く",
      onPress: onOpenWordMarkerSettings,
      pressFeedback: "none",
    },
    { title: "NG設定", onPress: onOpenNgSettings },
    { title: "名前付け設定", onPress: onOpenAliasSettings },
    { title: "メモ帳", onPress: onOpenMemoPad },
    { title: "アップロード履歴", onPress: onOpenUploadHistory },
    { title: "DATアーカイブ", onPress: onOpenArchives },
    { title: "免責事項", onPress: onOpenDisclaimer },
    { title: "ライセンス", onPress: onOpenLicenses },
    { title: "利用ルール・データ・報告", onPress: onOpenUserPolicy },
    {
      title: "チュートリアル",
      onPress: () => {
        onClose();
        openTutorial();
      },
      pressFeedback: "light",
    },
  ];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <StatusBar style={isDark ? "light" : "dark"} />
        <View
          pointerEvents="none"
          style={[styles.topSafeArea, { height: insets.top }, isDark && styles.topSafeAreaDark]}
        />
        <View
          style={[
            styles.overlay,
            {
              paddingTop: insets.top,
              paddingRight: insets.right,
              paddingBottom: insets.bottom,
              paddingLeft: insets.left,
            },
          ]}
        >
          <View style={[styles.panel, isDark && styles.panelDark]}>
            <View style={[styles.header, isDark && styles.borderDark]}>
              <Text style={[styles.title, isDark && styles.textDark]}>メニュー</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="メニューを閉じる"
                hitSlop={8}
                onPress={onClose}
                style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
              >
                <Text style={[styles.closeText, isDark && styles.closeTextDark]}>{"<"}</Text>
              </Pressable>
            </View>
            <ScrollView>
              {items.map(({ title, onPress, accessibilityLabel, pressFeedback }) =>
                onPress ? (
                  <Pressable
                    key={title}
                    accessibilityRole="button"
                    accessibilityLabel={accessibilityLabel}
                    onPress={onPress}
                    style={({ pressed }) => [
                      styles.item,
                      isDark && styles.borderDark,
                      pressed && pressFeedback !== "none" && styles.pressed,
                      isDark && pressed && pressFeedback === undefined && styles.pressedDark,
                    ]}
                  >
                    <Text style={[styles.itemText, isDark && styles.textDark]}>{title}</Text>
                    <Text style={styles.chevron}>›</Text>
                  </Pressable>
                ) : null,
              )}
            </ScrollView>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="メニューを閉じる"
            onPress={onClose}
            style={styles.dismissArea}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.45)" },
  topSafeArea: { position: "absolute", top: 0, right: 0, left: 0, zIndex: 1, backgroundColor: "#fff" },
  topSafeAreaDark: { backgroundColor: "#151a23" },
  overlay: { flex: 1, flexDirection: "row" },
  panel: { width: 300, maxWidth: "82%", backgroundColor: "#fff" },
  panelDark: { backgroundColor: "#151a23" },
  dismissArea: { flex: 1 },
  header: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 18,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  title: { flex: 1, fontSize: 20, fontWeight: "700", color: "#0f172a" },
  closeButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  closeText: { color: "#2563eb", fontSize: 28, lineHeight: 32, fontWeight: "500" },
  closeTextDark: { color: LINK_COLORS.dark },
  item: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  pressed: { backgroundColor: "#f1f5f9" },
  pressedDark: { backgroundColor: "#252c38" },
  borderDark: { borderBottomColor: "#303846" },
  textDark: { color: "#f1f5f9" },
  itemText: { flex: 1, fontSize: 16, fontWeight: "600", color: "#0f172a" },
  chevron: { fontSize: 24, color: LIGHT_MODE_CONTRAST_COLORS.mutedIcon },
});
