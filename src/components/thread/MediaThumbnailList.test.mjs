/** 実際のサムネイル押下からビューアーへ渡る一覧と、取得保留の境界を検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as contrastColors from "../../constants/contrastColors.ts";
import * as mediaHttpFailure from "../../functions/media/mediaHttpFailure.ts";
import * as mediaThumbnailLayout from "../../functions/media/mediaThumbnailLayout.ts";
import { classifyMediaUrl, countNegativeMediaWarnings } from "../../functions/media/mediaUrl.ts";
import * as thumbnailFit from "../../functions/media/thumbnailFit.ts";
import { PreviewReveals, ThreadPreviewRequests } from "../media/ThreadPreviewRequests.ts";

const image = (url) => ({ url, previewUrl: url, type: "image", previewType: "image", openInApp: true });
const album = { ...image("album"), openInApp: false, previewResolver: "imgurAlbum" };

/** カードから渡されたプレビュー条件を要素として観測する。 */
function MediaPreview() {}

/** 外部Hook・端末Viewだけを置換し、サムネイルのイベント処理をそのまま実行する。 */
function fixture(props, refreshHook, requests = null) {
  const url = new URL("./MediaThumbnailList.tsx", import.meta.url);
  const source = ts.createSourceFile(
    url.pathname,
    readFileSync(url, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const dependencies = {};
  for (const node of source.statements.filter(ts.isImportDeclaration)) {
    dependencies[node.moduleSpecifier.text] = Object.fromEntries(
      (node.importClause?.namedBindings?.elements ?? []).map((entry) => [entry.name.text, entry.name.text]),
    );
  }
  let opened;
  const videoCacheChecks = [];
  let stopped = false;
  const hooks = [];
  const createdGestures = [];
  let hookIndex = 0;
  let updates = 0;
  const jsx = (type, props) => ({ type, props });
  const createGesture = (kind) => {
    createdGestures.push(kind);
    const gesture = { kind };
    for (const method of [
      "maxPointers",
      "activeOffsetX",
      "failOffsetY",
      "shouldCancelWhenOutside",
      "cancelsTouchesInView",
      "runOnJS",
      "onStart",
      "onTouchesDown",
      "onTouchesMove",
      "onFinalize",
    ]) {
      gesture[method] = () => gesture;
    }
    return gesture;
  };
  Object.assign(dependencies, {
    "@/components/media/ThreadPreviewRequests": {
      PreviewReveals,
      ThreadPreviewRequestsContext: "ThreadPreviewRequestsContext",
    },
    "@/constants/contrastColors": contrastColors,
    "@/functions/media/thumbnailFit": thumbnailFit,
    react: {
      useSyncExternalStore: (_, read) => read(),
      memo: (component) => component,
      useMemo(fn, deps) {
        const index = hookIndex++;
        const previous = hooks[index];
        if (!previous || !deps?.every((dep, i) => Object.is(dep, previous.deps[i]))) {
          hooks[index] = { deps, value: fn() };
        }
        return hooks[index].value;
      },
      useCallback: (fn) => fn,
      useContext: (key) => {
        if (key === "IgnoreHistorySwipeContext") return props.ignoreHistorySwipe;
        if (key === "ThreadPreviewRequestsContext") return requests;
        if (key === "priority" && props.cacheDrawing) {
          return { active: true, priorities: { navigation: false }, cacheDrawing: true };
        }
        return null;
      },
      useEffect: () => {},
      useLayoutEffect: () => {},
      useRef: (current) => (hooks[hookIndex++] ??= { current }),
      useState(initial) {
        const index = hookIndex++;
        if (!(index in hooks)) hooks[index] = typeof initial === "function" ? initial() : initial;
        return [
          hooks[index],
          (value) => {
            updates++;
            hooks[index] = typeof value === "function" ? value(hooks[index]) : value;
          },
        ];
      },
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native-gesture-handler": {
      GestureDetector: "GestureDetector",
      Gesture: {
        Native: () => createGesture("native"),
        Pan: () => createGesture("pan"),
        Simultaneous: (...gestures) => ({ kind: "simultaneous", gestures }),
      },
    },
    "@/components/common/useWindowDimensions": {
      useWindowDimensions: () => ({ width: props.windowWidth ?? 400, scale: props.scale ?? 2.625 }),
    },
    "react-native": {
      ...dependencies["react-native"],
      Platform: { OS: "android" },
      View: "View",
      ScrollView: "ScrollView",
      StyleSheet: { create: (styles) => styles },
    },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
    "@/functions/media/mediaSettings": { getThumbnailWidth: () => 120, getMediaImageSizePolicy: () => ({}) },
    "@/functions/media/mediaPreviewFailureMemory": {
      hasMediaPreviewFailure: (url) => props.failures?.has(url) ?? false,
    },
    "@/functions/media/mediaRequestUrl": { getMediaRequestUrl: (url) => url },
    "@/functions/media/videoThumbnailMemory": {
      hasVideoThumbnailCache: (url) => {
        videoCacheChecks.push(url);
        return props.videoCached?.has(url) ?? false;
      },
    },
    "@/functions/media/mediaThumbnailLayout": mediaThumbnailLayout,
    "@/functions/media/mediaViewerActivity": { useMediaViewerActive: () => false },
    "@/components/media/MediaPreviewCacheProvider": { useCachedMediaPreviewUrls: () => props.cached ?? new Set() },
    "@/components/media/MediaPreviewPriorityContext": { MediaPreviewPriorityContext: "priority" },
    "@/components/media/MediaPreviewPressable": { MediaPreviewPressable: "Pressable" },
    "@/components/media/MediaThumbnailPreview": { MediaPreview, FailedMediaPreview: "FailedMediaPreview" },
    "@/components/media/useMediaBatchDownload": { useMediaBatchDownload: () => ({}) },
    "@/components/media/useMediaThumbnailRefresh": {
      useMediaThumbnailRefresh: refreshHook ?? (() => ({ refreshByUrl: new Map(), requestPreview() {} })),
    },
    "@/components/media/useMediaViewerSelection": {
      useMediaViewerSelection: () => ({
        selection: null,
        open: (mediaItems, initialIndex) => {
          opened = { mediaItems, initialIndex };
        },
        close: () => {},
      }),
    },
  });
  const { ResponseLongPressSurface } = loadTypeScriptModule(
    new URL("./ResponseLongPressSurface.tsx", import.meta.url),
    {
      ...dependencies,
      "./ThreadInteractionTimingContext": { useThreadActionLongPressDelay: () => 380 },
      "./ThreadCompetingGestureContext": {
        useLongPressGesturePreemption: () => ({
          beginPreemption() {},
          cancelPreemption() {},
          commitPreemption() {},
        }),
      },
    },
  );
  dependencies["./ResponseLongPressSurface"] = { ResponseLongPressSurface };
  const { MediaThumbnailList: renderList } = loadTypeScriptModule(url, dependencies);
  const element = renderList({ settings: { mosaicEnabled: false }, warningCount: 0, ...props });
  // 親と画像列は別コンポーネントなのでHookの状態を分ける。
  hooks.length = 0;
  const nodes = [];
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node?.props) return;
    nodes.push(node);
    walk(node.props.children);
  };
  /** 同じレスのHookを保持したまま、横移動後のカードを読み直す。 */
  const render = (changes = {}) => {
    hookIndex = 0;
    nodes.length = 0;
    walk(element.type({ ...element.props, ...changes }));
  };
  render();
  return {
    render,
    videoCacheChecks,
    blankTargets() {
      return nodes.filter((node) => node.type === ResponseLongPressSurface).map((node) => node.type(node.props).props);
    },
    rowTexture() {
      const row = nodes.find((node) => node.type?.name === "MediaGestureScrollView");
      return row.type(row.props).props.children.props.renderToHardwareTextureAndroid;
    },
    cardContainer() {
      const row = nodes.find((node) => node.type?.name === "MediaGestureScrollView");
      return row.type(row.props).props.children.type;
    },
    gestures() {
      const row = nodes.find((node) => node.type?.name === "MediaGestureScrollView");
      createdGestures.length = 0;
      const { gesture } = row.type(row.props).props;
      if (!gesture) return { created: [...createdGestures], applied: [] };
      return { created: [...createdGestures], applied: gesture.gestures?.map((item) => item.kind) ?? [gesture.kind] };
    },
    mountedCards() {
      return nodes.filter((node) => node.type === "Pressable" && node.props.delayLongPress === 450).length;
    },
    activePreviews() {
      return nodes.filter((node) => node.type?.name === "MediaPreview" && node.props.loadPreview);
    },
    scrollTo(x, begin = false) {
      const row = nodes.find((node) => node.type?.name === "MediaGestureScrollView");
      const before = updates;
      const event = { nativeEvent: { contentOffset: { x } } };
      if (begin) row.props.onScrollBeginDrag?.(event);
      else row.props.onScroll(event);
      if (before !== updates) render();
      return updates - before;
    },
    resize(width) {
      const row = nodes.find((node) => node.type?.name === "MediaGestureScrollView");
      const before = updates;
      row.props.onLayout({ nativeEvent: { layout: { width } } });
      if (before !== updates) render();
      return updates - before;
    },
    card(index) {
      return nodes.filter((node) => node.type === "Pressable" && node.props.delayLongPress === 450)[index].props;
    },
    press(index) {
      const cards = nodes.filter((node) => node.type === "Pressable" && node.props.delayLongPress === 450);
      cards[index].props.onPress({
        stopPropagation: () => {
          stopped = true;
        },
      });
      assert.equal(stopped, true);
      return opened;
    },
  };
}

