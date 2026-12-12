/** native仮表示の可否と、対象ScrollViewの関連付けを検証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(
  new URL("../src/components/thread/NativeThreadScrollPlaceholder.tsx", import.meta.url),
  "utf8",
);
const output = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

/** 実装を評価し、native moduleがない旧APKでも安全にフォールバックすることを確認する。 */
function load(
  available,
  platform = "android",
  supportsTextPreview = false,
  supportsPreviewAnchors = false,
  supportsScrollCorrection = false,
  supportsCoverageDiagnostics = false,
  supportsMomentumScrollCorrection = false,
  supportsMomentumStop = false,
  supportsMountedCellCoverage = false,
  supportsResponseMountedCellCoverage = false,
  responseSurfaceOptions = { supported: false, isDark: false },
) {
  const layouts = [];
  const states = [];
  let stateCursor = 0;
  let moduleReads = 0;
  const context = {
    exports: {},
    require(name) {
      if (name === "expo")
        return {
          requireOptionalNativeModule: () => {
            moduleReads++;
            return available
              ? {
                  supportsTextPreview,
                  supportsPreviewAnchors,
                  supportsScrollCorrection,
                  supportsCoverageDiagnostics,
                  supportsMomentumScrollCorrection,
                  supportsMomentumStop,
                  supportsMountedCellCoverage,
                  supportsResponseMountedCellCoverage,
                  supportsResponseSurfaceOcclusion: responseSurfaceOptions.supported,
                }
              : null;
          },
          requireNativeView: () => {
            assert.ok(available);
            return "native";
          },
        };
      if (name === "react")
        return {
          memo: (fn) => fn,
          useMemo: (fn) => fn(),
          useEffect: (fn) => layouts.push(fn),
          useState: (initial) => {
            const index = stateCursor++;
            if (!(index in states)) states[index] = initial;
            return [states[index], (value) => (states[index] = value)];
          },
        };
      if (name === "react/jsx-runtime")
        return {
          jsx: (type, props) => ({
            type:
              typeof type === "function"
                ? (value) => {
                    stateCursor = 0;
                    return type(value);
                  }
                : type,
            props,
          }),
        };
      if (name === "react-native")
        return {
          Platform: { OS: platform },
          processColor: () => 123,
          findNodeHandle: (view) => view?.tag ?? null,
          StyleSheet: { absoluteFill: "fill" },
        };
      if (name.includes("AppThemeProvider"))
        return {
          useAppTheme: () => ({
            backgroundImageVisible: false,
            isDark: responseSurfaceOptions.isDark,
            palette: { surface: "black", secondaryText: "gray" },
          }),
          useAppThemeSurfaceSettings: () => ({ responseSurfaceOpacity: 1 }),
        };
      if (name.includes("constants/theme")) return { LINK_COLORS: { dark: "#60a5fa", light: "#2563eb" } };
      if (name.includes("themeSettings")) return { withColorOpacity: (color) => color };
      return { ThreadScrollPlaceholder: "fallback" };
    },
  };
  vm.runInNewContext(output, context);
  return {
    anchors: context.exports.supportsNativePreviewAnchors,
    momentum: context.exports.supportsNativeMomentumScrollCorrection,
    needsAnimatedOffset: context.exports.requiresAnimatedScrollPlaceholderOffset,
    responseMountedCoverage: context.exports.supportsNativeResponseMountedCellCoverage,
    render: context.exports.NativeThreadScrollPlaceholder,
    moduleReads: () => moduleReads,
    layouts,
  };
}

test("旧APKとAndroid以外は既存の描画へ戻り、存在しないnative Viewを要求しない", () => {
  for (const [available, platform] of [
    [false, "android"],
    [true, "ios"],
    [true, "web"],
  ]) {
    const runtime = load(available, platform);
    const props = { coverage: { contentEnd: 100, ranges: [] }, nativeOffset: { value: 0 }, viewportHeight: 100 };
    const tree = runtime.render(props);
    assert.equal(tree.type, "fallback");
    assert.equal(tree.props.coverage, props.coverage);
    assert.equal(tree.props.nativeOffset, props.nativeOffset);
    assert.equal(tree.props.viewportHeight, props.viewportHeight);
    assert.equal(runtime.moduleReads(), platform === "android" ? 1 : 0);
    assert.equal(runtime.needsAnimatedOffset, platform === "android");
  }
});

