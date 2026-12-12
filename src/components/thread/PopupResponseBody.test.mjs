/** 末尾絵文字の余分な行高を防ぐ実測幅の受け渡しと、操作・文字設定の維持を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function renderer(platform, density = 2.625) {
  const fixture = componentFixture();
  const { PopupResponseBody } = loadTypeScriptModule(new URL("./PopupResponseBody.tsx", import.meta.url), {
    react: fixture.react,
    "react/jsx-runtime": fixture.jsx,
    "react-native": {
      Platform: { OS: platform },
      PixelRatio: { get: () => density, roundToNearestPixel: (width) => Math.round(width * density) / density },
      StyleSheet: { create: (styles) => styles },
      View: "View",
    },
    "./AsciiArtText": { AsciiArtText: "AsciiArtText" },
  });
  return { fixture, render: (props) => fixture.render(PopupResponseBody, props) };
}

test("Androidの本文は親の実測pixel幅を使い、絵文字・リンク・設定文字サイズをそのまま渡す", () => {
  const { render } = renderer("android");
  const children = { type: "url", props: { text: "https://example.com/😀" } };
  const style = { fontSize: 21, lineHeight: 32, marginTop: 9, color: "#123456" };
  const onLongPress = () => {};
  const props = { body: "本文😀", children, style, onLongPress, preferredFontSize: 21, enabled: false };
  let tree = render(props);
  assert.equal(tree.type, "View");
  assert.equal(tree.props.children.props.contentWidth, undefined);
  tree.props.onLayout({ nativeEvent: { layout: { width: 300.125 } } });
  tree = render(props);
  const body = tree.props.children;
  assert.equal(body.props.contentWidth, 788 / 2.625);
  assert.equal(body.props.style, style, "幅補正は通常レスと共通の本文部品へ任せる");
  assert.equal(body.props.body, props.body);
  assert.equal(body.props.children, children);
  assert.equal(body.props.preferredFontSize, 21);
  assert.equal(body.props.onLongPress, onLongPress);
  assert.equal(body.props.enabled, false);
});

test("画面幅の変更を再計測し、同じpixel幅や不正値では幅を変更しない", () => {
  const { render } = renderer("android", 1);
  const props = { body: "テスト😀", enabled: false };
  let tree = render(props);
  const notify = (width) => tree.props.onLayout({ nativeEvent: { layout: { width } } });
  notify(63.75);
  assert.equal(render(props).props.children.props.contentWidth, 64);
  for (const width of [63.51, 63.99, 64, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    notify(width);
    assert.equal(render(props).props.children.props.contentWidth, 64);
  }
  notify(100.2);
  tree = render(props);
  assert.equal(tree.props.children.props.contentWidth, 100);
});

for (const platform of ["web", "ios"]) {
  test(`${platform}は既存の本文表示とスタイル参照を保つ`, () => {
    const { render } = renderer(platform);
    const style = { fontSize: 15 };
    const tree = render({ body: "本文😀", style });
    assert.equal(tree.type, "AsciiArtText");
    assert.equal(tree.props.style, style);
    assert.equal(tree.props.contentWidth, undefined);
  });
}
