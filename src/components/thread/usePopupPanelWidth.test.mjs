/** 本文の折り返しに使う幅がパネル実測と画面サイズ変更に追従することを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function renderer(platform) {
  const fixture = componentFixture();
  const { usePopupPanelWidth } = loadTypeScriptModule(new URL("./usePopupPanelWidth.ts", import.meta.url), {
    react: fixture.react,
    "react-native": {
      Platform: { OS: platform },
      PixelRatio: { get: () => 2.625 },
    },
  });
  return (width) => fixture.render(usePopupPanelWidth, width);
}

test("Androidは初期幅と実測幅の差を反映し、回転時は古い実測幅を使わない", () => {
  const render = renderer("android");
  const initial = render(400);
  assert.equal(initial.panelWidth, 400);
  assert.equal(initial.density, 2.625);
  const notify = (width) => initial.onPanelLayout({ nativeEvent: { layout: { width } } });
  notify(395.25);
  for (const width of [395.25, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    notify(width);
    assert.equal(render(400).panelWidth, Math.round(395.25 * 2.625) / 2.625);
  }
  assert.equal(render(800).panelWidth, 800);
  notify(400);
  assert.equal(render(400).panelWidth, 400);
});

for (const platform of ["web", "ios"]) {
  test(`${platform}では本文幅を固定せず、計測も追加しない`, () => {
    const result = renderer(platform)(400);
    assert.equal(result.onPanelLayout, undefined);
    assert.equal(result.density, 0);
  });
}

test("同じ1080pxの単精度の再計測では準備済みキーを維持し、1pxの変化は反映する", () => {
  const render = renderer("android");
  const width = 1080 / 2.625;
  const first = render(width);
  const notify = (px) => first.onPanelLayout({ nativeEvent: { layout: { width: Math.fround(px / 2.625) } } });
  notify(1080);
  assert.equal(render(width).panelWidth, width);
  assert.equal(render(Math.fround(width)).panelWidth, width);
  notify(1079);
  assert.equal(render(width).panelWidth, 1079 / 2.625);
  notify(1080);
  assert.equal(render(width).panelWidth, width);
});