test("高速通過でも通常画像は読み込み、同じ列の動画生成とアルバム解決だけを待つ", () => {
  const video = { ...image("video"), type: "video", previewType: "video" };
  const f = fixture({ mediaLinks: [image("first"), album, video], deferStartingPreviews: true });
  assert.deepEqual(
    f.activePreviews().map((node) => node.props.deferStartingPreview),
    [false, true, true],
  );
  f.render({ deferStartingPreviews: false });
  assert.deepEqual(
    f.activePreviews().map((node) => node.props.deferStartingPreview),
    [false, false, false],
  );
});

test("通常画像もアルバムも同じレスの一覧を同じ入口へ渡す", () => {
  const mediaLinks = [image("first"), album, image("last")];
  for (const index of [0, 1, 2]) {
    const opened = fixture({ mediaLinks }).press(index);
    assert.deepEqual(Array.from(opened.mediaItems), mediaLinks);
    assert.equal(opened.initialIndex, index);
  }
});

test("サムネイルの横送りと曲げ操作は、有効なジェスチャーだけを登録する", () => {
  const first = image("first");
  const second = image("second");
  for (const [mediaLinks, enabled, expected] of [
    [[first], false, ["native"]],
    [[first, second], false, ["native", "pan"]],
    [[first], true, ["native", "pan"]],
    [[first, second], true, ["native", "pan", "pan"]],
  ]) {
    const gestures = fixture({ mediaLinks, gestureTouchHandlers: { enabled } }).gestures();
    assert.deepEqual(gestures.created, expected);
    assert.deepEqual(Array.from(gestures.applied), expected);
  }
});