test("実行View範囲に対応するAPKだけ、ScrollViewと別の行コンテナを関連付ける", () => {
  for (const supported of [false, true]) {
    const runtime = load(true, "android", false, false, true, false, false, false, supported);
    const outer = runtime.render({
      coverage: { contentEnd: 1000, ranges: [] },
      scrollViewRef: { current: { tag: 73 } },
      mountedCellContainerRef: { current: { tag: 81 } },
    });
    outer.type(outer.props);
    for (const commit of runtime.layouts) commit();
    const tree = outer.type(outer.props);
    assert.equal(tree.props.scrollViewTag, 73);
    assert.equal(tree.props.mountedCellContainerTag, supported ? 81 : undefined);
    const normalScroll = outer.type({ ...outer.props, useMountedCellCoverage: false });
    assert.equal(normalScroll.props.mountedCellContainerTag, supported ? null : undefined);
  }
});

test("ホーム行だけを確認できる旧APKでは、移動先のレス配置をnativeで待たない", () => {
  assert.equal(load(true, "android", false, false, true, false, false, true, true).responseMountedCoverage, false);
  assert.equal(load(true, "android", false, false, true, false, false, true, true, true).responseMountedCoverage, true);
  assert.equal(load(true, "ios", false, false, true, false, false, true, true, true).responseMountedCoverage, false);
});

test("白いレス背景を共有する場合だけ、通常スクロール中も仮表示の除外範囲を読む", () => {
  for (const [supported, isDark, responseSkeletonBorder, clips] of [
    [true, false, true, true],
    [true, true, true, false],
    [true, false, false, false],
    [false, false, true, undefined],
  ]) {
    const runtime = load(true, "android", false, false, true, false, false, false, true, true, { supported, isDark });
    const outer = runtime.render({
      coverage: { contentEnd: 1000, ranges: [] },
      scrollViewRef: { current: { tag: 73 } },
      mountedCellContainerRef: { current: { tag: 81 } },
      responseSkeletonBorder,
      useMountedCellCoverage: false,
    });
    outer.type(outer.props);
    for (const commit of runtime.layouts) commit();
    const tree = outer.type(outer.props);
    assert.equal(tree.props.mountedCellContainerTag, clips ? 81 : null);
    assert.equal(tree.props.clipResponseSurfaces, clips);
    assert.equal(tree.props.verifyMountedCellCoverage, supported ? false : undefined);
    const drag = outer.type({ ...outer.props, useMountedCellCoverage: true });
    assert.equal(drag.props.mountedCellContainerTag, 81);
    assert.equal(drag.props.verifyMountedCellCoverage, supported ? true : undefined);
  }
});

test("1枚のnative Viewを対象ScrollViewのタグに結び付け、移動座標を転送しない", () => {
  const runtime = load(true);
  assert.equal(runtime.needsAnimatedOffset, false);
  const scrollViewRef = { current: null };
  const outer = runtime.render({
    coverage: { contentEnd: 1000, ranges: [{ start: 0, end: 100 }] },
    nativeOffset: { value: 0 },
    viewportHeight: 100,
    scrollViewRef,
  });
  assert.equal(outer.type(outer.props).props.scrollViewTag, null);
  scrollViewRef.current = { tag: 73 };
  for (const commit of runtime.layouts) commit();
  const tree = outer.type(outer.props);
  assert.equal(tree.type, "native");
  assert.deepEqual(Array.from(tree.props.coverage), [1000, 0, 100]);
  assert.equal(tree.props.pointerEvents, "none");
  assert.equal(tree.props.scrollViewTag, 73);
  assert.equal(tree.props.animatedProps, undefined);
  assert.equal(tree.props.scrollFrame, undefined);
  assert.equal(tree.props.previewData, undefined);
  assert.equal(tree.props.previewGeometry, undefined);
});

