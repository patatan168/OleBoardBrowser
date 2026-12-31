/** 表示用の補正と回転が原本の寸法やズームの座標系を変えないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function fixture(os) {
  const f = componentFixture();
  const { getImageAdjustmentStyle, ImageAdjustmentControls, ImagePresentation, DEFAULT_ADJUSTMENTS } =
    loadTypeScriptModule(new URL("./ImageAdjustments.tsx", import.meta.url), {
      "react/jsx-runtime": f.jsx,
      "react-native": {
        Platform: { OS: os },
        StyleSheet: { create: (s) => s },
        View: "View",
        Text: "Text",
        Pressable: "Pressable",
      },
    });
  let value = DEFAULT_ADJUSTMENTS;
  return {
    tap(label) {
      const controls = ImageAdjustmentControls({
        value,
        onChange: (next) => {
          value = next;
        },
      });
      const button = f.nodes(controls).find((n) => n.props.accessibilityLabel === label);
      if (!button.props.disabled) button.props.onPress();
    },
    imageStyle: () => getImageAdjustmentStyle(value),
    style: () => ImagePresentation({ width: 300, height: 500, adjustments: value }).props.style,
    get current() {
      return value;
    },
  };
}

test("左右の90度回転は中央を維持し、縦横を交互に交換する", () => {
  const v = fixture("android");
  for (const angle of [90, 180, 270, 0]) {
    v.tap("右に90度回転");
    const s = v.style();
    assert.equal(v.current.rotation, angle);
    assert.equal(s.width, angle % 180 ? 500 : 300);
    assert.equal(s.left + s.width / 2, 150);
    assert.equal(s.top + s.height / 2, 250);
  }
  v.tap("左に90度回転");
  assert.equal(v.current.rotation, 270);
  v.tap("画像調整をリセット");
  assert.equal(v.style().transform, undefined);
});

for (const os of ["android", "web"])
  test(`${os}で明るさとコントラストを独立に調整し、初期値ではフィルターを外す`, () => {
    const v = fixture(os);
    for (let i = 0; i < 25; i++) {
      v.tap("明るさを下げる");
      v.tap("コントラストを上げる");
    }
    assert.equal(v.current.brightness, 10);
    assert.equal(v.current.contrast, 200);
    assert.equal(v.style().filter, undefined);
    assert.equal(
      JSON.stringify(v.imageStyle().filter),
      JSON.stringify(os === "web" ? "brightness(10%) contrast(200%)" : [{ brightness: 0.1 }, { contrast: 2 }]),
    );
    v.tap("画像調整をリセット");
    assert.equal(v.imageStyle(), undefined);
    assert.equal(v.style().filter, undefined);
  });
