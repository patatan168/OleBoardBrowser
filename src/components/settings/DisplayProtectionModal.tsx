import { useKeepAwake } from "expo-keep-awake";
import { NavigationBar } from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import { useRef } from "react";
import { Modal, Platform, Pressable, StyleSheet } from "react-native";

type Props = {
  onClose: () => void;
  visible: boolean;
};

/**
 * 現在の検証画面をマウントしたまま覆い、端末ロックと焼き付きを避ける全黒モーダル。
 * @param props 表示状態と、元の画面へ戻す処理。
 * @returns 表示中だけ点灯を維持する全画面モーダル。
 */
export function DisplayProtectionModal({ onClose, visible }: Props) {
  return (
    <Modal
      animationType="none"
      hardwareAccelerated
      navigationBarTranslucent
      onRequestClose={onClose}
      presentationStyle="fullScreen"
      statusBarTranslucent
      visible={visible}
    >
      <DisplayProtectionContent onClose={onClose} />
    </Modal>
  );
}

/** 表示中だけ画面消灯を抑止し、システムバーを含めて全黒で覆う。 */
function DisplayProtectionContent({ onClose }: Pick<Props, "onClose">) {
  const closeOnRelease = useRef(false);
  useKeepAwake("display-protection", { suppressDeactivateWarnings: true });

  return (
    <>
      <StatusBar hidden />
      <NavigationBar hidden />
      <Pressable
        accessibilityHint={
          Platform.OS === "android" ? "長押しして指を離すと元の画面へ戻ります" : "長押しすると元の画面へ戻ります"
        }
        accessibilityLabel="画面保護中"
        accessibilityRole="button"
        onTouchStart={(event) => {
          if (event.nativeEvent.touches.length === 1) closeOnRelease.current = false;
        }}
        onLongPress={(event) => {
          // Androidで離指前にモーダルを破棄すると、背面へ戻った直後のタッチが失われる。
          if (Platform.OS === "android" && event.nativeEvent.touches?.length) closeOnRelease.current = true;
          else onClose();
        }}
        onTouchCancel={() => {
          closeOnRelease.current = false;
        }}
        onTouchEnd={(event) => {
          if (!closeOnRelease.current || event.nativeEvent.touches.length > 0) return;
          closeOnRelease.current = false;
          onClose();
        }}
        style={styles.screen}
      />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#000" },
});
