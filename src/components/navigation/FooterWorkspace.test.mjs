/** 共通フッターが画面回転・位置変更に追従し、本文の全幅と操作を維持する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

let width = 900;
let height = 412;
let position = "right";
const jsx = (type, props) => ({ type, props });
const { FooterWorkspace } = loadTypeScriptModule(new URL("./FooterWorkspace.tsx", import.meta.url), {
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "@/components/common/useWindowDimensions": { useWindowDimensions: () => ({ width, height }) },
  "react-native": {
    View: "View",
    StyleSheet: { create: (styles) => styles },
  },
  "@/components/theme/AppThemeProvider": {
    useAppThemeSettings: () => ({ settings: { landscapeFooterPosition: position } }),
  },
  "./FooterMenu": { FooterMenu: "FooterMenu" },
});

const flatten = (style) => Object.assign({}, ...style.flat(Infinity).filter(Boolean));

test("全画面で共通の左右・下配置を使い、回転後は下へ戻す", () => {
  const content = { type: "ListOrResponses" };
  let pressed = 0;
  const actions = [{ key: "refresh", label: "更新", onPress: () => pressed++ }];
  for (position of ["left", "right", "bottom"]) {
    for ([width, height] of [
      [900, 412],
      [1600, 900],
      [412, 900],
    ]) {
      for (const displayMode of ["text", "icon"]) {
        const tree = FooterWorkspace({ children: content, actions, displayMode });
        const [body, footer] = tree.props.children;
        const style = flatten(tree.props.style);
        assert.equal(body, content);
        assert.equal(style.flex, 1);
        assert.equal(style.maxWidth, undefined);
        assert.equal(style.justifyContent, undefined);
        const vertical = width > height && position !== "bottom";
        assert.equal(footer.props.vertical, vertical);
        assert.equal(
          style.flexDirection ?? "column",
          vertical ? (position === "left" ? "row-reverse" : "row") : "column",
        );
        assert.equal(footer.props.actions, actions);
        assert.equal(footer.props.displayMode, vertical ? "icon" : displayMode);
        footer.props.actions[0].onPress();
      }
    }
  }
  assert.equal(pressed, 18);
});

test("操作がない画面でも本文をそのまま渡す", () => {
  const tree = FooterWorkspace({ children: "本文", actions: [], displayMode: "text" });
  assert.equal(tree.props.children[0], "本文");
  assert.equal(tree.props.children[1].props.actions.length, 0);
});