test("横スクロールに合わせ、20枚のレスでは現在位置周辺だけの画像Viewを有効にする", () => {
  const mediaLinks = Array.from({ length: 20 }, (_, index) => image(String(index)));
  const preview = fixture({ mediaLinks });
  const active = () => preview.activePreviews().map((node) => node.props.media.url);
  assert.deepEqual(active(), ["0", "1", "2", "3", "4"]);
  assert.equal(preview.mountedCards(), 6);
  preview.scrollTo(1_300);
  assert.deepEqual(active(), ["9", "10", "11", "12", "13", "14", "15"]);
  preview.scrollTo(0);
  assert.deepEqual(active(), ["0", "1", "2", "3", "4", "5"]);
  preview.scrollTo(2_190);
  assert.equal(preview.press(4).initialIndex, 18);
});

test("横送りで先頭カードを破棄して戻っても同じ列の手動解除を保持する", () => {
  const mediaLinks = Array.from({ length: 20 }, (_, index) => image(String(index)));
  const row = fixture({ mediaLinks, settings: { hideAdult: true } });
  const { reveals } = row.activePreviews()[0].props;
  reveals.set("0", { url: "0", reason: "アダルト画像の可能性", version: 0 });
  row.scrollTo(1300);
  assert.ok(!row.activePreviews().some((node) => node.props.media.url === "0"));
  row.scrollTo(0);
  assert.equal(row.activePreviews()[0].props.reveals, reveals);
  row.render({ mediaLinks: [...mediaLinks] });
  assert.equal(row.activePreviews()[0].props.reveals.get("0"), undefined);
});

