/** 装飾SVGに渡すアクセシビリティ属性が、各プラットフォームで有効か検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

test("装飾SVGはWebにaria-hiddenを、ネイティブに従来の非表示属性を渡す", () => {
  for (const platform of ["web", "android", "ios"]) {
    const { DecorativeSvg } = loadTypeScriptModule(new URL("./DecorativeSvg.tsx", import.meta.url), {
      "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
      "react-native": { Platform: { OS: platform } },
      "react-native-svg": { __esModule: true, default: "Svg" },
    });
    const svg = DecorativeSvg({ width: 24 });
    assert.equal(svg.type, "Svg");
    assert.equal(svg.props.width, 24);
    if (platform === "web") {
      assert.equal(svg.props["aria-hidden"], true);
      assert.equal(Object.hasOwn(svg.props, "accessibilityElementsHidden"), false);
    } else {
      assert.equal(svg.props.accessibilityElementsHidden, true);
      assert.equal(Object.hasOwn(svg.props, "aria-hidden"), false);
    }
  }
});
