/** 横画面の操作列でも全ボタンをたどれ、既存の押下処理が維持されることを検証する。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as phraseLayout from "../../functions/common/phraseLayout.ts";

const theme = { isDark: false, palette: {} };
let footerWidth = 410;
let buttonHeight = 48;
const platform = { OS: "android" };
const jsx = (type, props) => ({ type, props });
const { FooterMenu } = loadTypeScriptModule(new URL("./FooterMenu.tsx", import.meta.url), {
  "react/jsx-runtime": { jsx, jsxs: jsx },
  react: { useState: () => [footerWidth, () => {}] },
  "react-native": {
    PixelRatio: { getFontScale: () => 1 },
    Platform: platform,
    View: "View",
    Pressable: "Pressable",
    ScrollView: "ScrollView",
    Text: "Text",
    ActivityIndicator: "ActivityIndicator",
    StyleSheet: { create: (styles) => styles, hairlineWidth: 0.5 },
  },
  "react-native-svg": {},
  "@/components/common/DecorativeSvg": { DecorativeSvg: "DecorativeSvg" },
  "@/components/theme/AppThemeProvider": {
    useAppTheme: () => theme,
    useAppThemeSettings: () => ({ settings: { landscapeFooterButtonHeight: buttonHeight } }),
  },
  "@/constants/contrastColors": { LIGHT_MODE_CONTRAST_COLORS: {} },
  "@/functions/settings/themeSettings": {},
  "@/functions/common/phraseLayout": phraseLayout,
});

test("左右の操作列はスクロールでき、5つの操作と無効状態を維持する", () => {
  let pressed = null;
  const actions = Array.from({ length: 5 }, (_, index) => ({
    key: `${index}`,
    label: `操作${index}`,
    disabled: index === 4,
    onPress: () => {
      pressed = index;
    },
  }));
  const tree = FooterMenu({ actions, vertical: true });
  const scroll = tree.props.children;
  assert.equal(scroll.type, "ScrollView");
  const buttons = scroll.props.children;
  assert.equal(buttons.length, 5);
  assert.equal(buttons[4].props.disabled, true);
  buttons[2].props.onPress();
  assert.equal(pressed, 2);
});

test("下部配置では従来どおり操作を直接並べ、空のメニューは表示しない", () => {
  const tree = FooterMenu({ actions: [{ key: "refresh", label: "更新", onPress() {} }] });
  assert.equal(tree.props.children[0].type, "Pressable");
  assert.equal(FooterMenu({ actions: [], vertical: true }), null);
});

function flatten(style) {
  return Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
}

test("横の操作列は5項目でも文字を縮めず、文字幅と48以上の押下高を確保する", () => {
  const actions = ["レス更新", "検索", "ツリー表示", "末尾へ", "書き込む"].map((label) => ({
    key: label,
    label,
    onPress() {},
  }));
  const tree = FooterMenu({ actions, vertical: true });
  const rail = flatten(tree.props.style);
  const buttons = tree.props.children.props.children;
  for (const button of buttons) {
    const box = flatten(button.props.style({ pressed: false }));
    const text = button.props.children;
    const typography = flatten(text.props.style);
    assert.ok(box.minHeight >= 48);
    assert.ok(typography.fontSize >= 16);
    assert.equal(text.props.adjustsFontSizeToFit, false);
    assert.ok(rail.width - rail.paddingHorizontal * 2 >= text.props.children.length * typography.fontSize * 1.2);
  }
});

test("左右フッターだけ設定したボタン高へ変え、下部配置には適用しない", () => {
  try {
    for (const height of [36, 64, 96]) {
      buttonHeight = height;
      const actions = [{ key: "latest", label: "末尾へ", onPress() {} }];
      const vertical = FooterMenu({ actions, vertical: true });
      const bottom = FooterMenu({ actions });
      const verticalBox = flatten(vertical.props.children.props.children[0].props.style({ pressed: false }));
      const bottomBox = flatten(bottom.props.children[0].props.style({ pressed: false }));
      assert.equal(verticalBox.minHeight, height);
      assert.equal(bottomBox.minHeight, 46);
      assert.equal(vertical.props.children.type, "ScrollView");
    }
  } finally {
    buttonHeight = 48;
  }
});

test("AndroidとWebで自動スクロールは語の境界で折り返し、末尾へは分割しない", () => {
  const actions = ["レス更新", "ツリー表示", "末尾へ", "自動スクロール", "書き込む"].map((label) => ({
    key: label,
    label,
    onPress() {},
  }));
  const label = () => FooterMenu({ actions }).props.children[3].props.children.props;
  assert.equal(label().numberOfLines, 2);
  assert.equal(label().children, "自動\nスクロール");
  assert.equal(FooterMenu({ actions }).props.children[2].props.children.props.children, "末尾へ");
  try {
    footerWidth = 520;
    assert.equal(label().numberOfLines, 1);
    footerWidth = 320;
    platform.OS = "web";
    assert.equal(label().numberOfLines, 2);
    assert.equal(flatten(label().style).textAlign, "center");
  } finally {
    footerWidth = 410;
    platform.OS = "android";
  }
});

test("長押しできるボタンだけ文字・アイコンの両方で長押しを案内する", () => {
  for (const displayMode of ["text", "icon"]) {
    const actions = [
      { key: "tree", label: "ツリー表示", icon: "tree", onPress() {}, onLongPress() {} },
      { key: "simple", label: "シンプル表示", icon: "simple", onPress() {} },
    ];
    const [tree, simple] = FooterMenu({ actions, displayMode }).props.children;
    const hint = tree.props.children.props.children[1].props;
    assert.equal(hint.children, "長押");
    const style = flatten(hint.style);
    assert.equal(style.position, "absolute");
    assert.ok(style.left <= 4 && style.top <= 4 && style.fontSize < 10);
    assert.equal(tree.props.onLongPress, actions[0].onLongPress);
    assert.equal(simple.props.children.props.children, displayMode === "text" ? "シンプル表示" : undefined);
  }
});

test("長押の地色と文字色は明暗・選択状態・用途ごとにボタンに合わせる", () => {
  try {
    for (const isDark of [false, true]) {
      theme.isDark = isDark;
      for (const variant of [{}, { primary: true }, { active: true }, { tone: "video" }, { tone: "image" }]) {
        const actions = [{ key: "test", label: "操作", onPress() {}, onLongPress() {}, ...variant }];
        const [button] = FooterMenu({ actions }).props.children;
        const [label, hint] = button.props.children.props.children;
        const style = flatten(hint.props.style);
        assert.equal(style.backgroundColor, flatten(button.props.style({ pressed: false })).backgroundColor);
        assert.equal(style.color, flatten(label.props.style).color);
      }
    }
  } finally {
    theme.isDark = false;
  }
});
