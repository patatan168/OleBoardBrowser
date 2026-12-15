/** スレッド操作行から履歴削除の確認を開く経路と、処理中の操作制限を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** ネイティブ表示を置き換え、実コンポーネントの操作と状態遷移を保持する。 */
function fixture() {
  const calls = [];
  const { react, jsx, nodes, render } = componentFixture();
  const { ThreadListActionMenu } = loadProjectModule(new URL("./ThreadListActionMenu.tsx", import.meta.url), {
    react,
    "react/jsx-runtime": jsx,
    "expo-clipboard": { setStringAsync: async (text) => calls.push(text) },
    "react-native": {
      ActivityIndicator: "ActivityIndicator",
      Modal: "Modal",
      Platform: { OS: "android" },
      Pressable: "Pressable",
      ScrollView: "ScrollView",
      Text: "Text",
      View: "View",
      StyleSheet: { create: (styles) => styles },
      useWindowDimensions: () => ({ width: 430, height: 850 }),
    },
    "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
  });
  const props = {
    thread: { title: "Fixture", url: "https://example.test/test/read.cgi/news/1760000010/", responseCount: 4 },
    onRate: (level) => calls.push(level),
    onClose: () => calls.push("close"),
    onDeleteHistory: () => calls.push("delete"),
    onMoveToArchive: () => calls.push("archive"),
  };
  return {
    calls,
    render(options) {
      const modal = render(ThreadListActionMenu, { ...props, ...options });
      const confirmation = nodes(modal).find((node) => node.type?.name === "ThreadHistoryDeleteConfirmation");
      const rendered = confirmation ? [modal, confirmation.type(confirmation.props)] : modal;
      return {
        close: modal.props.onRequestClose,
        drag: nodes(rendered).find((node) => node.props.onResponderGrant)?.props,
        litStars: nodes(rendered).filter((node) => node.type === "Text" && node.props.children === "★").length,
        button: (title) =>
          nodes(rendered).find(
            (node) =>
              node.type === "Pressable" &&
              nodes(node.props.children).some((child) => child.type === "Text" && child.props.children === title),
          )?.props,
        progressVisible: nodes(rendered).some((node) => node.type === "ActivityIndicator"),
      };
    },
  };
}

test("履歴がある場合だけ削除行を出し、確認画面の戻る操作と確定を区別する", () => {
  const menu = fixture();
  assert.equal(menu.render({ hasHistory: false }).button("閲覧履歴を削除"), undefined);

  const open = () => menu.render({ hasHistory: true, busy: false });
  open().button("閲覧履歴を削除").onPress();
  open().close();
  assert.equal(open().button("削除"), undefined);
  assert.deepEqual(menu.calls, []);

  open().button("閲覧履歴を削除").onPress();
  open().button("削除").onPress();
  assert.deepEqual(menu.calls, ["delete"]);
});

test("処理中はアーカイブ行に進捗を出し、削除行やメニュー閉じを無効にする", () => {
  const menu = fixture();
  const busy = menu.render({ hasHistory: true, busy: true });
  assert.equal(busy.progressVisible, true);
  assert.equal(busy.button("DATアーカイブへ移動").disabled, true);
  assert.equal(busy.button("閲覧履歴を削除").disabled, true);
  busy.close();
  assert.deepEqual(menu.calls, []);
});

test("DATを指すスレッドでも、選んだ形式で閲覧URLをコピーする", () => {
  const menu = fixture();
  const thread = { title: "テスト", url: "https://example.test/news/dat/1760000010.dat", responseCount: 4 };
  const url = "https://example.test/test/read.cgi/news/1760000010/";
  menu.render({ thread }).button("スレッドのURLだけコピー").onPress();
  menu.render({ thread }).button("スレッドタイトルとURLをコピー").onPress();
  assert.deepEqual(menu.calls, [url, "close", `${thread.title}\n${url}`, "close"]);
});

test("横ドラッグは点灯を即時更新し、左端で解除、割り込みで元の評価に戻す", () => {
  const menu = fixture();
  const open = () => menu.render({ rating: 2 });
  const event = (pageX) => ({ nativeEvent: { locationX: 22, pageX } });
  const drag = open().drag;
  drag.onResponderGrant(event(122));
  assert.equal(open().litStars, 1);
  drag.onResponderMove(event(315));
  assert.equal(open().litStars, 5);
  drag.onResponderMove(event(99));
  assert.equal(open().litStars, 0);
  drag.onResponderTerminate();
  assert.equal(open().litStars, 2);
  drag.onResponderRelease(event(99));
  assert.deepEqual(menu.calls, []);
  drag.onResponderGrant(event(122));
  drag.onResponderRelease(event(99));
  assert.deepEqual(menu.calls, [0]);
});
