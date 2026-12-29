/** 検索による静止位置の変更と、直後に届く新着の補間開始位置を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as motion from "./threadScrollbarMarkerMotion.ts";

const geometry = loadTypeScriptModule(new URL("./scrollbarMarkerGeometry.ts", import.meta.url), {
  "./threadScrollbarMarkerMotion": motion,
});

function fixture(shape = "round") {
  const frames = [];
  const { react, jsx, render, nodes } = componentFixture();
  const scheduled = [];
  const completions = [];
  let notify;
  const { ThreadScrollbarMarkerPaths } = loadTypeScriptModule(
    new URL("./ThreadScrollbarMarkerPath.tsx", import.meta.url),
    {
      react: { ...react, memo: (component) => component, useLayoutEffect: react.useEffect },
      "react/jsx-runtime": jsx,
      "react-native": { StyleSheet: { create: (styles) => styles } },
      "react-native-svg": { default: "Svg", Path: "Path" },
      "react-native-reanimated": {
        createAnimatedComponent: () => "AnimatedPath",
        useSharedValue(value) {
          return react.useRef({
            get: () => value,
            set: (next) => {
              value = typeof next === "function" ? next(value) : next;
            },
          }).current;
        },
        Easing: { bezier: () => ({ factory: () => (value) => value }) },
        useDerivedValue: (get) => ({ get }),
        useAnimatedProps: (read) => read,
        useAnimatedReaction: (read, react) => {
          notify = () => react(read(), 0);
        },
        useReducedMotion: () => false,
      },
      "react-native-worklets": {
        scheduleOnUI: (...args) => scheduled.push(args),
        scheduleOnRN: (callback, value) => completions.push(() => callback(value)),
      },
      "./responseLinkColors": { resolveResponseLinkColor: () => "red" },
      "./threadScrollbarMarkerMotion": motion,
      "./scrollbarMarkerGeometry": geometry,
    },
    { requestAnimationFrame: (draw) => frames.push(draw) },
  );
  const draw = (updateKey, y) =>
    render(ThreadScrollbarMarkerPaths, {
      shape,
      outlineColor: "#f8fafc",
      updateKey,
      points: Array.isArray(y) ? y : [{ responseKey: "x:1", position: y / 100, y, kind: "x" }],
      width: 32,
      height: 100,
      x: 10,
    });
  return { draw, scheduled, nodes, frames, completions, notify: () => notify() };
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
  assert.equal(scheduled[0][1].origins[0], 60);
  draw(next, 45);
  assert.equal(scheduled.length, 2);
  assert.equal(scheduled[1].at(-1).before[0].y, 40);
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
  draw(
    {},
    points.map((point) => ({ ...point, y: point.y + 10, position: point.position + 0.1 })),
  );
  assert.deepEqual(
    scheduled[0][1].origins,
    points.map((point) => point.y),
  );
});

test("三角は先端を固定して本文側に広げ、移動中も縁込みの幅と高さを保つ", () => {
  for (const shape of ["left", "right"]) {
    const { draw, scheduled, nodes, frames } = fixture(shape);
    const points = (offset) =>
      ["own", "reply"].map((kind, i) => {
        const y = 30 + i * 40 - offset;
        return { kind, responseKey: kind, y, position: y / 100 };
      });
    const initial = nodes(draw({}, points(0))).filter((node) => node.type === "Path");
    assert.deepEqual(
      initial.map((node) => node.props.fill),
      ["#dc2626", "#15803d"],
    );
    const updated = nodes(draw({}, points(15)));
    const layers = updated.filter((node) => typeof node.type === "function").map((node) => node.type(node.props).props);
    assert.equal(updated.filter((node) => node.type === "AnimatedPath").length, 0);
    for (const props of [...initial.map((node) => node.props), ...layers]) {
      assert.equal(props.stroke, "#f8fafc");
      assert.equal(props.strokeLinejoin, "miter");
      assert.equal(props.strokeWidth, 0.35);
      assert.equal(props.strokeOpacity, 0.85);
    }
    const paths = () =>
      initial.map(({ props }) =>
        layers
          .filter((layer) => layer.fill === props.fill)
          .map((layer) => layer.animatedProps().d)
          .join(""),
      );
    assert.deepEqual(
      paths(),
      initial.map((node) => node.props.d),
    );
    const [start, ...args] = scheduled[0];
    start(...args);
    for (let time = 0; time <= 160; time += 16) {
      frames.shift()?.(time);
      for (const path of paths()) {
        assert.equal(path.split("M").length, 2);
        const [, tip, dx, halfHeight, height] = /^M([\d.]+) [\d.]+l(-?[\d.]+) ([\d.]+)v-([\d.]+)Z$/
          .exec(path)
          .map(Number);
        const direction = shape === "right" ? 1 : -1;
        const base = tip + dx;
        assert.equal(Math.sign(dx), -direction);
        assert.ok(Math.abs(height - 2 * halfHeight) < 1e-6);
        const halfStroke = initial[0].props.strokeWidth / 2;
        const width = Math.abs(dx);
        const outerWidth = width + halfStroke * (1 + Math.hypot(width, halfHeight) / halfHeight);
        const outerHalfHeight = (halfHeight * outerWidth) / width;
        const outerBase = base - direction * halfStroke;
        const outerTip = outerBase + direction * outerWidth;
        assert.ok(Math.abs(outerWidth - 5.25) < 1e-6);
        assert.ok(Math.abs(2 * outerHalfHeight - 6.3) < 1e-6);
        assert.ok(Math.abs(outerTip - (10 + direction * 2.1)) < 1e-6);
      }
    }
    assert.match(paths()[0], / 15l/);
    assert.match(paths()[1], / 55l/);
  }
});

test("2400件の静止マーカーに1件追記しても補間距離未満なら転送せず、大きな更新は追記後の位置から始める", () => {
  for (const shape of ["round", "left", "right"]) {
    const { draw, scheduled, nodes } = fixture(shape);
    const items = (n) =>
      Array.from({ length: n }, (_, i) => ({
        responseKey: String(i),
        kind: shape === "round" ? "x" : "reply",
        y: 12 + (736 * i) / n,
        position: i / n,
      }));
    draw({}, items(2400));
    const appended = items(2401);
    const updated = nodes(draw({}, appended));
    assert.equal(scheduled.length, 0);
    assert.equal(updated.filter((node) => node.type === "Path").length, 1);
    draw({}, items(4000));
    assert.equal(scheduled.length, 1);
    assert.equal(scheduled[0].at(-1), null);
    assert.equal(scheduled[0][1].origins[2400], appended[2400].y);
  }
});

test("移動前後で密集した丸を両端だけで補間し、離れる丸・新着・異色を分ける", () => {
  const points = [10, 10.3, 10.6, 12, 12.1, 12.2].map((y, i) => ({
    responseKey: String(i),
    position: y / 100,
    y,
    kind: i === 5 ? "media" : "x",
  }));
  const target = geometry.prepareMarkerFrame(10, points, "round");
  const frame = geometry.prepareMovingFrame(target, points, [20, 20.5, 21, 21.2, 12.1, 21.3]);
  assert.equal("points" in frame, false);
  assert.equal(frame.groups.x.fullPath, target.groups.x.fullPath);
  assert.equal(frame.groups.x.stationaryPath, "M9.995 12.1h0.01");
  const mid = geometry.getMovingMarkerPaths(frame, 0.5);
  assert.equal(mid.byKind.x, "M10 15V15.8M9.995 16.6h0.01");
  assert.equal(mid.byKind.media, "M9.995 16.75h0.01");
  assert.equal(mid.outline, mid.byKind.x + mid.byKind.media);
  assert.equal(geometry.getMovingMarkerPaths(frame, 1).outline, "");
  assert.equal(geometry.getMovingMarkerPaths(null, 0).outline, "");
});

test("途中で順序が入れ替わる丸を一つの線にせず、同じ位置の印は移動対象から外す", () => {
  const points = [10, 10.5, 11].map((y, i) => ({ responseKey: String(i), position: y / 100, y, kind: "board" }));
  const target = geometry.prepareMarkerFrame(10, points, "round");
  const frame = geometry.prepareMovingFrame(target, points, [21, 20.5, 11]);
  assert.equal(geometry.getMovingMarkerPaths(frame, 0.5).byKind.board, "M9.995 15.5h0.01M9.995 15.5h0.01");
  assert.equal(frame.groups.board.stationaryPath, "M9.995 11h0.01");
});

test("旧更新の完了通知は新しい移動を終了させず、最新の完了時に静止パスへ戻る", () => {
  const { draw, scheduled, nodes, frames, completions, notify } = fixture();
  const move = () => {
    const [start, ...args] = scheduled.shift();
    start(...args);
    for (let time = 0; frames.length && time < 300; time += 16) frames.shift()(time);
    notify();
  };
  const point = (y) => [{ responseKey: "x:1", kind: "x", position: y / 100, y }];
  draw({}, point(10));
  draw({}, point(40));
  move();
  const key = {};
  const latest = point(80);
  draw(key, latest);
  completions.shift()();
  assert.ok(nodes(draw(key, latest)).some((node) => node.type === "AnimatedPath"));
  move();
  completions.shift()();
  const settled = nodes(draw(key, latest));
  assert.equal(
    settled.some((node) => node.type === "AnimatedPath"),
    false,
  );
  assert.equal(settled.find((node) => node.type === "Path").props.d, "M9.995 80h0.01");
  assert.equal(scheduled.length, 0);
});
