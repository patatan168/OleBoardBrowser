/** 検索による静止位置の変更と、直後に届く新着の補間開始位置を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as motion from "./threadLinkMarkerMotion.ts";

function fixture() {
  const { react, jsx, render, nodes } = componentFixture();
  const scheduled = [];
  const { ThreadLinkMarkerPaths } = loadTypeScriptModule(new URL("./ThreadLinkMarkerPath.tsx", import.meta.url), {
    react: { ...react, memo: (component) => component, useLayoutEffect: react.useEffect },
    "react/jsx-runtime": jsx,
    "react-native": { StyleSheet: { create: (styles) => styles } },
    "react-native-svg": { default: "Svg", Path: "Path" },
    "react-native-reanimated": {
      createAnimatedComponent: () => "AnimatedPath",
      useSharedValue: (value) => react.useRef(value),
      useDerivedValue: () => ({}),
      useAnimatedProps: () => ({}),
      useAnimatedReaction: () => {},
      useReducedMotion: () => false,
    },
    "react-native-worklets": { scheduleOnUI: (...args) => scheduled.push(args) },
    "./responseLinkColors": { resolveResponseLinkColor: () => "red" },
    "./threadLinkMarkerMotion": motion,
  });
  const draw = (updateKey, y) =>
    render(ThreadLinkMarkerPaths, {
      updateKey,
      points: Array.isArray(y) ? y : [{ responseKey: "x:1", position: y / 100, y, kind: "x" }],
      width: 32,
      height: 100,
      x: 10,
    });
  return { draw, scheduled, nodes };
}

test("同じDATではUIスレッドに転送せず、新着は直前の検索結果の位置から移す", () => {
  const { draw, scheduled, nodes } = fixture();
  const dat = {};
  draw(dat, 20);
  const filtered = draw(dat, 60);
  assert.match(nodes(filtered).find((node) => node.type === "Path").props.d, / 60h/);
  assert.equal(scheduled.length, 0);
  const next = {};
  draw(next, 40);
  assert.equal(scheduled.length, 1);
  assert.equal(scheduled[0].at(-1).points[0].y, 60);
  draw(next, 45);
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[1].at(-1), null);
});

test("密集した静止点だけをまとめ、離れた点・別種の点・次回の移動元は残す", () => {
  const { draw, scheduled, nodes } = fixture();
  const points = [10, 10.5, 11, 14, 14.2, 14.4].map((y, i) => ({
    responseKey: String(i),
    position: y / 100,
    y,
    kind: i === 4 ? "media" : "x",
  }));
  const graph = draw({}, points);
  const paths = nodes(graph)
    .filter((node) => node.type === "Path")
    .map((node) => node.props.d);
  assert.deepEqual(paths, ["M10 10V11M9.995 14h0.01M9.995 14.4h0.01", "M9.995 14.2h0.01"]);
  draw({}, 80);
  assert.equal(scheduled[0].at(-1).points, points);
});
