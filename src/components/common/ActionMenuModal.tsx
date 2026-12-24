/** 長押しで開く操作メニューの背景、セーフエリア、横画面のスクロールを共通化する。 */
import type { ReactNode } from "react";
import { Modal, Pressable, ScrollView, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { usePopupLayout } from "./usePopupLayout";

type Props = {
  visible: boolean;
  closeLabel: string;
  isDark: boolean;
  panelStyle?: StyleProp<ViewStyle>;
  scrollEnabled?: boolean;
  children: ReactNode;
  onClose: () => void;
};

/** 操作ボタンを下部に表示し、横画面ではパネル全体をスクロールできるようにする。 */
export function ActionMenuModal({ visible, closeLabel, isDark, panelStyle, scrollEnabled, children, onClose }: Props) {
  const layout = usePopupLayout();
  const Panel = layout.isLandscape ? ScrollView : View;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={styles.safeArea}>
        <View style={[styles.overlay, layout.overlayStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={closeLabel}
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <Panel
            {...(layout.isLandscape ? { scrollEnabled } : {})}
            accessibilityViewIsModal
            style={[styles.panel, layout.panelStyle, isDark && styles.panelDark, panelStyle]}
          >
            {children}
          </Panel>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.48)" },
  overlay: { flex: 1, justifyContent: "flex-end", padding: 12 },
  panel: {
    width: "100%",
    maxWidth: 520,
    alignSelf: "center",
    overflow: "hidden",
    borderRadius: 16,
    backgroundColor: "#fff",
    elevation: 12,
  },
  panelDark: { backgroundColor: "#171c26" },
});
