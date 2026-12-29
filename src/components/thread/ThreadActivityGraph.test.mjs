/** 少数レスでも勢いの横位置とレス順の縦軸が入れ替わらないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as contrastColors from "../../constants/contrastColors.ts";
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
    "@/constants/contrastColors": contrastColors,
    "@/functions/settings/interactionSettings": { getResponseHighlightPalette: () => ({ accentColor: "red" }) },
    "@/functions/thread/activityGraphPaths": paths,
    "./ThreadScrollbarMarkerPath": { ThreadScrollbarMarkerPaths: "Markers" },
  });
  return (count, side, referenceMarkers = [], extra) => {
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
      ...extra,
    });
    if (extra) return nodes(graph);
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
      assert.deepEqual(renderLines(count, side), [`M${x} 4V196`]);
    }
  }
});

test("空の一覧には線を描かず、9レスからは集計区間を結ぶ", () => {
  const renderLines = fixture();
  assert.deepEqual(renderLines(0, "right"), []);
  assert.deepEqual(renderLines(9, "right"), ["M24.64 4V196"]);
});

test("勢いの区間がなくても安価のマーカーは残す", () => {
  const lines = fixture()(0, "right", [{ position: 0.5, referenceCount: 2, responseNumber: 1, color: "red" }]);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /^M28 100H/);
});

test("丸と三角は勢いグラフの手前で同じ高さに並び、左右切替でも重ならない", () => {
  const render = fixture();
  const markerUpdateKey = {};
  const marker = { position: 0.25, responseKey: "1:a" };
  for (const side of ["right", "left"]) {
    const nodes = render(4, side, [], {
      width: 20,
      markerUpdateKey,
      linkMarkers: [{ ...marker, kind: "board" }],
      postMarkers: [{ ...marker, kind: "own" }],
    });
    const [round, triangle] = nodes.filter((node) => node.type === "Markers");
    assert.ok(nodes.indexOf(round) > nodes.findIndex((node) => node.type === "Path"));
    assert.ok(nodes.indexOf(triangle) > nodes.indexOf(round));
    assert.equal(triangle.props.shape, side);
    assert.equal(triangle.props.x, side === "right" ? 6 : 14);
    assert.equal(round.props.x, 20 - triangle.props.x);
    for (const { props } of [round, triangle]) {
      assert.equal(props.points[0].y, 75);
      assert.equal(props.updateKey, markerUpdateKey);
    }
  }
});

test("人気安価は元の長さと太さを保ち、密集しても勢いグラフと全横線の間に縁を一度だけ描く", () => {
  const render = fixture();
  const markers = [0.5, 0.53].map((position, index) => ({
    position,
    responseNumber: index + 1,
    referenceCount: 7,
    color: "red",
  }));
  for (const side of ["left", "right"]) {
    for (const width of [20, 24, 40]) {
      const [graph, outline, ...lines] = render(4, side, markers, { width, trackBackgroundColor: "#11161f" })
        .filter((node) => node.type === "Path")
        .map((node) => node.props);
      assert.equal(graph.fill, "none");
      assert.equal(outline.fill, "#11161f");
      assert.equal(outline.opacity, 0.85);
      const rectangles = outline.d.split("Z").filter(Boolean);
      assert.equal(rectangles.length, 1);
      assert.equal(lines.length, 2);
      for (const [index, line] of lines.entries()) {
        const [x1, y, x2] = line.d.slice(1).split(/[ H]/).map(Number);
        assert.ok(Math.abs(Math.abs(x2 - x1) - (width - 8) * 0.77) < 1e-6);
        assert.ok(Math.abs(line.strokeWidth - 2.6) < 1e-6);
        const [left, top, right, bottom] = rectangles[0].slice(1).split(/[ HV]/).map(Number);
        for (const gap of [
          Math.min(x1, x2) - left,
          right - Math.max(x1, x2),
          index === 0 ? y - 1.3 - top : bottom - y - 1.3,
        ])
          assert.ok(Math.abs(gap - 0.35) < 1e-6);
      }
    }
  }
});

test("急な山と谷は一本の折れ線で描き、色の境目でも線端を丸める", () => {
  const renderLines = fixture();
  for (const width of [20, 24, 32]) {
    for (const side of ["left", "right"]) {
      const lines = renderLines(0, side, [], {
        width,
        height: 32,
        activityBins: [0, 1, 0, 1, 0, 0.25, 1].map((intensity) => ({ intensity })),
      }).filter((node) => node.type === "Path");
      const low = side === "left" ? 4 : width - 4;
      const high = width - low;
      const middle = low + (high - low) / 4;
      assert.equal(lines.length, 2);
      assert.equal(lines[0].props.d, `M${low} 4L${high} 8L${low} 12L${high} 16L${low} 20M${middle} 24L${high} 28`);
      assert.equal(lines[1].props.d, `M${low} 20L${middle} 24`);
      for (const { props } of lines) {
        assert.equal(props.strokeLinejoin, "round");
        assert.equal(props.strokeLinecap, "round");
      }
    }
  }
});
