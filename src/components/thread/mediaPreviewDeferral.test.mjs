import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { shouldStopMediaAutoRetry } from "../../functions/media/mediaHttpFailure.ts";
import { MediaPreviewLoadQueue } from "../../functions/media/mediaPreviewLoadQueue.ts";
import { classifyMediaUrl } from "../../functions/media/mediaUrl.ts";
import { getPosterHeight, isYouTubeThumbnailUrl } from "../../functions/media/thumbnailFit.ts";
import { MediaPreviewPriorities } from "../media/MediaPreviewPriorityContext.ts";

/** 実際のプレビュー部品を実行し、Native画像・動画の入口を識別可能な要素へ置き換える。 */
function createRenderer(component = "MediaPreview", overrides = {}) {
  const sourceUrl =
    component === "MediaThumbnailList" ? "./MediaThumbnailList.tsx" : "../media/MediaThumbnailPreview.tsx";
  const ast = ts.createSourceFile(
    "media.tsx",
    readFileSync(new URL(sourceUrl, import.meta.url), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  let initializer;
  const helpers = [];
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === component) initializer = node.initializer;
    if (
      ts.isFunctionDeclaration(node) &&
      ["canShowScrollingThumbnails", "useThumbnailCachePolicy"].includes(node.name?.text)
    )
      helpers.push(node.getText(ast));
    if (ts.isFunctionDeclaration(node) && node.name?.text === component) initializer = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(initializer);
  const slots = [];
  let cursor = 0;
  let effects = [];
  const code = ts.transpileModule(`${helpers.join("\n")}\n(${initializer.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const render = vm.runInNewContext(code, {
    useContext: () => null,
    useSyncExternalStore: (_, read) => read(),
    skipSubscription: () => () => {},
    alwaysReady: () => false,
    MediaPreviewPriorityContext: {},
    setTimeout,
    clearTimeout,
    memo: (fn) => fn,
    useCallback: (fn) => fn,
    useRef: (current) => (slots[cursor++] ??= { current }),
    useLayoutEffect: (effect) => effects.push(effect),
    useState: (initial) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial();
      return [
        slots[index],
        (value) => {
          slots[index] = value;
        },
      ];
    },
    React: { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) },
    View: "View",
    Platform: { OS: "android" },
    Text: "Text",
    styles: {},
    AdaptiveCachedMediaThumbnail: "ImagePreview",
    VideoThumbnailPreview: "VideoPreview",
    VideoBadge: "VideoBadge",
    ImgurAlbumPreview: "AlbumPreview",
    FailedMediaPreview: "FailedPreview",
    InteractiveMediaThumbnailList: "InteractiveList",
    ScrollingThumbnails: "Scrolling",
    hasMediaPreviewFailure: () => false,
    getRefreshedVideoUrl: (url) => url,
    getPosterHeight,
    isYouTubeThumbnailUrl: () => false,
    ...overrides,
  });
  return (props, commit = true) => {
    cursor = 0;
    effects = [];
    const tree = render(typeof props === "string" ? props : { width: 120, height: 80, refreshVersion: 0, ...props });
    if (commit) for (const effect of effects) effect();
    return tree;
  };
}

function containsPreview(node) {
  if (Array.isArray(node)) return node.some(containsPreview);
  if (!node?.props) return false;
  return ["ImagePreview", "VideoPreview", "AlbumPreview"].includes(node.type) || containsPreview(node.props.children);
}

test("生成待ちを指定した場合は新規プレビューを始めず、表示中のプレビューは維持する", () => {
  for (const media of [
    { type: "image", previewType: "image", url: "image", previewUrl: "image" },
    { type: "video", previewType: "video", url: "video", previewUrl: "video" },
    { type: "image", previewType: "image", previewResolver: "imgurAlbum", url: "album", previewUrl: "album" },
  ]) {
    const render = createRenderer();
    assert.equal(containsPreview(render({ media, deferStartingPreview: true })), false);
    assert.equal(containsPreview(render({ media, deferStartingPreview: false })), true);
    assert.equal(containsPreview(render({ media, deferStartingPreview: true })), true);
    assert.equal(containsPreview(render({ media, loadPreview: false })), false);
    assert.equal(
      containsPreview(render({ media, deferStartingPreview: true })),
      false,
      "縦範囲から外して解放した画像を再デコードしない",
    );
    assert.equal(containsPreview(render({ media, deferStartingPreview: false })), true);
  }
});

test("レス一覧のサムネイル入口から高速移動中の待機状態を実際のプレビュー一覧へ届ける", () => {
  const render = createRenderer("MediaThumbnailList");
  const mediaLinks = [{ type: "image", previewType: "image", url: "image", previewUrl: "image" }];
  for (const deferStartingPreviews of [true, false]) {
    const tree = render({ mediaLinks, deferStartingPreviews });
    assert.equal(tree.type, "InteractiveList");
    assert.equal(tree.props.deferStartingPreviews, deferStartingPreviews);
    assert.equal(tree.props.mediaLinks, mediaLinks);
  }
  assert.equal(render({ mediaLinks: [], deferStartingPreviews: true }), null);
});

test("未commitのプレビューは開始済みとして扱わず、次の高速移動では待たせる", () => {
  const render = createRenderer();
  const media = { type: "image", previewType: "image", url: "image", previewUrl: "image" };
  render({ media, deferStartingPreview: false }, false);
  assert.equal(containsPreview(render({ media, deferStartingPreview: true })), false);
});

test("キャッシュ確認中と取得待ちの可視変更を再描画なしで反映し、購読解除後は通知しない", async () => {
  const priorities = new MediaPreviewPriorities();
  const queue = new MediaPreviewLoadQueue(1);
  const active = queue.request(() => {});
  const started = [];
  const notifications = [];
  const unsubscribe = priorities.subscribe(3, (visible) => notifications.push(visible));
  const cleanups = [];
  const mount = (index) => {
    const render = createRenderer("useMediaPreviewLoadPermit", {
      MediaPreviewPriorityContext: {},
      useContext: () => ({ priorities, index }),
      useLayoutEffect: (effect) => cleanups.push(effect()),
      useEffect: (effect) => cleanups.push(effect()),
      hasMediaPreviewCache: () => false,
      checkMediaPreviewCache: async () => false,
      mediaPreviewLoadQueue: queue,
      useState: () => [null, ({ url }) => started.push(url)],
    });
    render(String(index));
  };
  mount(1);
  mount(3);
  mount(5);
  priorities.update({ start: 3, end: 4 });
  await Promise.resolve();
  priorities.update({ start: 2, end: 4 });
  unsubscribe();
  priorities.update({ start: 5, end: 6 });
  await Promise.resolve();
  active.finish();
  assert.deepEqual(started, ["5"]);
  assert.deepEqual(notifications, [false, true]);
  for (const cleanup of cleanups) cleanup();
});

test("Androidの通常一覧と高速通過中はメモリキャッシュを省き、減速しても表示中の方針は変えない", () => {
  for (const OS of ["android", "ios", "web"]) {
    const options = {
      Platform: { OS },
      nativeAdaptiveThumbnailFit: "adaptive",
      isAnimatedImageUrl: () => false,
      useMediaPreviewCacheReady: () => true,
      getMediaPreviewImageSource: (url) => url,
      loadedImageDimensionsCache: new Map(),
      CachedMediaImage: "CachedMediaImage",
      Image: "Image",
    };
    for (const component of ["LoadingMediaThumbnail", "CachedThumbnail"]) {
      const props = { url: "image.jpg" };
      const priorities = new MediaPreviewPriorities();
      const settings = { ...options, useContext: () => ({ priorities }) };
      const render = createRenderer(component, settings);
      const policy = OS === "android" ? "disk" : "memory-disk";
      assert.equal(render(props).props.cachePolicy, policy);
      priorities.navigation = true;
      assert.equal(render(props).props.cachePolicy, policy);
      priorities.setDeferred(true);
      const passing = createRenderer(component, settings);
      assert.equal(passing(props).props.cachePolicy, policy);
      priorities.setDeferred(false);
      assert.equal(passing(props).props.cachePolicy, policy);
      assert.equal(createRenderer(component, settings)(props).props.cachePolicy, "memory-disk");
      assert.equal(createRenderer(component, options)(props).props.cachePolicy, "memory-disk");
    }
  }
});

test("再表示する静止画は成功を一度だけ通知し、失敗時は通常の取得処理へ戻す", () => {
  const notified = [];
  const options = {
    useMediaPreviewCacheReady: () => true,
    nativeAdaptiveThumbnailFit: "adaptive",
    shouldStopMediaAutoRetry,
    isAnimatedImageUrl: () => false,
    getMediaPreviewImageSource: (url) => ({ uri: url }),
    rememberMediaPreviewCache: (url) => notified.push(url),
    forgetMediaPreviewFailure: () => {},
    Image: "Image",
    LoadingMediaThumbnail: "Loading",
  };
  const render = createRenderer("CachedThumbnail", options);
  const props = { url: "cached.png", onReady: () => notified.push("ready") };
  const image = render(props);
  assert.equal(image.type, "Image");
  image.props.onLoad();
  image.props.onDisplay();
  assert.deepEqual(notified, ["cached.png", "ready"]);
  image.props.onError();
  assert.equal(render(props).type, "Loading");
  const failed = createRenderer("CachedThumbnail", options)(props);
  failed.props.onError();
  failed.props.onDisplay();
  assert.deepEqual(notified, ["cached.png", "ready"], "失敗後の遅延通知を受け付けない");
  for (const disabled of [
    { useMediaPreviewCacheReady: () => false },
    { nativeAdaptiveThumbnailFit: undefined },
    { isAnimatedImageUrl: () => true },
  ]) {
    assert.equal(createRenderer("CachedThumbnail", { ...options, ...disabled })(props).type, "Loading");
  }
});

test("ディスクにだけ保存済みの画像も取得枠を使わずAndroidの静止画表示へ渡す", async () => {
  const render = createRenderer("useMediaPreviewLoadPermit", {
    useEffect: (run) => run(),
    hasMediaPreviewCache: () => false,
    checkMediaPreviewCache: async () => true,
    mediaPreviewLoadQueue: { request: assert.fail },
  });
  assert.equal(render("cached.png").permitted, false);
  await Promise.resolve();
  const permit = render("cached.png");
  assert.equal(permit.permitted, true);
  assert.equal(permit.cached, true);
  assert.equal(render("other.png").permitted, false);
});

test("先読み範囲を離れた画像列は解放し、高速通過中も通常画像の列は待たせない", () => {
  const priorities = new MediaPreviewPriorities();
  const cell = { active: false, priorities };
  const render = createRenderer("MediaThumbnailList", { useContext: () => cell });
  const mediaLinks = [{ url: "image" }];
  assert.equal(render({ mediaLinks }).props.releasePreviews, true);
  cell.active = true;
  priorities.setDeferred(true);
  const active = render({ mediaLinks }).props;
  assert.ok(!active.releasePreviews);
  assert.ok(!active.deferStartingPreviews);
  const mixed = { mediaLinks: [...mediaLinks, { previewType: "video" }] };
  assert.equal(render(mixed).props.deferStartingPreviews, true);
  priorities.setDeferred(false);
  assert.ok(!render(mixed).props.deferStartingPreviews);
});

test("つまみで新規に入ったキャッシュ画像だけ操作準備を遅らせ、減速後は再加速しても維持する", () => {
  const priorities = new MediaPreviewPriorities();
  priorities.navigation = true;
  priorities.setDeferred(true);
  const listeners = [];
  const release = priorities.subscribeDeferral(() => listeners.push(priorities.isDeferred()));
  const create = () =>
    createRenderer("MediaThumbnailList", {
      useContext: () => ({ active: true, priorities }),
      hasMediaPreviewCache: (url) => url === "cached",
    });
  const media = { type: "image", previewType: "image", previewUrl: "cached" };
  const props = { settings: { mosaicEnabled: true, negativeThreshold: 1 }, warningCount: 0, mediaLinks: [media] };
  const render = create();
  assert.equal(render(props).type, "Scrolling");
  for (const override of [
    { warningCount: 1 },
    { settings: { hideGore: true } },
    { settings: { hideAdult: true } },
    { deferPreviews: true },
    { releasePreviews: true },
    { suspendPreviews: true },
    { mediaLinks: [{ ...media, previewUrl: "cold" }] },
    { mediaLinks: [{ ...media, previewResolver: "imgurAlbum" }] },
  ])
    assert.equal(create()({ ...props, ...override }).type, "InteractiveList");
  priorities.navigation = false;
  assert.equal(create()(props).type, "InteractiveList");
  priorities.setDeferred(false);
  assert.equal(render(props).type, "InteractiveList");
  release();
  priorities.navigation = true;
  priorities.setDeferred(true);
  assert.equal(render(props).type, "InteractiveList");
  assert.deepEqual(listeners, [false]);
});

test("Androidの先読みで通過した画像はディスク照会せず、画面内への移動で待ち時間を解除する", async () => {
  const priorities = new MediaPreviewPriorities();
  const pending = new Set();
  const checks = [];
  const permits = [];
  const mount = (index) => {
    const cleanups = [];
    const render = createRenderer("useMediaPreviewLoadPermit", {
      useContext: () => ({ priorities, index }),
      useLayoutEffect: (effect) => cleanups.push(effect()),
      useEffect: (effect) => cleanups.push(effect()),
      hasMediaPreviewCache: () => false,
      checkMediaPreviewCache: async (url) => {
        checks.push(url);
        return true;
      },
      setTimeout: (run) => {
        pending.add(run);
        return run;
      },
      clearTimeout: (run) => pending.delete(run),
      useState: () => [null, ({ url }) => permits.push(url)],
    });
    render(String(index));
    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  };
  const cancel = mount(0);
  mount(1);
  mount(2);
  cancel();
  assert.deepEqual(checks, []);
  priorities.update({ start: 1, end: 1 });
  assert.deepEqual(checks, ["1"]);
  assert.equal(pending.size, 1);
  for (const run of pending) run();
  await Promise.resolve();
  assert.deepEqual(permits, ["1", "2"]);
});

test("旧画像の遅れた完了通知で次の画像の読み込み枠を解放しない", async () => {
  const finished = [];
  let cleanup;
  let previous;
  let index = 0;
  const render = createRenderer("useMediaPreviewLoadPermit", {
    useEffect(run, [url]) {
      if (previous === url) return;
      cleanup?.();
      previous = url;
      cleanup = run();
    },
    hasMediaPreviewCache: () => false,
    checkMediaPreviewCache: async () => false,
    mediaPreviewLoadQueue: {
      request(start) {
        const id = ++index;
        start();
        return { cancel() {}, setPriority() {}, finish: () => finished.push(id) };
      },
    },
  });
  render("a.png");
  await Promise.resolve();
  const first = render("a.png");
  render("b.png");
  await Promise.resolve();
  const second = render("b.png");
  first.settle();
  assert.deepEqual(finished, []);
  second.settle();
  second.settle();
  assert.deepEqual(finished, [2]);
  cleanup();
});

test("高解像度版がなければ通常版へ一度だけ戻り、再マウントでも維持する", () => {
  const missing = new Set();
  const media = { type: "video", previewType: "image", url: "video", previewUrl: "hq", youtubePoster: "wide" };
  const props = { media, sizedUrl: "sd" };
  const options = {
    isYouTubeThumbnailUrl: () => true,
    isMissingThumbnail: (url) => missing.has(url),
    rememberMissingThumbnail: (url) => missing.add(url),
  };
  const render = createRenderer("MediaPreview", options);
  const preferred = render(props);
  assert.equal(preferred.props.url, "sd");
  assert.equal(render({ ...props, onlyCached: true }).props.onMissing, undefined);
  preferred.props.onMissing();
  assert.equal(render(props).props.url, "hq");
  assert.equal(render(props).props.onMissing, undefined);
  assert.equal(createRenderer("MediaPreview", options)(props).props.url, "hq");
});

test("確認済みの画像は待機処理を作らず、未確認の画像は表示中に再マウントしない", () => {
  const known = new Set(["cached"]);
  const options = {
    hasMediaPreviewCache: (url) => known.has(url),
    CachedThumbnail: "Cached",
    PendingMediaThumbnail: "Pending",
  };
  const render = createRenderer("AdaptiveCachedMediaThumbnail", options);
  assert.equal(render({ url: "cached" }).type, "Cached");
  assert.equal(render({ url: "new" }).type, "Pending");
  known.add("new");
  assert.equal(render({ url: "new" }).type, "Pending");
  assert.equal(createRenderer("AdaptiveCachedMediaThumbnail", options)({ url: "new" }).type, "Cached");
  for (const cached of [true, false]) {
    const pending = createRenderer("PendingMediaThumbnail", {
      useMediaPreviewLoadPermit: () => ({ permitted: true, cached }),
      CachedThumbnail: "Cached",
      LoadingMediaThumbnail: "Loading",
    });
    assert.equal(pending({ url: "new" }).type, cached ? "Cached" : "Loading");
  }
});

test("YouTubeは画質にかかわらず16:9全体を中央に表示し、ショートは従来の枠を使う", () => {
  const previewUrl = "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg";
  const preview = createRenderer("MediaPreview", {
    isYouTubeThumbnailUrl,
    isMissingThumbnail: () => false,
  });
  const load = createRenderer("LoadingMediaThumbnail", {
    loadedImageDimensionsCache: new Map(),
    nativeAdaptiveThumbnailFit: "adaptive",
    CachedMediaImage: "Image",
    isYouTubePlaceholder: () => false,
    PixelRatio: { get: () => 2 },
    canDownscaleYouTubePoster: () => true,
    isAnimatedImageUrl: () => false,
  });
  for (const width of [120, 200, 320]) {
    const height = width * 0.65;
    for (const path of ["watch?v=abcdefghijk", "shorts/abcdefghijk?feature=share", "live/abcdefghijk"]) {
      const media = classifyMediaUrl(`https://www.youtube.com/${path}`);
      for (const name of ["mqdefault", "hqdefault", "sddefault", "maxresdefault"]) {
        const sizedUrl = previewUrl.replace("hqdefault", name);
        const image = load(preview({ media, width, height, sizedUrl }).props).props;
        assert.equal(image.contentFit, "cover");
        assert.equal(image.url, sizedUrl);
        const layout = Object.assign({ height, top: 0 }, ...image.imageStyle.filter(Boolean));
        assert.equal(layout.height, path.startsWith("shorts/") ? height : (width * 9) / 16);
        assert.equal(layout.top + layout.height / 2, height / 2);
      }
    }
  }
});