test("同じスレッドの本文とポップアップだけで手動解除を共有する", () => {
  const requests = new ThreadPreviewRequests();
  const row = (store) =>
    fixture({ mediaLinks: [image("a")], settings: { hideGore: true } }, undefined, store).activePreviews()[0].props;
  const body = row(requests);
  const reveal = { url: "a", reason: "グロ画像の可能性", version: 0 };
  body.reveals.set("a", reveal);
  const popup = row(requests);
  assert.equal(popup.reveals.get("a"), reveal);
  assert.notEqual(body.allowedImages, popup.allowedImages);
  assert.equal(row(new ThreadPreviewRequests()).reveals.get("a"), undefined);
  assert.equal(requests.observe([{ url: "a" }]).snapshot().size, 0);
});

test("同じURLを2回貼った場合も押された位置を渡す", () => {
  const repeated = image("same");
  assert.equal(fixture({ mediaLinks: [repeated, album, repeated] }).press(2).initialIndex, 2);
});

test("注意画像の未公開アルバムをビューアー経由で取得しない", () => {
  const mediaLinks = [album, image("visible")];
  const props = {
    mediaLinks,
    settings: { mosaicEnabled: true, negativeThreshold: 1 },
    warningCount: 1,
    revealedWarningMediaUrls: new Set(["visible"]),
  };
  assert.equal(fixture(props).press(0), undefined);
  const opened = fixture(props).press(1);
  assert.deepEqual(Array.from(opened.mediaItems), [mediaLinks[1]]);
  assert.equal(opened.initialIndex, 0);
});

for (const [initialWarnings, negativeThreshold] of [
  [0, 1],
  [1, 1],
  [2, 1],
  [1, 2],
]) {
  test(`注意報告${initialWarnings}件・しきい値${negativeThreshold}でタップした画像は「グロ」のレス追加後も隠さない`, () => {
    const mediaLinks = [image("opened"), image("untouched")];
    const revealedWarningMediaUrls = new Set();
    const reports = Array.from({ length: initialWarnings }, (_, index) => ({
      index: index + 2,
      body: ">>1 グロ",
      negativeWarningTargets: [1],
    }));
    const props = {
      mediaLinks,
      settings: { mosaicEnabled: true, negativeThreshold },
      warningCount: countNegativeMediaWarnings(reports).get(1) ?? 0,
      revealedWarningMediaUrls,
      onRevealWarningMedia: (url) => revealedWarningMediaUrls.add(url),
    };
    fixture(props).press(0);
    reports.push({ index: reports.length + 2, body: ">>1 グロ", negativeWarningTargets: [1] });
    // DAT更新でセルとメディア一覧が作り直されても、共有した解除状態を使う。
    const updated = fixture({
      ...props,
      mediaLinks: mediaLinks.map((media) => ({ ...media })),
      warningCount: countNegativeMediaWarnings(reports).get(1),
    });
    assert.equal(updated.card(0).accessibilityLabel, "imageを開く");
    assert.match(updated.card(1).accessibilityLabel, /注意報告/);
    assert.deepEqual(Array.from(updated.press(0).mediaItems), [mediaLinks[0]]);
  });
}

test("携帯回線で取得を保留したアルバムを次画像の準備で先読みしない", () => {
  const mediaLinks = [album, image("cached")];
  const props = { mediaLinks, deferPreviews: true, cached: new Set(["cached"]) };
  assert.equal(fixture(props).press(0), undefined);
  assert.deepEqual(Array.from(fixture(props).press(1).mediaItems), [mediaLinks[1]]);
});

const video = { ...image("https://media.example/movie.mp4"), type: "video", previewType: "video" };

test("取得保留が無効な動画は描画・ビューアー表示のための同期ディスク照会を行わない", () => {
  const f = fixture({ mediaLinks: [video], deferPreviews: false });
  assert.deepEqual(f.videoCacheChecks, []);
  assert.deepEqual(Array.from(f.press(0).mediaItems), [video]);
  assert.deepEqual(f.videoCacheChecks, []);
});

