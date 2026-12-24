/** 閲覧中の操作メニューの項目と、評価・NG登録の引き継ぎを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("先頭の星で評価を変更でき、スレタイNGは表示中のタイトルと板で開く", () => {
  const { react, jsx, nodes, render } = componentFixture();
  const { ThreadActionMenu } = loadProjectModule(new URL("./ThreadActionMenu.tsx", import.meta.url), {
    react,
    "react/jsx-runtime": jsx,
    "react-native": {
      Platform: { OS: "android" },
      Pressable: "Pressable",
      Text: "Text",
      View: "View",
      StyleSheet: { create: (s) => s },
    },
    "@/constants/theme": { LINK_COLORS: { light: "blue", dark: "cyan" } },
    "@/components/common/ActionMenuModal": { ActionMenuModal: "Modal" },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
  });
  const calls = [];
  const boardUrl = "https://example.test/news/";
  const menu = render(ThreadActionMenu, {
    visible: true,
    title: "表示中の題名",
    boardUrl,
    rating: 2,
    onClose: () => calls.push("close"),
    onRate: (n) => calls.push(n),
    onOpenNgSettings: (seed) => calls.push(seed),
    nextThreadDisabled: true,
  });
  const tree = nodes(menu.type(menu.props));
  const buttons = tree.filter((n) => n.type === "Pressable").map((n) => n.props);
  assert.deepEqual(
    buttons.map((b) => b.accessibilityLabel ?? nodes(b.children)[0].props.children),
    [
      "お気に入りを解除",
      ...Array.from({ length: 5 }, (_, i) => `星${i + 1}に設定`),
      "次スレを作成",
      "次スレを検索",
      "スレタイをNGに設定",
      "板内レス検索",
      "キャンセル",
    ],
  );
  assert.equal(buttons[2].accessibilityState.selected, true);
  assert.equal(buttons[6].disabled, true);
  buttons[4].onPress();
  buttons[0].onPress();
  buttons[8].onPress();
  const seed = calls.pop();
  assert.deepEqual(calls, ["close", 4, "close", 0, "close"]);
  assert.equal(seed.preferredField, "title");
  assert.equal(seed.preferredPattern, "表示中の題名");
  assert.equal(seed.boardUrl, boardUrl);
});
