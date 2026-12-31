/** 画像のプレビュー表示とプラットフォームごとの再生制御を検証する。 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as httpFailure from "../../functions/media/mediaHttpFailure.ts";
import { isImgurPreviewUrl } from "../../functions/media/mediaPreviewFailureMemory.ts";
import { isYouTubePlaceholder } from "../../functions/media/thumbnailFit.ts";

/** 実際のEffectを抽出し、端末命令と状態更新の境界だけ差し替える。 */
function loadEffect(marker, globals) {
  const ast = ts.createSourceFile(
    "image.tsx",
    readFileSync(new URL("./CachedMediaImage.tsx", import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let expression;
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(ast) === "useEffect" &&
      node.arguments[0].getText(ast).includes(marker)
    )
      expression = node.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(expression);
  const context = vm.createContext({ useEffect: (effect) => effect(), ...globals });
  const code = ts.transpileModule(expression, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  return { context, run: () => vm.runInContext(code, context) };
}

test("一覧の静止画像には再生停止命令を送らず、ビューアーの読み込み・再生・停止は維持する", () => {
  const commands = [];
  const effect = loadEffect("wasAutoplay", {
    Platform: { OS: "android" },
    autoplay: false,
    loadState: "loading",
    previousAutoplayRef: { current: false },
    imageRef: { current: { startAnimating: () => commands.push("start"), stopAnimating: () => commands.push("stop") } },
  });
  effect.run();
  effect.context.loadState = "loaded";
  effect.run();
  assert.deepEqual(commands, []);
  effect.context.autoplay = true;
  effect.context.loadState = "loading";
  effect.run();
  effect.context.loadState = "loaded";
  effect.run();
  effect.context.autoplay = false;
  effect.run();
  effect.context.loadState = "loading";
  effect.run();
  assert.deepEqual(commands, ["stop", "start", "stop"]);
});

test("Webでは画像読み込みと自動再生の切り替えで端末向けの命令を発行しない", () => {
  const effect = loadEffect("wasAutoplay", {
    Platform: { OS: "web" },
    autoplay: true,
    loadState: "loaded",
    previousAutoplayRef: { current: true },
    imageRef: { current: {} },
  });
  effect.run();
  effect.context.autoplay = false;
  effect.run();
});

test("許可済みサイズ判定を同値更新せず、URL変更時は旧判定を再利用しない", () => {
  const initial = { key: "first", decision: { allowed: true, byteLength: null, reason: "allowed" } };
  let current = initial;
  const effect = loadEffect("maximumBytes === null", {
    failPreview: assert.fail,
    maximumBytes: null,
    previewCacheChecked: false,
    allowUnknownSize: true,
    sizeLimitOverridden: false,
    hasMediaPreviewCache: () => false,
    url: "first",
    sizeGateKey: "first",
    setSizeGate: (next) => {
      current = typeof next === "function" ? next(current) : next;
    },
  });
  effect.run();
  assert.equal(current, initial);
  effect.context.url = "second";
  effect.context.sizeGateKey = "second";
  effect.run();
  assert.equal(current.key, "second");
  assert.notEqual(current, initial);
});

/** 実際の画像要素を描画し、失敗通知と再マウントの境界を確認する。 */
function createImageFixture(
  url,
  retryImgurPreview = true,
  showLoadingProgress = false,
  platform = "android",
  sizeCheck,
) {
  const slots = [];
  const failures = [];
  const manualOnly = [];
  const settled = [];
  let cursor = 0;
  let now = 0;
  let stateUpdates = 0;
  let progressKey;
  let cancelLoading;
  const interactiveGesture = {
    enabled: () => interactiveGesture,
    minDuration: () => interactiveGesture,
    runOnJS: () => interactiveGesture,
    onStart(cancel) {
      cancelLoading = cancel;
      return interactiveGesture;
    },
  };
  const longPress = () => interactiveGesture;
  const jsx = (type, props, key) => ({ type, props, key });
  const dependencies = {
    "expo-image": { Image: "Image" },
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
        return [
          slots[index],
          (value) => {
            stateUpdates++;
            slots[index] = typeof value === "function" ? value(slots[index]) : value;
          },
        ];
      },
      useRef: (current) => (slots[cursor++] ??= { current }),
      useMemo(fn, deps) {
        const index = cursor++;
        const previous = slots[index];
        if (!previous || deps.some((value, depIndex) => value !== previous.deps[depIndex])) {
          slots[index] = { value: fn(), deps };
        }
        return slots[index].value;
      },
      useCallback: (fn) => fn,
      useContext: () => null,
      useEffect: () => {},
      useLayoutEffect(effect, deps) {
        const index = cursor++;
        const previous = slots[index];
        if (previous && deps.every((value, depIndex) => value === previous.deps[depIndex])) return;
        previous?.cleanup?.();
        slots[index] = { deps, cleanup: effect() };
      },
      useImperativeHandle: (ref, create) => {
        ref.current = create();
      },
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": {
      Platform: { OS: platform },
      PixelRatio: { getFontScale: () => 1 },
      StyleSheet: { create: (styles) => styles },
      View: "View",
      Text: "Text",
    },
    "react-native-gesture-handler": {
      Gesture: { LongPress: longPress },
      GestureDetector: "GestureDetector",
    },
    "@/components/media/MediaPreviewCacheProvider": { useMediaPreviewCacheReady: () => true },
    "./MediaPreviewPressable": {},
    "./MediaPreviewError": { MediaPreviewError: "MediaPreviewError" },
    "./ImageLoadingOverlay": { ImageLoadingOverlay: "ImageLoadingOverlay" },
    "@/functions/media/mediaImageSizePolicy": { formatMediaImageSizeBlockReason: () => "上限超過" },
    "@/functions/media/mediaHttpFailure": httpFailure,
    "@/functions/media/mediaImageSizeProbe": { probeMediaImageSize: sizeCheck?.probe },
    "@/functions/media/mediaPreviewCache": {
      hasMediaPreviewCache: (url) => sizeCheck?.known?.(url) ?? false,
      checkMediaPreviewCache: sizeCheck?.check,
      getMediaPreviewImageSource: (value) => value,
      rejectMediaPreviewCache() {
        return true;
      },
      rememberMediaPreviewCache() {
        return true;
      },
    },
    "@/functions/media/mediaPreviewFailureMemory": {
      forgetMediaPreviewFailure() {},
      hasMediaPreviewFailure: () => false,
      isImgurPreviewUrl,
      rememberMediaPreviewFailure: (value, manual) => {
        failures.push(value);
        if (manual) manualOnly.push(value);
      },
    },
  };
  if (sizeCheck) dependencies.react.useEffect = dependencies.react.useLayoutEffect;
  const { CachedMediaImage } = loadTypeScriptModule(new URL("./CachedMediaImage.tsx", import.meta.url), dependencies, {
    AbortController,
    performance: { now: () => now },
  });
  /** 実際の表示コンポーネントを描画し、画像と読み込み行を取り出す。 */
  function renderContainer(options = {}) {
    cursor = 0;
    const tree = CachedMediaImage({
      url,
      ...options,
      retryImgurPreview,
      showLoadingProgress,
      onPreviewSettled: () => settled.push(url),
    });
    return tree;
  }
  const renderChildren = () => renderContainer().props.children;
  return {
    failures,
    manualOnly,
    settled,
    cancel: () => cancelLoading(),
    setTime: (value) => {
      now = value;
    },
    stateUpdates: () => stateUpdates,
    renderContainer,
    render() {
      return renderChildren().find((child) => child?.type === "Image");
    },
    renderProgress() {
      const children = renderChildren();
      const image = children.find((child) => child?.type === "Image");
      const loading = children.find(
        (child) =>
          Array.isArray(child?.props.children) &&
          child.props.children.some((node) => node?.props.children === "画像を読み込み中…"),
      );
      const progress = loading?.props.children.find((child) => typeof child?.type === "function");
      if (progress?.key !== progressKey) {
        slots.splice(cursor);
        progressKey = progress?.key;
      }
      const progressText = progress?.type(progress.props);
      return {
        image,
        hasLoadingCaption: loading !== undefined,
        label: progressText?.props.children.trim() || undefined,
        progressHeight: progressText?.props.style.find((style) => style?.height > 0)?.height,
      };
    },
  };
}

test("Webの読み込み表示はボタンを作らず、画像取得の長押し中断は受け付ける", () => {
  const url = "https://example.test/image.png";
  const fixture = createImageFixture(url, false, true, "web");
  assert.equal(fixture.renderContainer().props.accessibilityRole, undefined);
  assert.ok(fixture.render());
  fixture.cancel();
  assert.equal(fixture.render(), undefined);
  assert.deepEqual(fixture.settled, [url]);
});

test("Imgur画像は同じURLを一度だけ再マウントし、2回目の失敗で読み込みを終了する", () => {
  const url = "https://i.imgur.com/abcdef.jpg";
  const fixture = createImageFixture(url);
  const first = fixture.render();
  first.props.onError({ error: "HTTP 429" });
  first.props.onError({ error: "duplicate" });
  assert.deepEqual(fixture.failures, []);
  assert.deepEqual(fixture.settled, []);

  const retry = fixture.render();
  assert.notEqual(retry.key, first.key);
  assert.equal(retry.props.source, first.props.source);
  retry.props.onError({ error: "still unavailable" });
  assert.equal(fixture.render(), undefined);
  assert.deepEqual(fixture.failures, [url]);
  assert.deepEqual(fixture.settled, [url]);
});

test("画像本体の進捗は0.01MB単位で表示し、連続通知からテキストの更新を間引く", () => {
  const fixture = createImageFixture("https://i.imgur.com/progress.jpg", true, true);
  const initial = fixture.renderProgress();
  assert.equal(initial.label, undefined);
  assert.equal(initial.hasLoadingCaption, true);
  assert.equal(initial.progressHeight, 15);
  initial.image.props.onProgress({ loaded: 340_000, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, "0.34MB / 2.04MB");
  assert.equal(fixture.renderProgress().hasLoadingCaption, true);
  assert.equal(fixture.renderProgress().progressHeight, initial.progressHeight);
  const updates = fixture.stateUpdates();
  for (let index = 1; index <= 249; index += 1) {
    fixture.setTime(index);
    initial.image.props.onProgress({ loaded: 340_000 + index * 100, total: 2_040_000 });
  }
  assert.equal(fixture.stateUpdates(), updates);
  fixture.setTime(250);
  initial.image.props.onProgress({ loaded: 341_000, total: 2_040_000 });
  assert.equal(fixture.stateUpdates(), updates);
  initial.image.props.onProgress({ loaded: 500_000, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, "0.50MB / 2.04MB");
});

test("総量不明の表示は取得通知が750ms続いたときだけ表示する", () => {
  const fixture = createImageFixture("https://i.imgur.com/progress.jpg", true, true);
  const initial = fixture.renderProgress();
  initial.image.props.onProgress({ loaded: Number.NaN, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, undefined);
  assert.equal(fixture.renderProgress().hasLoadingCaption, true);
  initial.image.props.onProgress({ loaded: 340_000, total: -1 });
  fixture.setTime(749);
  initial.image.props.onProgress({ loaded: 510_000, total: -1 });
  assert.equal(fixture.renderProgress().label, undefined);
  fixture.setTime(750);
  initial.image.props.onProgress({ loaded: 520_000, total: -1 });
  assert.equal(fixture.renderProgress().label, "0.52MB / 不明");
  fixture.setTime(760);
  initial.image.props.onProgress({ loaded: 530_000, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, "0.53MB / 2.04MB");
  initial.image.props.onLoad({});
  const loaded = fixture.renderProgress();
  assert.equal(loaded.label, undefined);
  assert.equal(loaded.hasLoadingCaption, false);
  assert.equal(loaded.image.props.onProgress, undefined);
});

test("短時間の総量不明は表示せず、取得できた総量から進捗を表示する", () => {
  const fixture = createImageFixture("https://i.imgur.com/progress.jpg", true, true);
  const { image } = fixture.renderProgress();
  image.props.onProgress({ loaded: 160_000, total: -1 });
  fixture.setTime(250);
  image.props.onProgress({ loaded: 250_000, total: -1 });
  assert.equal(fixture.renderProgress().label, undefined);
  assert.equal(fixture.renderProgress().hasLoadingCaption, true);
  fixture.setTime(500);
  image.props.onProgress({ loaded: 340_000, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, "0.34MB / 2.04MB");
});

test("即時リトライで前回の進捗表示を消し、古い試行の通知を受け取らない", () => {
  const fixture = createImageFixture("https://i.imgur.com/retry-progress.jpg", true, true);
  const { image } = fixture.renderProgress();
  image.props.onProgress({ loaded: 340_000, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, "0.34MB / 2.04MB");
  image.props.onError({ error: "retry" });
  const retry = fixture.renderProgress();
  assert.equal(retry.label, undefined);
  assert.equal(retry.hasLoadingCaption, true);
  image.props.onProgress({ loaded: 1_000_000, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, undefined);
  retry.image.props.onProgress({ loaded: 120_000, total: 2_040_000 });
  assert.equal(fixture.renderProgress().label, "0.12MB / 2.04MB");
});

test("Imgur画像の再取得が成功すれば失敗を記録せず、通常どおり読み込みを完了する", () => {
  const url = "https://i.imgur.com/abcdef.jpg";
  const fixture = createImageFixture(url);
  fixture.render().props.onError({ error: "temporary" });
  fixture.render().props.onLoad({ source: { url, width: 120, height: 80 } });
  assert.deepEqual(fixture.failures, []);
  assert.deepEqual(fixture.settled, [url]);
});

test("画像を再取得した後に旧試行の完了が届いても、現在の読み込み枠を解放しない", () => {
  const url = "https://i.imgur.com/abcdef.jpg";
  const fixture = createImageFixture(url);
  const first = fixture.render();
  first.props.onError({ error: "HTTP 429" });
  const retry = fixture.render();
  first.props.onLoad({ source: { url, width: 120, height: 80 } });
  first.props.onDisplay();
  assert.deepEqual(fixture.settled, []);
  retry.props.onDisplay();
  assert.deepEqual(fixture.settled, [url]);
});

test("長押しで中断した画像から失敗または完了が届いても、キャッシュや枠を更新しない", () => {
  const url = "https://i.imgur.com/abcdef.jpg";
  const fixture = createImageFixture(url);
  const first = fixture.render();
  fixture.cancel();
  first.props.onLoad({});
  first.props.onDisplay();
  first.props.onError({ error: "cancelled" });
  assert.equal(fixture.render(), undefined);
  assert.deepEqual(fixture.failures, []);
  assert.deepEqual(fixture.settled, [url]);
});

test("Imgur以外の画像や再取得を指定しない画像は初回エラーで終了する", () => {
  for (const [url, retryImgurPreview] of [
    ["https://i.imgur.com/abcdef.jpg", false],
    ["https://i.imgur.com.example.test/abcdef.jpg", true],
  ]) {
    const fixture = createImageFixture(url, retryImgurPreview);
    fixture.render().props.onError({ error: "unavailable" });
    assert.equal(fixture.render(), undefined);
    assert.deepEqual(fixture.failures, [url]);
  }
});

test("読み込みと表示の通知が両方届いても、読み込み枠を一度だけ解放する", () => {
  const url = "https://i.imgur.com/abcdef.jpg";
  for (const eventOrder of [
    ["onLoad", "onDisplay"],
    ["onDisplay", "onLoad"],
  ]) {
    const fixture = createImageFixture(url);
    for (const event of eventOrder) fixture.render().props[event]({});
    assert.deepEqual(fixture.settled, [url]);
  }
});

test("画像の表示後は中断ジェスチャーを外し、同じ位置の画像を保持する", () => {
  const f = createImageFixture("https://example.test/thumbnail.png");
  const before = f.renderContainer();
  const beforeImage = before.props.children.findIndex((child) => child?.type === "Image");
  assert.ok(before.props.children.some((child) => child?.type === "GestureDetector"));
  f.render().props.onDisplay();
  const after = f.renderContainer();
  assert.equal(after.type, before.type);
  assert.equal(after.props.children[beforeImage].type, "Image");
  assert.ok(!after.props.children.some((child) => child?.type === "GestureDetector"));
});

test("静止画表示後も判定完了まで読込中を表示し、通常の読み込みや中断表示とは重ねない", () => {
  const fixture = createImageFixture("https://example.test/a.gif");
  const visible = (awaitingAnimation) =>
    fixture
      .renderContainer({ awaitingAnimation })
      .props.children.some((child) => child?.type === "ImageLoadingOverlay");
  assert.equal(visible(true), false);
  assert.equal(fixture.renderProgress().hasLoadingCaption, true);
  fixture.render().props.onDisplay();
  assert.equal(visible(true), true);
  assert.equal(visible(false), false);
  const canceled = createImageFixture("https://example.test/b.gif");
  canceled.render();
  canceled.cancel();
  assert.equal(
    canceled
      .renderContainer({ awaitingAnimation: true })
      .props.children.some((child) => child?.type === "ImageLoadingOverlay"),
    false,
  );
});

test("画像ビューアーはメモリ・ディスクのキャッシュヒット時にサイズ確認を一度も表示しない", async () => {
  const probes = [];
  const fixture = createImageFixture("known", false, true, "android", {
    known: (url) => url === "known",
    check: async (url) => url === "disk",
    probe: (url) => {
      probes.push(url);
      return new Promise(() => {});
    },
  });
  const render = (url) => {
    const tree = fixture.renderContainer({ url, imageSizePolicy: { maximumBytes: 100, allowUnknownSize: false } });
    const children = tree.props.children;
    return {
      source: children.find((node) => node?.type === "Image")?.props.source,
      checking: children.some((node) => node?.props.children?.props?.children === "画像サイズを確認中…"),
    };
  };
  assert.deepEqual(render("known"), { source: "known", checking: false });
  assert.deepEqual(render("disk"), { source: undefined, checking: false });
  await new Promise(setImmediate);
  assert.deepEqual(render("disk"), { source: "disk", checking: false });
  assert.deepEqual(probes, []);
  assert.deepEqual(render("new"), { source: undefined, checking: false });
  await new Promise(setImmediate);
  assert.deepEqual(render("new"), { source: undefined, checking: true });
  assert.deepEqual(probes, ["new"]);
});

test("画像切替後に旧URLのディスク照会が完了してもサイズ確認を開始しない", async () => {
  const probes = [];
  const fixture = createImageFixture("previous", false, false, "android", {
    check: async (url) => url === "next",
    probe: (url) => probes.push(url),
  });
  const imageSizePolicy = { maximumBytes: 100, allowUnknownSize: false };
  fixture.renderContainer({ imageSizePolicy });
  fixture.renderContainer({ imageSizePolicy, url: "next" });
  await new Promise(setImmediate);
  assert.deepEqual(probes, []);
  assert.equal(fixture.renderContainer({ imageSizePolicy, url: "next" }).props.children[0].props.source, "next");
});

test("Imgurの403・404・410・503は初回エラーで終了して読み込み枠を解放する", () => {
  for (const error of ["HTTP 403", "HttpException(Not Found, status code: 404)", "HTTP 410", "Response code: 503"]) {
    const url = "https://i.imgur.com/removed.jpg";
    const fixture = createImageFixture(url);
    fixture.render().props.onError({ error });
    assert.equal(fixture.render(), undefined);
    assert.deepEqual(fixture.failures, [url]);
    assert.deepEqual(fixture.settled, [url]);
  }
});

test("サイズ確認で削除済みと判明したら本体を取得せず確認表示も閉じる", async () => {
  const url = "https://example.test/missing.png";
  const fixture = createImageFixture(url, false, true, "android", {
    known: () => false,
    check: async () => false,
    probe: async () => {
      throw { status: 410 };
    },
  });
  const render = () => fixture.renderContainer({ imageSizePolicy: { maximumBytes: 100, allowUnknownSize: true } });
  render();
  await new Promise(setImmediate);
  const children = render().props.children;
  assert.equal(
    children.some((node) => node?.type === "Image" || node?.props.children?.props?.children === "画像サイズを確認中…"),
    false,
  );
  assert.deepEqual(fixture.manualOnly, [url]);
  assert.deepEqual(fixture.settled, [url]);
});

test("YouTubeの代替画像と404は動画の失敗を表示し、表示通知で成功に戻さない", () => {
  const url = "https://i.ytimg.com/vi/TestPrivate/hqdefault.jpg";
  for (const httpError of [true, false]) {
    const fixture = createImageFixture(url);
    let missing = 0;
    const videoPoster = {
      badge: { type: "VideoBadge" },
      isPlaceholder: isYouTubePlaceholder,
      onMissing: () => missing++,
    };
    const render = () => fixture.renderContainer({ videoPoster }).props.children;
    const image = render()[0];
    image.props.onDisplay();
    assert.deepEqual(fixture.settled, []);
    if (httpError) image.props.onError({ error: "HTTP 404" });
    else image.props.onLoad({ source: { width: 120, height: 90 } });
    assert.equal(missing, httpError ? 0 : 1);
    image.props.onDisplay();
    assert.deepEqual(fixture.manualOnly, [url]);
    assert.deepEqual(fixture.settled, [url]);
    const children = render();
    assert.equal(children.includes(videoPoster.badge), false);
    assert.equal(children.find((child) => child?.type === "MediaPreviewError")?.props.video, true);
  }
});

test("YouTubeの通常のサムネイルと一般の120×90画像は成功扱いにする", () => {
  for (const youtube of [true, false]) {
    const url = youtube ? "https://i.ytimg.com/vi/TestVisible/hqdefault.jpg" : "https://example.test/image.jpg";
    const fixture = createImageFixture(url);
    const videoPoster = youtube ? { badge: { type: "VideoBadge" }, isPlaceholder: isYouTubePlaceholder } : undefined;
    const render = () => fixture.renderContainer({ videoPoster }).props.children;
    render()[0].props.onLoad({ source: youtube ? { width: 480, height: 360 } : { width: 120, height: 90 } });
    assert.deepEqual(fixture.failures, []);
    assert.deepEqual(fixture.settled, [url]);
    if (youtube) assert.ok(render().includes(videoPoster.badge));
  }
});

test("一覧で未保存を確認した画像はディスク再照会を省き、容量上限の確認は行う", async () => {
  const calls = [];
  const fixture = createImageFixture("new", false, true, "android", {
    check: async () => calls.push("disk"),
    probe: async () => {
      calls.push("probe");
      return { allowed: false, reason: "too-large", byteLength: 200 };
    },
  });
  const options = { previewCacheChecked: true, imageSizePolicy: { maximumBytes: 100, allowUnknownSize: false } };
  fixture.renderContainer(options);
  await new Promise(setImmediate);
  assert.deepEqual(calls, ["probe"]);
  assert.deepEqual(fixture.settled, ["new"]);
  assert.ok(!fixture.renderContainer(options).props.children.some((child) => child?.type === "Image"));
});