test("取得保留が有効なら動画キャッシュを照会し、保存済み動画だけを直ちに開く", () => {
  const cached = fixture({ mediaLinks: [video], deferPreviews: true, videoCached: new Set([video.previewUrl]) });
  assert.deepEqual(cached.videoCacheChecks, [video.previewUrl]);
  assert.deepEqual(Array.from(cached.press(0).mediaItems), [video]);
  const absent = fixture({ mediaLinks: [video], deferPreviews: true });
  assert.deepEqual(absent.videoCacheChecks, [video.previewUrl]);
  assert.equal(absent.press(0), undefined);
});

test("Androidの画像右側と保存欄の余白は長押し開始をレス行へ渡し、押下解除で閉じたりタップしたりしない", () => {
  const calls = [];
  let suppressed = false;
  const targets = fixture({
    mediaLinks: [image("a")],
    gestureTouchHandlers: { shouldSuppressPress: () => suppressed },
    onBackgroundLongPress: (event) => calls.push(event),
    onBackgroundPress: () => calls.push("tap"),
    onBackgroundLongPressCancel: () => calls.push("cancel"),
    onBackgroundLongPressEnd: () => calls.push("end"),
  }).blankTargets();
  assert.equal(targets.length, 2);
  const event = { currentTarget: {}, nativeEvent: { pageX: 220, pageY: 90 }, stopPropagation() {} };
  for (const target of targets) {
    target.onPress(event);
    target.onPressIn(event);
    target.onLongPress(event);
    target.onPressOut(event);
    target.onPress(event);
  }
  assert.deepEqual(calls, ["tap", event, "tap", event]);
  suppressed = true;
  targets[0].onLongPress(event);
  assert.equal(calls.length, 4);
});

test("失敗画像の長押し再取得中に回線が未確定になっても、対象画像だけは携帯回線保留へ戻さない", async () => {
  const ui = componentFixture();
  const repair = Promise.withResolvers();
  const { useMediaThumbnailRefresh } = loadTypeScriptModule(
    new URL("../media/useMediaThumbnailRefresh.ts", import.meta.url),
    {
      react: {
        ...ui.react,
        useLayoutEffect: ui.react.useEffect,
        useSyncExternalStore: (_, read) => read(),
      },
      "./ThreadPreviewRequests": { ThreadPreviewRequests },
      "@/functions/media/imgurAlbum": {},
      "@/functions/media/mediaHttpFailure": mediaHttpFailure,
      "@/functions/media/mediaImageSizeProbe": { assertMediaImageSizeAllowed: async () => {} },
      "@/functions/media/mediaPreviewCache": { repairMediaPreviewCache: () => repair.promise },
      "@/functions/media/mediaPreviewFailureMemory": { forgetMediaPreviewFailure: () => {} },
      "@/functions/media/videoThumbnailMemory": {},
    },
  );
  const renderRefresh = (args) => useMediaThumbnailRefresh(...args);
  const failed = image("failed");
  const requests = new ThreadPreviewRequests();
  const f = fixture({ mediaLinks: [failed, image("other")] }, (...args) => ui.render(renderRefresh, args), requests);
  f.card(0).onLongPress({ stopPropagation() {} });
  await new Promise(setImmediate);
  f.render({ deferPreviews: true });
  assert.equal(f.card(0).accessibilityState.busy, true);
  assert.deepEqual(
    f.activePreviews().map((node) => node.props.media.url),
    ["failed"],
  );
  assert.equal(f.card(1).accessibilityLabel, "imageのサムネイルを取得");

  // 背面で本文キャッシュが解放され、復帰時にレスの配列とセルが両方作り直される。
  const remount = (store) => {
    const next = componentFixture();
    return fixture(
      { mediaLinks: [image("failed"), image("other")], deferPreviews: true },
      (...args) => next.render(renderRefresh, args),
      store,
    );
  };
  const restored = remount(requests);
  assert.equal(restored.card(0).accessibilityState.busy, true);
  assert.equal(restored.card(0).accessibilityLabel, "imageを開く");
  assert.equal(restored.card(1).accessibilityLabel, "imageのサムネイルを取得");
  assert.equal(remount(new ThreadPreviewRequests()).activePreviews().length, 0);

  // 修復失敗時は再マウントせず、携帯回線保留にも戻さない。
  repair.reject(new Error("offline"));
  await new Promise(setImmediate);
  f.render({ deferPreviews: true });
  assert.equal(f.card(0).accessibilityState.busy, false);
  assert.equal(f.activePreviews()[0].props.refreshVersion, 0);
  restored.render();
  assert.equal(restored.card(0).accessibilityState.busy, false);
  assert.equal(restored.activePreviews()[0].props.refreshVersion, 0);
  assert.equal(remount(requests).activePreviews().length, 1);
  f.render({ deferPreviews: false });
  assert.equal(f.activePreviews().length, 2);
});