test("本文Canvas対応APKにだけ本文と同じ世代の高さを渡す", () => {
  const runtime = load(true, "android", true);
  const textPreview = { rows: [[3, "本文", "", false, "日付", "", false]] };
  const outer = runtime.render({
    coverage: { contentEnd: 1000, ranges: [] },
    scrollViewRef: { current: null },
    textPreview,
    previewModelKey: 7,
    previewGeometry: "geometry",
  });
  const tree = outer.type(outer.props);
  assert.deepEqual(JSON.parse(tree.props.previewData).rows, textPreview.rows);
  assert.equal(JSON.parse(tree.props.previewData).key, 7);
  assert.equal(tree.props.previewGeometry, "geometry");
});

test("アンカー対応は本文Canvasとは別に判定する", () => {
  assert.equal(load(true, "android", true).anchors, false);
  assert.equal(load(true, "android", true, true).anchors, true);
  assert.equal(load(false, "android", true, true).anchors, false);
});

test("原点補正は対応APKにだけセル配置と同じcommitで渡す", () => {
  for (const supported of [false, true]) {
    const runtime = load(true, "android", false, false, supported);
    const wrapper = runtime.render({
      coverage: { contentEnd: 100, ranges: [] },
      scrollViewRef: { current: null },
      correctionSequence: 3,
      rebaseCorrection: true,
    });
    const props = wrapper.type(wrapper.props).props;
    assert.equal(JSON.stringify(props.scrollCorrection), supported ? "[3,1,0]" : undefined);
  }
});

test("native配置の計測は対応APKへだけ渡し、通常表示では無効にする", () => {
  for (const supported of [false, true]) {
    for (const enabled of [undefined, false, true]) {
      const runtime = load(true, "android", false, false, false, supported);
      const wrapper = runtime.render({
        coverage: { contentEnd: 100, ranges: [] },
        scrollViewRef: { current: null },
        diagnosticsEnabled: enabled,
      });
      assert.equal(wrapper.type(wrapper.props).props.diagnosticsEnabled, supported ? (enabled ?? false) : undefined);
    }
  }
});

test("慣性を保つ差分補正は新APKの能力を判定し、符号付き差分をmode2で渡す", () => {
  assert.equal(load(true, "android", false, false, true).momentum, false);
  const runtime = load(true, "android", false, false, true, false, true);
  assert.equal(runtime.momentum, true);
  const wrapper = runtime.render({
    coverage: { contentEnd: 10000, ranges: [] },
    scrollViewRef: { current: null },
    correctionSequence: 9,
    rebaseCorrection: true,
    correctionRelative: true,
    correctionOffset: -20,
  });
  assert.equal(JSON.stringify(wrapper.type(wrapper.props).props.scrollCorrection), "[9,2,-20]");
});

test("バーの慣性停止は対応APKへだけ送り、本文の差分補正と従来の絶対補正を区別する", () => {
  for (const supported of [false, true]) {
    const runtime = load(true, "android", false, false, true, false, true, supported);
    const wrapper = runtime.render({
      coverage: { contentEnd: 10000, ranges: [] },
      scrollViewRef: { current: null },
      correctionSequence: 5,
      rebaseCorrection: true,
      correctionOffset: 1000,
      correctionStopsMomentum: true,
      stopMomentumSequence: 2,
    });
    const props = wrapper.type(wrapper.props).props;
    assert.equal(JSON.stringify(props.scrollCorrection), supported ? "[5,4,1000]" : "[5,1,1000]");
    assert.equal(props.stopMomentumSequence, supported ? 2 : undefined);
    wrapper.props.correctionRelative = true;
    assert.equal(JSON.stringify(wrapper.type(wrapper.props).props.scrollCorrection), "[5,2,1000]");
  }
});
