/** Androidで保護画面を長押しした指が離れる前にモーダルを破棄しないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

/** 実際の保護画面のPressableへ、端末別のタッチ列を渡せるようにする。 */
function fixture(os) {
  const { DisplayProtectionModal } = loadTypeScriptModule(new URL("./DisplayProtectionModal.tsx", import.meta.url), {
    react: { useRef: (current) => ({ current }) },
    "react/jsx-runtime": jsx,
    "react-native": { Platform: { OS: os }, Modal: "Modal", Pressable: "Pressable", StyleSheet: { create: (s) => s } },
    "expo-keep-awake": { useKeepAwake() {} },
    "expo-navigation-bar": { NavigationBar: "NavigationBar" },
    "expo-status-bar": { StatusBar: "StatusBar" },
  });
  let closed = 0;
  const content = DisplayProtectionModal({ visible: true, onClose: () => closed++ }).props.children;
  const surface = content.type(content.props).props.children.find((child) => child.type === "Pressable");
  return { ...surface.props, count: () => closed };
}

const down = { nativeEvent: { touches: [{}] } };
const up = { nativeEvent: { touches: [] } };

test("Androidの短押し・取消では閉じず、長押し後の最後の離指で一度だけ閉じる", () => {
  const surface = fixture("android");
  surface.onTouchStart(down);
  surface.onTouchEnd(up);
  surface.onTouchStart(down);
  surface.onLongPress(down);
  surface.onTouchCancel();
  surface.onTouchEnd(up);
  assert.equal(surface.count(), 0);
  surface.onTouchStart(down);
  surface.onLongPress(down);
  surface.onTouchStart({ nativeEvent: { touches: [{}, {}] } });
  surface.onTouchEnd(down);
  assert.equal(surface.count(), 0);
  surface.onTouchEnd(up);
  surface.onTouchEnd(up);
  assert.equal(surface.count(), 1);
});

test("Androidの非タッチ操作とiOS・Webの長押しはその場で閉じる", () => {
  for (const os of ["android", "ios", "web"]) {
    const surface = fixture(os);
    surface.onLongPress(os === "android" ? up : down);
    assert.equal(surface.count(), 1);
  }
});