test("携帯回線に変わっても失敗済み画像は失敗表示を保ち、明示操作まで先読みしない", () => {
  const ready = image("ready");
  const failed = { ...image("failed"), previewUrl: "preview" };
  const retries = [];
  const f = fixture(
    {
      mediaLinks: [ready, failed, image("new"), album],
      cached: new Set(["ready"]),
      failures: new Set(["preview", "album"]),
      deferPreviews: true,
    },
    () => ({
      refreshByUrl: new Map(),
      refreshThumbnail: (media) => retries.push(media.url),
    }),
  );
  assert.deepEqual(Array.from(f.press(0).mediaItems), [ready]);
  assert.deepEqual(
    f.activePreviews().map((node) => node.props.media),
    [ready],
  );
  assert.equal(f.card(1).children[0].type, "FailedMediaPreview");
  assert.equal(f.card(3).children[0].type, "FailedMediaPreview");
  assert.equal(f.card(2).accessibilityLabel, "imageのサムネイルを取得");
  assert.deepEqual(retries, []);
  f.press(1);
  f.card(3).onLongPress({ stopPropagation() {} });
  assert.deepEqual(retries, ["failed", "album"]);
});

test("携帯回線に切り替えても失敗した動画は未操作の動画と区別して再取得できる", () => {
  const retries = [];
  const other = { ...video, url: "other", previewUrl: "other" };
  const f = fixture({ mediaLinks: [video, other], deferPreviews: true, failures: new Set([video.previewUrl]) }, () => ({
    refreshByUrl: new Map(),
    refreshThumbnail: (media) => retries.push(media.url),
  }));
  assert.equal(f.card(0).children[0].type, "FailedMediaPreview");
  assert.equal(f.card(1).accessibilityLabel, "videoのサムネイルを取得");
  f.card(0).onLongPress({ stopPropagation() {} });
  assert.deepEqual(retries, [video.url]);
});

test("Androidのカード単位の描画キャッシュは対象範囲内の単独画像に絞り、解放時や大きな画像では使わない", () => {
  const mediaLinks = [image("one")];
  const props = { mediaLinks, cacheDrawing: true };
  assert.equal(fixture({ mediaLinks }).card(0).renderToHardwareTextureAndroid, false);
  const single = fixture(props);
  assert.equal(single.card(0).renderToHardwareTextureAndroid, true);
  single.render({ releasePreviews: true });
  assert.equal(single.card(0).renderToHardwareTextureAndroid, false);
  assert.equal(fixture({ ...props, scale: 6 }).card(0).renderToHardwareTextureAndroid, false);
  const multiple = fixture({ ...props, mediaLinks: [...mediaLinks, image("two")] });
  assert.equal(multiple.card(0).renderToHardwareTextureAndroid, false);
});

test("Androidの複数サムネイルは表示範囲だけをまとめてキャッシュし、単独カードと重複しない", () => {
  const mediaLinks = [image("one"), video, image("two")];
  const props = { mediaLinks, cacheDrawing: true };
  const row = fixture(props);
  assert.equal(row.rowTexture(), true);
  assert.equal(row.card(0).renderToHardwareTextureAndroid, false);
  assert.equal(row.card(1).renderToHardwareTextureAndroid, false);
  props.windowWidth = 1200;
  row.render();
  assert.equal(row.rowTexture(), false);
  props.windowWidth = 400;
  row.render();
  assert.equal(row.rowTexture(), true);
  row.render({ suspendPreviews: true });
  assert.equal(row.rowTexture(), false);
  row.render({ suspendPreviews: false, releasePreviews: true });
  assert.equal(row.rowTexture(), false);
  assert.equal(fixture({ mediaLinks }).rowTexture(), false);
  assert.equal(fixture({ ...props, scale: 5 }).rowTexture(), false);
  assert.equal(fixture({ ...props, mediaLinks: [image("one")] }).rowTexture(), false);
});

