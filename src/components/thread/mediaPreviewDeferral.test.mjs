import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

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
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === component) initializer = node.initializer;
    if (ts.isFunctionDeclaration(node) && node.name?.text === component) initializer = node;
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(initializer);
  const slots = [];
  let cursor = 0;
  let effects = [];
  const code = ts.transpileModule(`(${initializer.getText(ast)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  }).outputText;
  const render = vm.runInNewContext(code, {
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
    hasMediaPreviewFailure: () => false,
    getRefreshedVideoUrl: (url) => url,
    isYouTubeThumbnailUrl: () => false,
    ...overrides,
  });
  return (props, commit = true) => {
    cursor = 0;
    effects = [];
    const tree = render({ width: 120, height: 80, refreshVersion: 0, ...props });
    if (commit) for (const effect of effects) effect();
    return tree;
  };
}

function containsPreview(node) {
  if (Array.isArray(node)) return node.some(containsPreview);
  if (!node?.props) return false;
  return ["ImagePreview", "VideoPreview", "AlbumPreview"].includes(node.type) || containsPreview(node.props.children);
}

test("高速通過中は新規画像・動画・アルバムを始めず、表示中のプレビューは維持する", () => {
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

test("可視レスの優先度を通常画像とアルバムへ届ける", () => {
  for (const asset of [
    { type: "ImagePreview", resolver: undefined },
    { type: "AlbumPreview", resolver: "imgurAlbum" },
  ]) {
    const render = createRenderer();
    const media = {
      type: "image",
      previewType: "image",
      url: "image",
      previewUrl: "image",
      previewResolver: asset.resolver,
    };
    for (const prioritizePreview of [false, true, false]) {
      const tree = render({ media, prioritizePreview });
      const preview = tree.type === asset.type ? tree : tree.props.children.find((node) => node?.type === asset.type);
      assert.equal(preview.props.prioritizePreview, prioritizePreview);
    }
  }
});

test("再表示する静止画は成功を一度だけ通知し、失敗時は通常の取得処理へ戻す", () => {
  const notified = [];
  const options = {
    useMediaPreviewCacheReady: () => true,
    nativeAdaptiveThumbnailFit: "adaptive",
    hasMediaPreviewCache: () => true,
    isAnimatedImageUrl: () => false,
    getMediaPreviewImageSource: (url) => ({ uri: url }),
    rememberMediaPreviewCache: (url) => notified.push(url),
    forgetMediaPreviewFailure: () => {},
    Image: "Image",
    LoadingMediaThumbnail: "Loading",
  };
  const render = createRenderer("AdaptiveCachedMediaThumbnail", options);
  const props = { url: "cached.png", onReady: () => notified.push("ready") };
  const image = render(props);
  assert.equal(image.type, "Image");
  image.props.onLoad();
  image.props.onDisplay();
  assert.deepEqual(notified, ["cached.png", "ready"]);
  image.props.onError();
  assert.equal(render(props).type, "Loading");
  const failed = createRenderer("AdaptiveCachedMediaThumbnail", options)(props);
  failed.props.onError();
  failed.props.onDisplay();
  assert.deepEqual(notified, ["cached.png", "ready"], "失敗後の遅延通知を受け付けない");
  for (const disabled of [
    { useMediaPreviewCacheReady: () => false },
    { nativeAdaptiveThumbnailFit: undefined },
    { hasMediaPreviewCache: () => false },
    { isAnimatedImageUrl: () => true },
  ]) {
    assert.equal(createRenderer("AdaptiveCachedMediaThumbnail", { ...options, ...disabled })(props).type, "Loading");
  }
});
