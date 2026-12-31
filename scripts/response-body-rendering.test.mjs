/** 本文コンポーネントを実行し、段階描画・メディア待機・操作先の更新を検証する。 */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import {
  createResponseBodyStyle,
  getAsciiArtMeasurementText,
  getThreadBodyTopMargin,
} from "../src/components/thread/responseBodyStyle.ts";
import { createResponseBodyFrameScheduler } from "../src/functions/thread/responseBodyFrameScheduler.ts";
import { getResponseBodyLayoutWidth } from "../src/functions/thread/responseBodyLayoutWidth.ts";
import { getPlainResponseBodyText } from "../src/functions/thread/responseBodyPlainText.ts";
import {
  advanceResponseBodyRenderCount,
  getDeferredMediaMountHeight,
} from "../src/functions/thread/responseBodyRenderProgress.ts";
import { loadProjectModule } from "./helpers/loadProjectModule.mjs";

const settings = loadProjectModule(new URL("../src/functions/settings/interactionSettings.ts", import.meta.url), {
  "@react-native-async-storage/async-storage": {},
});
const source = await readFile(new URL("../src/components/thread/ResponseBodyContent.tsx", import.meta.url), "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

/** Reactのフック契約とフレームキューを再現する。Native描画速度はこのテストでは評価しない。 */
function createRenderer(platform = "android", scheduler = null) {
  const slots = [];
  const frames = new Map();
  const effects = [];
  let cursor = 0;
  let frameId = 0;
  let progressUpdates = 0;
  let bodyElementsCreated = 0;
  let asciiArtLayoutsCalculated = 0;
  const same = (a, b) => a?.length === b.length && b.every((value, i) => Object.is(value, a[i]));
  const react = {
    use: () => null,
    memo: (component) => component,
    useContext: () => scheduler,
    startTransition: (callback) => callback(),
    useState: (initial) => {
      const index = cursor++;
      slots[index] ??= { value: typeof initial === "function" ? initial() : initial };
      return [
        slots[index].value,
        (next) => {
          progressUpdates++;
          slots[index].value = typeof next === "function" ? next(slots[index].value) : next;
        },
      ];
    },
    useMemo: (calculate, deps) => {
      const index = cursor++;
      if (!same(slots[index]?.deps, deps)) slots[index] = { deps, value: calculate() };
      return slots[index].value;
    },
    useRef: (initial) => {
      const index = cursor++;
      slots[index] ??= { value: { current: initial } };
      return slots[index].value;
    },
    useEffect: (effect, deps) => {
      const index = cursor++;
      if (same(slots[index]?.deps, deps)) return;
      slots[index]?.cleanup?.();
      const slot = { deps };
      slots[index] = slot;
      effects.push(() => {
        slot.cleanup = effect();
      });
    },
  };
  const jsx = (type, props, key) => {
    if (type === "ResponseBody") bodyElementsCreated++;
    return { type, props, key };
  };
  const theme = { customColorsEnabled: false, isDark: false, palette: { text: "black" } };
  const modules = {
    "@/components/common/SearchHighlightedText": { renderSearchHighlightedText: ({ text }) => text },
    "./BoardWordMarkerContext": { BoardWordMarkerContext: {} },
    react,
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    "react-native": {
      Platform: { OS: platform },
      PixelRatio: { get: () => 2.625 },
      View: "View",
      Pressable: "Pressable",
      Text: "Text",
      StyleSheet: { create: (styles) => styles },
    },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => theme },
    "@/functions/thread/asciiArtLayout": {
      getAsciiArtLayout: (_body, width) => {
        asciiArtLayoutsCalculated++;
        return { fontSize: width / 20, lineHeight: 18 };
      },
    },
    "@/functions/media/mediaSettings": { getThumbnailWidth: () => 180 },
    "@/functions/settings/interactionSettings": settings,
    "@/functions/thread/responseBodyRenderProgress": { advanceResponseBodyRenderCount, getDeferredMediaMountHeight },
    "@/functions/thread/responseBodyPlainText": { getPlainResponseBodyText },
    "@/functions/thread/responseBodyLayoutWidth": { getResponseBodyLayoutWidth },
    "@/functions/thread/responseIdentity": { getResponseIdKey: (date, value) => `${date}:${value}` },
    "@/functions/thread/threadLayoutTrace": { traceThreadLayout: () => {} },
    "./AsciiArtText": { AsciiArtText: "AsciiArtText" },
    "./ConfiguredLongPressText": { ConfiguredLongPressText: "ConfiguredLongPressText" },
    "./NativeThreadScrollPlaceholder": { supportsNativeResponseMountedCellCoverage: platform === "android" },
    "./RenderBody": { ResponseBody: "ResponseBody" },
    "./ResponseBodyFrameContext": { ResponseBodyFrameContext: {} },
    "./responseBodyStyle": { createResponseBodyStyle, getThreadBodyTopMargin, getAsciiArtMeasurementText },
    "./ThreadScreen.styles": { threadScreenStyles: {} },
  };
  const exports = {};
  vm.runInNewContext(output, {
    exports,
    require: (name) => {
      assert.ok(modules[name], name);
      return modules[name];
    },
    requestAnimationFrame: (callback) => {
      frames.set(++frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
  });
  return {
    render(props) {
      cursor = 0;
      const content = exports.ResponseBodyContent(props);
      const tree = typeof content.type === "function" ? content.type(content.props) : content;
      // 単一ブロックへ戻ると段階描画用の子がアンマウントされる。
      for (const slot of slots.splice(cursor)) slot.cleanup?.();
      for (const effect of effects.splice(0)) effect();
      return { body: tree.props.children[0], collapseControl: tree.props.children[1], media: tree.props.children[2] };
    },
    frame() {
      const callbacks = [...frames.values()];
      frames.clear();
      for (const callback of callbacks) callback();
    },
    unmount() {
      for (const slot of slots) slot.cleanup?.();
    },
    frames,
    get asciiArtLayoutsCalculated() {
      return asciiArtLayoutsCalculated;
    },
    get progressStates() {
      return slots.filter((slot) => slot.value?.chunkCount !== undefined).length;
    },
    get progressUpdates() {
      return progressUpdates;
    },
    get bodyElementsCreated() {
      return bodyElementsCreated;
    },
  };
}

test("実本文8件は同じキューを共有し、最新の可視キーから4件だけ続きを描く", () => {
  const frames = new Map();
  let frameId = 0;
  let visibleKey = "key-7";
  const scheduler = createResponseBodyFrameScheduler({
    requestFrame: (run) => {
      frames.set(++frameId, run);
      return frameId;
    },
    cancelFrame: (id) => frames.delete(id),
    getPriority: (key) => (key === visibleKey ? [0, 0] : [1, 0]),
  });
  const rows = Array.from({ length: 8 }, (_, index) => ({
    renderer: createRenderer("android", scheduler),
    props: { ...createProps(4), bodyRenderKey: `key-${index}` },
  }));
  for (const { renderer, props } of rows) renderer.render(props);
  assert.equal(frames.size, 1, "レスごとのRAFは作らない");
  const flush = () => {
    for (const [id, run] of [...frames]) {
      frames.delete(id);
      run();
    }
  };
  flush();
  const counts = rows.map(({ renderer, props }) => renderer.render(props).body.props.children.length);
  assert.equal(counts[7], 2, "モデル上のキーで可視本文を優先する");
  assert.equal(
    counts.reduce((total, count) => total + count, 0),
    12,
  );
  visibleKey = "key-6";
  rows[7].renderer.render({ ...rows[7].props, bodyRenderActive: false });
  flush();
  assert.equal(rows[6].renderer.render(rows[6].props).body.props.children.length, 2);
  assert.equal(rows[7].renderer.render({ ...rows[7].props, bodyRenderActive: false }).body.props.children.length, 2);
  for (let i = 0; i < 16; i++) {
    flush();
    for (const { renderer, props } of rows.slice(0, 7)) renderer.render(props);
  }
  for (const { renderer, props } of rows.slice(0, 7)) {
    assert.equal(renderer.render(props).media, props.media, "先読み本文も有限回で完了する");
  }
  rows[7].renderer.render(rows[7].props);
  rows[7].renderer.render({ ...rows[7].props, item: { ...rows[7].props.item, hash: "replacement" } });
  rows[7].renderer.unmount();
  assert.equal(frames.size, 0, "再開・本文入替・unmountが旧予約を残さない");
  for (const { renderer } of rows.slice(0, 7)) renderer.unmount();
});

function createProps(chunkCount = 4) {
  const noop = () => {};
  return {
    item: { index: 12, hash: "response", date: "today" },
    renderTheme: {
      isDark: false,
      searchHighlightColor: "yellow",
    },
    displayBody: "本文",
    bodyTokenChunks: Array.from({ length: chunkCount }, (_, index) => [
      { type: "text", text: `本文${index}` },
      { type: "anchor", text: ">>1", targets: [1] },
    ]),
    bodyRenderActive: true,
    responseBodyWidth: 320,
    estimatedBodyHeight: 600,
    asciiArtEnabled: false,
    interactionSettings: { responseBodyFontSize: 16, responseBodyLineHeight: 23, responseBodyTopMargin: 4 },
    mediaSettings: { thumbnailSize: "medium" },
    mediaLinks: [{ type: "image" }],
    onPress: noop,
    onUrlPress: noop,
    onUrlLongPress: noop,
    onIdentityPress: noop,
    searchQuery: "",
    searchOrMode: false,
    searchRegexMode: false,
    beginLongPressFlick: noop,
    allowLongPressResponderTermination: () => true,
    openTapTargets: noop,
    onLayout: noop,
    onContentReady: noop,
    media: { type: "MediaThumbnailList" },
  };
}

test("可視領域へ入った長文は必要なブロックを同じrenderで増やし、画面外へ出ても減らさない", () => {
  const renderer = createRenderer();
  const props = createProps(11);
  assert.equal(renderer.render(props).body.props.children.length, 1);
  const visible = renderer.render({ ...props, initialBodyRenderCount: 3 });
  assert.equal(visible.body.props.children.length, 3);
  assert.equal(renderer.render(props).body.props.children.length, 3);
  const changed = renderer.render({ ...props, item: { ...props.item, hash: "other" } });
  assert.equal(changed.body.props.children.length, 1, "別の本文へ進捗を持ち越さない");
});

test("通常文はAA部品とトークン部品を作らず、文字設定・計測・操作を保つ", () => {
  const renderer = createRenderer();
  const props = {
    ...createProps(1),
    bodyTokenChunks: [[{ type: "text", text: "  本文😀\n末尾  " }]],
  };
  const body = renderer.render(props).body;
  assert.equal(body.type, "ConfiguredLongPressText");
  assert.equal(body.props.children, "  本文😀\n末尾  ");
  assert.equal(renderer.bodyElementsCreated, 0);
  assert.equal(renderer.asciiArtLayoutsCalculated, 0);
  assert.equal(body.props.onLayout, props.onLayout);
  assert.equal(body.props.onResponderTerminationRequest, props.allowLongPressResponderTermination);
  assert.equal(body.props.selectable, false);
  for (const name of ["body", "contentWidth", "enabled", "preparedLayout"]) {
    assert.equal(name in body.props, false, `${name}をnative Textへ漏らさない`);
  }
  let stopped = 0;
  let tapped = 0;
  let held;
  const next = renderer.render({
    ...props,
    openTapTargets: () => tapped++,
    beginLongPressFlick: (event) => (held = event),
  }).body;
  const event = { stopPropagation: () => stopped++ };
  next.props.onPress(event);
  next.props.onLongPress(event);
  assert.equal(tapped, 1);
  assert.equal(held, event);
  assert.equal(stopped, 2);
});

test("通常レスの末尾絵文字は初回からpixel幅へ揃え、短文の高速経路を維持する", () => {
  const renderer = createRenderer();
  const props = {
    ...createProps(1),
    displayBody: "本文😀",
    bodyTokenChunks: [[{ type: "text", text: "本文😀" }]],
    responseBodyWidth: 436 / 2.625,
  };
  const body = renderer.render(props).body;
  assert.equal(body.type, "ConfiguredLongPressText");
  assert.equal(body.props.children, "本文😀");
  assert.equal(body.props.onLayout, props.onLayout);
  const { width } = Object.assign({}, ...body.props.style.filter(Boolean));
  assert.equal(Math.ceil(Math.fround(Math.fround(width) * 2.625)), 436);
  assert.equal(renderer.bodyElementsCreated, 0, "追加の本文部品を作らない");
  assert.equal(renderer.asciiArtLayoutsCalculated, 0);
  const resized = renderer.render({ ...props, responseBodyWidth: 704 / 2.625 }).body;
  const next = Object.assign({}, ...resized.props.style.filter(Boolean));
  assert.equal(Math.ceil(Math.fround(Math.fround(next.width) * 2.625)), 704);
});

test("分割長文・URL・検索強調も全ブロックで通常レスと同じpixel幅を使う", () => {
  for (const searchQuery of ["", "本文"]) {
    const renderer = createRenderer();
    const bodyTokenChunks = Array.from({ length: 4 }, () => [
      { type: "text", text: "本文😀 " },
      {
        type: "url",
        link: {
          url: "https://example.com/",
          targetUrl: "https://example.com/",
          kind: "other",
          suffix: "",
          boardDestination: null,
        },
      },
    ]);
    const props = { ...createProps(4), bodyTokenChunks, searchQuery, responseBodyWidth: 436 / 2.625 };
    let body = renderer.render(props).body;
    for (let frame = 0; frame < 6; frame++) {
      for (const chunk of body.props.children) {
        const { width } = Object.assign({}, ...chunk.props.style.filter(Boolean));
        assert.equal(Math.ceil(Math.fround(Math.fround(width) * 2.625)), 436);
        assert.equal(chunk.props.children.type, "ResponseBody");
        assert.equal(chunk.props.children.props.searchQuery, searchQuery);
      }
      renderer.frame();
      body = renderer.render(props).body;
    }
    assert.equal(body.props.children.length, 4);
    assert.equal(body.props.onLayout, props.onLayout, "分割本文の一括計測を保つ");
  }
});

test("AAとAA未判定の本文は専用部品へ渡し、検索中と操作対象の本文はトークン描画を保つ", () => {
  const props = { ...createProps(1), bodyTokenChunks: [[{ type: "text", text: "本文" }]] };
  for (const asciiArtEnabled of [true, undefined]) {
    const renderer = createRenderer();
    const body = renderer.render({ ...props, asciiArtEnabled }).body;
    assert.equal(body.type, "AsciiArtText");
    assert.equal(body.props.body, props.displayBody);
    assert.equal(body.props.enabled, asciiArtEnabled);
  }
  const renderer = createRenderer();
  const searched = renderer.render({ ...props, searchQuery: "本文" }).body;
  assert.equal(searched.props.children.type, "ResponseBody");
  assert.equal(searched.props.children.props.searchQuery, "本文");
  const cleared = renderer.render(props).body;
  assert.equal(cleared.props.children, "本文", "検索解除時は強調用要素を保持しない");
  const linked = renderer.render(createProps(1)).body;
  assert.equal(linked.props.children.type, "ResponseBody");
});

test("空本文を直接描画し、非Androidの文字選択も維持する", () => {
  const props = { ...createProps(1), bodyTokenChunks: [[]], openTapTargets: undefined };
  for (const platform of ["android", "ios", "web"]) {
    const body = createRenderer(platform).render(props).body;
    assert.equal(body.props.children, "");
    assert.equal(body.props.selectable, platform !== "android");
    assert.equal(body.props.onPress, undefined);
  }
});

test("通常文の長文も表示分だけを直接Text化し、既存ブロックとメディア待機を保つ", () => {
  const renderer = createRenderer();
  const props = {
    ...createProps(100),
    bodyTokenChunks: Array.from({ length: 100 }, (_, i) => [{ type: "text", text: `本文${i}` }]),
  };
  const first = renderer.render(props).body.props.children[0];
  assert.equal(first.type, "ConfiguredLongPressText");
  renderer.frame();
  const next = renderer.render(props);
  assert.equal(next.body.props.children.length, 2);
  assert.equal(next.body.props.children[0], first);
  assert.equal(next.body.props.children[1].props.children, "本文1");
  assert.equal(renderer.bodyElementsCreated, 0);
  assert.equal(next.body.props.style.minHeight, 600);
  assert.equal(next.media.type, "View");
  renderer.unmount();
});

test("長文100ブロックでもReact要素は表示する分だけ生成し、追加済み要素を再利用する", () => {
  const renderer = createRenderer();
  const props = createProps(100);
  const first = renderer.render(props).body.props.children[0];
  assert.equal(renderer.bodyElementsCreated, 1);
  renderer.render(props);
  assert.equal(renderer.bodyElementsCreated, 1, "同じ状態の再描画では要素を追加しない");
  renderer.frame();
  const next = renderer.render(props).body.props.children;
  assert.equal(renderer.bodyElementsCreated, 2);
  assert.equal(next[0], first);
  assert.equal(next.length, 2);
  renderer.unmount();
});

test("完成済みの長文は先読み範囲へ出入りしても再開せず、メディアを待機へ戻さない", () => {
  const renderer = createRenderer();
  const props = createProps(3);
  renderer.render(props);
  for (let i = 0; i < 3; i++) {
    renderer.frame();
    renderer.render(props);
  }
  assert.equal(renderer.frames.size, 0);
  assert.equal(renderer.render(props).media, props.media);
  renderer.render({ ...props, bodyRenderActive: false });
  assert.equal(renderer.render(props).media, props.media);
  assert.equal(renderer.frames.size, 0, "完成済み本文の追加フレームを予約しない");
});

test("ヘッダーだけの配色変更では本文要素を作り直さず、本文配色の変更は反映する", () => {
  const renderer = createRenderer();
  const props = createProps(1);
  const first = renderer.render(props).body;
  const headerChanged = {
    ...props,
    renderTheme: { ...props.renderTheme, responseHighlightBackgroundColors: { red: "red" } },
  };
  assert.equal(renderer.render(headerChanged).body, first);
  assert.equal(renderer.bodyElementsCreated, 1);
  const bodyChanged = {
    ...headerChanged,
    renderTheme: { ...headerChanged.renderTheme, primaryTextStyle: { color: "blue" } },
  };
  const next = renderer.render(bodyChanged).body;
  assert.notEqual(next, first);
  assert.equal(Object.assign({}, ...next.props.style.filter(Boolean)).color, "blue");
});

test("省略中のレスは全文表示の操作を示し、押すと展開を通知する", () => {
  const renderer = createRenderer();
  let expanded = 0;
  const { collapseControl, media } = renderer.render({
    ...createProps(1),
    longResponseCollapsed: true,
    onExpandLongResponse: () => expanded++,
    mediaLinks: [],
    media: null,
  });
  assert.equal(collapseControl.type, "Pressable");
  assert.match(collapseControl.props.children.props.children, /全文を表示/);
  collapseControl.props.onPress();
  assert.equal(expanded, 1);
  assert.equal(media, null);
});

test("段階描画は既存ブロックを同じ要素のまま保持し、本文完了後にメディアを表示する", () => {
  const renderer = createRenderer();
  let readyCount = 0;
  const props = { ...createProps(), onContentReady: () => readyCount++ };
  let previous = [];
  for (let count = 1; count <= 4; count++) {
    const { body, media } = renderer.render(props);
    assert.equal(body.props.children.length, count);
    previous.forEach((element, i) => {
      assert.equal(body.props.children[i], element);
    });
    assert.equal(body.props.onLayout, props.onLayout);
    assert.equal(body.props.style?.minHeight, count < 4 ? 600 : undefined);
    assert.equal(body.props.nativeID, count < 4 ? "ole-response-body-pending" : undefined);
    assert.equal(media.props.style.height, 169);
    previous = body.props.children;
    renderer.frame();
  }
  const completed = renderer.render(props);
  assert.equal(completed.media, props.media);
  assert.equal(readyCount, 1);
  previous.forEach((element, i) => {
    assert.equal(completed.body.props.children[i], element);
  });
  assert.equal(renderer.frames.size, 0);
});

test("画面外の先読みレスは本文commitを開始せず、可視化後に先頭ブロックから進める", () => {
  const renderer = createRenderer();
  const props = { ...createProps(), bodyRenderActive: false };
  const waiting = renderer.render(props);
  assert.equal(waiting.body.props.children.length, 1);
  assert.equal(waiting.body.props.style.minHeight, 600);
  assert.equal(renderer.frames.size, 0);

  const active = { ...props, bodyRenderActive: true };
  renderer.render(active);
  assert.equal(renderer.frames.size, 1);
  renderer.frame();
  assert.equal(renderer.render(active).body.props.children.length, 2);
});

test("検索・レス番号・日付の更新は本文へ反映され、URLとIDの操作先も更新される", () => {
  const renderer = createRenderer();
  const props = createProps(1);
  const first = renderer.render(props).body;
  const calls = [];
  const next = {
    ...props,
    item: { ...props.item, index: 20, date: "tomorrow" },
    searchQuery: "本文",
    onPress: (...args) => calls.push(args),
    onUrlLongPress: (...args) => calls.push(args),
    onIdentityPress: (...args) => calls.push(args),
  };
  const element = renderer.render(next).body;
  assert.notEqual(element, first);
  assert.equal(element.props.children.props.searchQuery, "本文");
  element.props.children.props.onPress([3]);
  element.props.children.props.onUrlLongPress("https://example.com/");
  element.props.children.props.onIdentityPress("id", "abc");
  assert.deepEqual(calls, [
    [[3], 20],
    ["https://example.com/", 20],
    ["id", "tomorrow:abc", "abc", 20],
  ]);
});

test("メディアの稼働状態だけが変わっても本文要素は保持する", () => {
  const renderer = createRenderer();
  const props = createProps(1);
  renderer.render(props);
  const first = renderer.render(props);
  const media = { type: "SuspendedMedia" };
  const next = renderer.render({ ...props, media });
  assert.equal(next.body, first.body);
  assert.equal(next.media, media);
});

test("Androidの短文は操作可能な最終本文を初回から描画し、表示中に差し替えない", () => {
  const renderer = createRenderer();
  const props = createProps(1);
  props.bodyTokenChunks = [[{ type: "anchor", text: "本文", targets: [1] }]];
  const first = renderer.render(props).body;
  assert.equal(first.props.children.type, "ResponseBody");
  assert.equal(first.props.children.props.tokens, props.bodyTokenChunks[0]);
  assert.equal(renderer.render(props).body, first);
});

test("通常の1ブロック本文は計測専用Viewを作らずText自身で配置を通知する", () => {
  const renderer = createRenderer();
  const props = createProps(1);
  const { body } = renderer.render(props);
  assert.equal(body.type, "ConfiguredLongPressText");
  assert.equal(body.props.onLayout, props.onLayout);
});

test("非Androidは全文を即時表示し、Androidのアンマウントは追加描画を取り消す", () => {
  const props = createProps();
  const ios = createRenderer("ios").render(props);
  assert.equal(ios.body.props.children.length, 4);
  assert.equal(ios.media, props.media);
  const android = createRenderer();
  android.render(props);
  assert.equal(android.frames.size, 1);
  android.unmount();
  assert.equal(android.frames.size, 0);
});

test("本文の入れ替えは旧フレームを破棄し、新しい本文を先頭から段階描画する", () => {
  const renderer = createRenderer();
  const props = createProps();
  renderer.render(props);
  renderer.frame();
  assert.equal(renderer.render(props).body.props.children.length, 2);
  const next = createProps(3);
  next.item = { ...next.item, hash: "updated" };
  next.bodyTokenChunks[0][0].text = "更新した本文";
  const tree = renderer.render(next);
  assert.equal(tree.body.props.children.length, 1);
  assert.equal(tree.body.props.children[0].props.children.props.tokens[0].text, "更新した本文");
  assert.equal(renderer.frames.size, 1);
  renderer.frame();
  assert.equal(renderer.render(next).body.props.children.length, 2);
});

test("メディアのないレスは内部部品を作らず、存在する場合だけ操作設定を渡す", async () => {
  const mediaSource = await readFile(
    new URL("../src/components/thread/MediaThumbnailList.tsx", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile("media.tsx", mediaSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let initializer;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "MediaThumbnailList") {
      initializer = node.initializer.getText(ast);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(initializer);
  const code = ts.transpileModule(`exports.Component = ${initializer};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, jsxFactory: "element" },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    memo: (component) => component,
    MediaPreviewPriorityContext: {},
    useContext: () => null,
    useSyncExternalStore: (_, read) => read(),
    useState: (init) => [init()],
    useLayoutEffect: () => {},
    skipSubscription: () => () => {},
    alwaysReady: () => false,
    InteractiveMediaThumbnailList: "InteractiveMediaThumbnailList",
    element: (type, props) => ({ type, props }),
  });
  assert.equal(exports.Component({ mediaLinks: [] }), null);
  const props = { mediaLinks: [{ type: "image" }], suspendPreviews: true, preserveReadyPreviewsWhenSuspended: true };
  const result = exports.Component(props);
  assert.equal(result.type, "InteractiveMediaThumbnailList");
  assert.equal(result.props.mediaLinks, props.mediaLinks);
  assert.equal(result.props.suspendPreviews, true);
  assert.equal(result.props.preserveReadyPreviewsWhenSuspended, true);
});

for (const isDark of [false, true]) {
  for (const color of [undefined, "#abc123"]) {
    test(`通常本文とポップアップは文字設定と配色を共有する: dark=${isDark}, color=${color}`, async () => {
      const props = createProps(1);
      props.interactionSettings = { responseBodyFontSize: 21, responseBodyLineHeight: 32, responseBodyTopMargin: 9 };
      props.renderTheme = { ...props.renderTheme, isDark, primaryTextStyle: color ? { color } : undefined };
      const body = createRenderer().render(props).body;
      const style = Object.assign({}, ...body.props.style.filter(Boolean));
      const popupStyle = createResponseBodyStyle(props.interactionSettings, isDark, props.renderTheme.primaryTextStyle);
      assert.deepEqual(style, { ...popupStyle, width: getResponseBodyLayoutWidth(props.responseBodyWidth, 2.625) });
      assert.deepEqual(popupStyle, {
        fontSize: 21,
        lineHeight: 32,
        marginTop: 9,
        color: color ?? (isDark ? "#e2e8f0" : "#1e293b"),
      });
    });
  }
}

test("分割AAの寸法は本文・幅・設定文字サイズの変更時だけ計算し、全ブロックで共有する", () => {
  const renderer = createRenderer();
  const props = { ...createProps(4), asciiArtEnabled: true, responseBodyWidth: 320 };
  let body = renderer.render(props).body;
  const layout = body.props.children[0].props.preparedLayout;
  for (let frame = 0; frame < 5; frame++) {
    renderer.frame();
    body = renderer.render(props).body;
    for (const chunk of body.props.children) assert.equal(chunk.props.preparedLayout, layout);
  }
  assert.equal(renderer.asciiArtLayoutsCalculated, 1);
  renderer.render({ ...props, responseBodyWidth: 240 });
  assert.equal(renderer.asciiArtLayoutsCalculated, 2);
  renderer.render({ ...props, displayBody: "changed AA" });
  assert.equal(renderer.asciiArtLayoutsCalculated, 3);
  body = renderer.render({
    ...props,
    interactionSettings: { ...props.interactionSettings, responseBodyFontSize: 24 },
  }).body;
  assert.equal(renderer.asciiArtLayoutsCalculated, 4);
  assert.equal(body.props.children[0].props.preferredFontSize, 24);
  renderer.render({ ...props, asciiArtEnabled: false });
  assert.equal(renderer.asciiArtLayoutsCalculated, 4, "通常文では計算しない");
});

test("シンプル表示は人気安価の番号だけに背景を付け、タップと長押しを維持する", () => {
  const props = createProps(1);
  const linkTextStyle = { color: "#123abc" };
  const renderer = createRenderer();
  const levels = settings.DEFAULT_INTERACTION_SETTINGS.responseHighlightLevels;
  const custom = levels.map((level) => ({ ...level, showInScrollbar: level.threshold === 3 }));
  for (const [referenceCount, responseHighlightLevels, marker] of [
    [0, levels, null],
    [1, levels, null],
    [6, levels, null],
    [7, levels, "red"],
    [7, custom, "orange"],
    [2, custom, null],
    [3, custom, "orange"],
  ]) {
    const body = renderer.render({
      ...props,
      referenceCount,
      bodyTokenChunks: [[{ type: "text", text: "本文\n次の行" }]],
      interactionSettings: { ...props.interactionSettings, simpleResponseDisplay: true, responseHighlightLevels },
      renderTheme: {
        ...props.renderTheme,
        linkTextStyle,
        responseHighlightBackgroundColors: { red: "red", orange: "orange" },
      },
    }).body;
    const [number, space, text] = body.props.children.props.children;
    assert.equal(number.props.children, 12);
    assert.equal(space.props.children, " ");
    assert.equal(space.props.style, undefined);
    assert.equal(text, "本文\n次の行");
    assert.equal(number.props.style.includes(linkTextStyle), referenceCount > 0 && !marker);
    assert.equal(number.props.style.find((style) => style?.backgroundColor)?.backgroundColor ?? null, marker);
    assert.equal(number.props.onPress, body.props.onPress);
    assert.equal(number.props.onLongPress, body.props.onLongPress);
  }
});

test("画像のない長文は最終ブロックの描画で完了し、次のフレームを消費しない", () => {
  const renderer = createRenderer();
  let ready = 0;
  const props = { ...createProps(3), mediaLinks: [], media: null, onContentReady: () => ready++ };
  renderer.render(props);
  for (let n = 2; n <= 3; n++) {
    assert.equal(renderer.frames.size, 1);
    renderer.frame();
    const { body } = renderer.render(props);
    assert.equal(body.props.children.length, n);
    assert.equal(ready, n === 3 ? 1 : 0);
  }
  assert.equal(renderer.frames.size, 0);
});

test("通常の1ブロック本文は進捗更新を発行せず、長文への切替では段階描画を再開する", () => {
  const renderer = createRenderer();
  const short = createProps(1);
  renderer.render(short);
  renderer.render({ ...short, bodyRenderActive: false });
  assert.equal(renderer.progressUpdates, 0);
  assert.equal(renderer.progressStates, 0);
  assert.equal(renderer.frames.size, 0);
  const long = createProps(5);
  assert.equal(renderer.render(long).body.props.children.length, 1);
  renderer.frame();
  assert.ok(renderer.render(long).body.props.children.length > 1);
});

test("長文から通常文へ戻ると進捗とフレームを破棄し、同じ長文を再表示しても先頭から始める", () => {
  const renderer = createRenderer();
  const long = createProps(5);
  renderer.render(long);
  renderer.frame();
  assert.equal(renderer.render(long).body.props.children.length, 2);
  assert.equal(renderer.progressStates, 1);
  let ready = 0;
  renderer.render({ ...createProps(1), onContentReady: () => ready++ });
  assert.equal(ready, 1);
  assert.equal(renderer.progressStates, 0);
  assert.equal(renderer.frames.size, 0);
  assert.equal(renderer.render(long).body.props.children.length, 1);
  renderer.unmount();
});