test("Androidでは本文幅に収まる単独カードだけ横スクロールを省き、操作は維持する", () => {
  const mediaLinks = [image("one")];
  const single = fixture({ mediaLinks, availableWidth: 120, gestureTouchHandlers: { enabled: true } });
  assert.equal(single.cardContainer(), "View");
  assert.equal(single.press(0).initialIndex, 0);
  assert.deepEqual(single.gestures().created, ["native", "pan"]);
  assert.equal(fixture({ mediaLinks }).cardContainer(), "ScrollView");
  assert.equal(fixture({ mediaLinks, availableWidth: 119 }).cardContainer(), "ScrollView");
  assert.equal(
    fixture({ mediaLinks: [...mediaLinks, image("two")], availableWidth: 400 }).cardContainer(),
    "ScrollView",
  );
});

test("Xの一覧・拡大に同じURLを使い、異なるサイズのキャッシュだけでは携帯回線の保留を解除しない", () => {
  const url = "https://pbs.twimg.com/media/TestAsset?format=png&name=large";
  const mediaLinks = [image(url)];
  const normal = fixture({ mediaLinks });
  assert.equal(normal.activePreviews()[0].props.sizedUrl, undefined);
  assert.equal(normal.activePreviews()[0].props.media.previewUrl, url);
  assert.equal(normal.press(0).mediaItems[0].previewUrl, url);
  assert.equal(
    fixture({ mediaLinks, deferPreviews: true, cached: new Set([url.replace("large", "small")]) }).activePreviews()
      .length,
    0,
  );
  assert.equal(fixture({ mediaLinks, deferPreviews: true, cached: new Set([url]) }).activePreviews().length, 1);
});

test("XとYouTubeの混在時も動画のポスターだけサイズを選ぶ", () => {
  const url = "https://pbs.twimg.com/media/TestAsset.jpg";
  const poster = "https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg";
  const mediaLinks = [image(url), classifyMediaUrl("https://youtu.be/abcdefghijk")];
  const cards = fixture({ mediaLinks, scale: 4.5 }).activePreviews();
  assert.equal(cards[0].props.sizedUrl, undefined);
  assert.equal(cards[0].props.media.previewUrl, url);
  assert.equal(cards[1].props.sizedUrl, poster.replace("hqdefault", "sddefault"));
});

test("同じ320px幅で通常のYouTubeは180px高を選び、ショートは従来の高さ分を確保する", () => {
  const mediaLinks = ["watch?v=abcdefghijk", "shorts/abcdefghijk"].map((path) =>
    classifyMediaUrl(`https://www.youtube.com/${path}`),
  );
  const cards = fixture({ mediaLinks, scale: 320 / 120 }).activePreviews();
  assert.match(cards[0].props.sizedUrl, /mqdefault.jpg$/);
  assert.equal(cards[1].props.sizedUrl, undefined);
  assert.match(cards[1].props.media.previewUrl, /hqdefault.jpg$/);
});

test("全回線の取得保留でもキャッシュを表示し、タップした未取得画像だけを追加する", () => {
  const mediaLinks = [image("cached"), image("first"), image("second")];
  const requests = new ThreadPreviewRequests();
  const row = requests.observe(mediaLinks);
  const f = fixture(
    {
      mediaLinks,
      settings: { alwaysDeferThumbnails: true },
      deferPreviews: true,
      cached: new Set(["cached"]),
    },
    () => ({ refreshByUrl: row.snapshot(), requestPreview: requests.requestPreview }),
    requests,
  );
  assert.deepEqual(
    f.activePreviews().map(({ props }) => props.media.url),
    ["cached"],
  );
  assert.equal(f.press(1), undefined);
  f.render();
  assert.deepEqual(
    f.activePreviews().map(({ props }) => props.media.url),
    ["cached", "first"],
  );
  assert.deepEqual(
    Array.from(f.press(1).mediaItems, ({ url }) => url),
    ["cached", "first"],
  );
});

test("横送り不要の単独画像は履歴・曲げ操作がどちらも無効ならジェスチャーを登録しない", () => {
  const props = { mediaLinks: [image("one")], availableWidth: 320, gestureTouchHandlers: { enabled: false } };
  const plain = fixture(props);
  assert.deepEqual(plain.gestures(), { created: [], applied: [] });
  assert.equal(plain.press(0).initialIndex, 0);
  assert.deepEqual(fixture({ ...props, ignoreHistorySwipe() {} }).gestures().applied, ["native"]);
  assert.deepEqual(fixture({ ...props, availableWidth: 80 }).gestures().applied, ["native"]);
});

