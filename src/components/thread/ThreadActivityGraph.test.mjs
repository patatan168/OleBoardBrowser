/** 少数レスでも勢いの横位置とレス順の縦軸が入れ替わらないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as paths from "../../functions/thread/activityGraphPaths.ts";
import { createThreadActivityBins } from "../../functions/thread/threadActivity.ts";

function fixture() {
  const { react, jsx, render, nodes } = componentFixture();
  const { ThreadActivityGraph } = loadTypeScriptModule(new URL("./ThreadActivityGraph.tsx", import.meta.url), {
    react: { ...react, memo: (component) => component },
    "react/jsx-runtime": jsx,
    "react-native": { StyleSheet: { create: (styles) => styles } },
    "react-native-svg": { default: "Svg", Path: "Path" },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: true }) },
    "@/constants/contrastColors": {},
    "@/functions/settings/interactionSettings": { getResponseHighlightPalette: () => ({ accentColor: "red" }) },
    "@/functions/thread/activityGraphPaths": paths,
    "./ThreadLinkMarkerPath": {},
  });
  return (count, side, referenceMarkers = []) => {
    const items = Array.from({ length: count }, (_, index) => ({
      index: index + 1,
      date: `2026/12/24(木) 10:00:0${index}`,
    }));
    const graph = render(ThreadActivityGraph, {
      activityBins: createThreadActivityBins(items),
      referenceMarkers,
      side,
      width: 32,
      height: 200,
      thumbHeight: 100,
    });
    return nodes(graph)
      .filter((node) => node.type === "Path")
      .map((node) => node.props.d);
  };
}

test("1〜8レスは左右とも同じ強度のまま上端から下端まで描く", () => {
  const renderLines = fixture();
  for (let count = 1; count <= 8; count++) {
    for (const side of ["left", "right"]) {
      const x = (count === 1) === (side === "left") ? 4 : 28;
      assert.deepEqual(renderLines(count, side), [`M ${x} 4 L ${x} 196`]);
    }
  }
});

test("空の一覧には線を描かず、9レスからは集計区間を結ぶ", () => {
  const renderLines = fixture();
  assert.deepEqual(renderLines(0, "right"), []);
  assert.deepEqual(renderLines(9, "right"), ["M 24.64 4 L 24.64 196"]);
});

test("勢いの区間がなくても安価のマーカーは残す", () => {
  const lines = fixture()(0, "right", [{ position: 0.5, referenceCount: 2, responseNumber: 1, color: "red" }]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^M28 100H/);
});