test("初回から本文幅に合わせ、右端に一部見える画像の次を1枚だけ先読みする", () => {
  const mediaLinks = Array.from({ length: 10 }, (_, index) => image(String(index)));
  const narrow = fixture({ mediaLinks, availableWidth: 250, windowWidth: 440 });
  assert.deepEqual(
    narrow.activePreviews().map((node) => node.props.media.url),
    ["0", "1", "2"],
  );
  assert.equal(narrow.mountedCards(), 4);
  narrow.scrollTo(260);
  assert.equal(narrow.activePreviews()[0].props.media.url, "1");
  assert.equal(fixture({ mediaLinks, windowWidth: 440 }).activePreviews().length, 5);
});

test("横の先読みでも自動取得の保留・注意画像の非公開・縦の範囲外を守る", () => {
  const mediaLinks = ["first", "second", "next", "later"].map(image);
  const props = { mediaLinks, availableWidth: 250 };
  assert.equal(fixture({ ...props, deferPreviews: true }).activePreviews().length, 0);
  assert.equal(fixture({ ...props, releasePreviews: true }).activePreviews().length, 0);
  const warned = fixture({
    ...props,
    settings: { mosaicEnabled: true, negativeThreshold: 1 },
    warningCount: 1,
    revealedWarningMediaUrls: new Set(["first", "second"]),
  });
  assert.deepEqual(
    warned.activePreviews().map((node) => node.props.media.url),
    ["first", "second"],
  );
});

test("先読みで全画像が揃う列は横送りで更新せず、幅変更時は記録した横位置から表示し直す", () => {
  const mediaLinks = Array.from({ length: 6 }, (_, index) => image(String(index)));
  const row = fixture({ mediaLinks, availableWidth: 640 });
  assert.equal(row.activePreviews().length, 6);
  assert.equal(row.scrollTo(0, true), 0);
  assert.equal(row.scrollTo(130), 0);
  assert.equal(row.scrollTo(0), 0);
  assert.equal(row.scrollTo(130), 0);
  assert.equal(row.resize(120), 1);
  assert.deepEqual(
    row.activePreviews().map((node) => node.props.media.url),
    ["0", "1", "2", "3"],
  );
});

test("初期位置の通知だけでは先読みを広げず、ドラッグ開始と画像範囲の変化でだけ更新する", () => {
  const mediaLinks = Array.from({ length: 9 }, (_, index) => image(String(index)));
  const row = fixture({ mediaLinks, availableWidth: 250 });
  assert.equal(row.scrollTo(0), 0);
  assert.equal(row.activePreviews().length, 3);
  assert.equal(row.scrollTo(0, true), 1);
  assert.equal(row.activePreviews().length, 4);
  assert.equal(row.scrollTo(90), 0);
  assert.equal(row.scrollTo(140), 1);
  assert.equal(row.activePreviews().length, 5);
  assert.equal(row.resize(245), 0);
});

test("AI判定を通過した画像だけをビューアーの横送りに含める", () => {
  const first = image("first");
  const second = image("second");
  const f = fixture({ settings: { hideGore: true }, mediaLinks: [first, second] });
  const previews = f.activePreviews();
  assert.equal(previews[0].props.safety.hideGore, true);
  assert.equal(f.press(0), undefined);
  previews[0].props.allowedImages.add("first");
  assert.deepEqual(Array.from(f.press(0).mediaItems), [first]);
});

test("フィルター有効時は動画本体を判定し、YouTubeはポスターのままにする", () => {
  const x = { ...image("direct"), type: "video", previewUrl: "poster" };
  const youtube = { ...x, url: "youtube", openInApp: false, youtubePoster: "wide" };
  const f = fixture({ settings: { hideAdult: true }, mediaLinks: [x, youtube] });
  const [video, poster] = f.activePreviews();
  assert.equal(video.props.media.previewType, "video");
  assert.equal(video.props.media.previewUrl, "direct");
  assert.equal(poster.props.media.previewType, "image");
  assert.equal(video.props.safety.hideAdult, true);
  assert.equal(poster.props.safety.hideAdult, true);
  assert.equal(f.press(0), undefined);
});
