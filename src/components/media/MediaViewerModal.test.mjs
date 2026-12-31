/** Androidの全画面切替でプレイヤーを残し、戻る操作を段階的に処理する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function fixture(type, openExternalUrl = assert.fail) {
  const f = componentFixture();
  let closed = 0;
  const { MediaViewerModal } = loadProjectModule(
    new URL("./MediaViewerModal.tsx", import.meta.url),
    {
      react: f.react,
      "react/jsx-runtime": f.jsx,
      "react-native": {
        Platform: { OS: "android" },
        StyleSheet: { create: (s) => s },
        View: "View",
        Modal: "Modal",
        Text: "Text",
        Pressable: "Pressable",
        Animated: {
          Value: class {
            stopAnimation() {}
            setValue() {}
          },
          timing: () => ({ start() {} }),
        },
      },
      "expo-status-bar": { StatusBar: "StatusBar" },
      "expo-navigation-bar": { NavigationBar: "NavigationBar" },
      "react-native-gesture-handler": { GestureHandlerRootView: "Root" },
      "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
      "@/components/common/useWindowDimensions": { useWindowDimensions: () => ({ width: 360, height: 780 }) },
      "@/components/media/CachedMediaImage": {},
      "@/functions/common/openExternalUrl": { openExternalUrl },
      "@/functions/media/mediaFileName": { getMediaFileName: () => "動画" },
      "@/functions/media/mediaRequestUrl": { getMediaRequestUrl: (url) => url },
      "@/functions/media/saveMedia": {},
      "@/functions/settings/screenOrientation": { temporarilyAllowViewerRotation: () => {} },
      "./ImageAdjustments": {
        ...loadTypeScriptModule(new URL("./ImageAdjustments.tsx", import.meta.url), {
          "react/jsx-runtime": f.jsx,
          "react-native": { StyleSheet: { create: (s) => s }, Platform: { OS: "android" } },
        }),
        ImageAdjustmentControls: "ImageAdjustmentControls",
      },
      "./VideoViewer": { VideoViewer: "VideoViewer" },
      "./ViewerIcon": { ViewerIcon: "ViewerIcon" },
      "./ZoomableImage": { ZoomableImage: "ZoomableImage" },
    },
    { setTimeout: () => 1, clearTimeout() {} },
  );
  const props = {
    mediaItems: [{ type, previewUrl: type === "video" ? "clip.mp4" : "image.png" }],
    initialIndex: 0,
    onClose: () => closed++,
  };
  const render = (overrides = {}) => f.render(MediaViewerModal, { ...props, ...overrides });
  const video = (tree) => f.nodes(tree).find((n) => n.type === "VideoViewer").props;
  f.nodes(render())
    .find((n) => n.props.onLayout)
    .props.onLayout({ nativeEvent: { layout: { width: 360, height: 540 } } });
  return {
    f,
    render,
    video,
    get closed() {
      return closed;
    },
  };
}

test("画像と動画の長いタイトルは縮小せず2行まで折り返し、末尾を省略する", () => {
  for (const type of ["image", "video"]) {
    const { f, render } = fixture(type);
    const displayName = `長いファイル名_${"jpgpqy".repeat(10)}.${type === "image" ? "jpg" : "mp4"}`;
    const tree = render({ mediaItems: [{ type, displayName, previewUrl: "sample" }] });
    const title = f.nodes(tree).find((node) => node.type === "Text" && node.props.children === displayName);
    assert.equal(title.props.numberOfLines, 2);
    assert.equal(title.props.ellipsizeMode, "tail");
    assert.ok(!title.props.adjustsFontSizeToFit);
    assert.notEqual(title.props.style.includeFontPadding, false);
    assert.equal(title.props.style.lineHeight, undefined);
  }
});

test("動画は全画面でスワイプを止め、戻る操作で元の動画へ復帰してから閉じる", () => {
  const viewer = fixture("video");
  const { f, render, video } = viewer;
  const normal = render();
  const initial = video(normal);
  assert.equal(typeof initial.onSwipe, "function");
  assert.equal(initial.fullscreen, false);
  assert.ok(!f.nodes(normal).some((n) => n.props.accessibilityLabel === "全画面"));
  initial.onFullscreenPress();
  const full = render();
  assert.equal(video(full).url, initial.url);
  assert.equal(video(full).onSwipe, undefined);
  assert.equal(video(full).fullscreen, true);
  video(full).onFullscreenPress();
  assert.equal(video(render()).fullscreen, false);
  video(render()).onFullscreenPress();
  render().props.onRequestClose();
  const restored = render();
  assert.equal(viewer.closed, 0);
  assert.equal(video(restored).url, initial.url);
  assert.equal(typeof video(restored).onSwipe, "function");
  restored.props.onRequestClose();
  assert.equal(viewer.closed, 1);
});

test("画像調整はその他の操作から開き、戻る操作ではまず調整欄だけを閉じる", () => {
  const viewer = fixture("image");
  const nodes = () => viewer.f.nodes(viewer.render());
  const hasPanel = () => nodes().some((n) => n.type === "ImageAdjustmentControls");
  const entry = () =>
    nodes().find((n) => n.type === "Pressable" && viewer.f.nodes(n).some((c) => c.props.children === "画像調整"));
  assert.equal(entry(), undefined);
  assert.equal(hasPanel(), false);
  nodes()
    .find((n) => n.props.accessibilityLabel === "その他の操作")
    .props.onPress();
  entry().props.onPress();
  assert.equal(hasPanel(), true);
  assert.equal(entry(), undefined);
  viewer.render().props.onRequestClose();
  assert.equal(hasPanel(), false);
  assert.equal(viewer.closed, 0);
});

test("画像だけに回転ボタンを表示し、メニューを開かず色調を保って一周できる", () => {
  const viewer = fixture("image");
  const nodes = () => viewer.f.nodes(viewer.render());
  const button = (n) => n.props.accessibilityLabel === "右に90度回転";
  const video = fixture("video");
  assert.equal(video.f.nodes(video.render()).some(button), false);
  nodes()
    .find((n) => n.props.accessibilityLabel === "その他の操作")
    .props.onPress();
  nodes()
    .find((n) => n.type === "Pressable" && viewer.f.nodes(n).some((c) => c.props.children === "画像調整"))
    .props.onPress();
  const panel = nodes().find((n) => n.type === "ImageAdjustmentControls").props;
  panel.onChange({ ...panel.value, brightness: 80, contrast: 130 });
  viewer.render().props.onRequestClose();
  for (const rotation of [90, 180, 270, 0]) {
    nodes().find(button).props.onPress();
    const image = nodes().find((n) => n.type === "ZoomableImage");
    assert.equal(image.props.adjustments.rotation, rotation);
    assert.equal(image.props.adjustments.brightness, 80);
    assert.equal(image.props.adjustments.contrast, 130);
    assert.ok(!nodes().some((n) => n.type === "ImageAdjustmentControls" || n.props.children === "画像調整"));
  }
});

test("外部表示の古い失敗で新しい操作のメッセージを上書きしない", async () => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const requests = [first, second];
  const viewer = fixture("image", () => requests.shift().promise);
  const nodes = () => viewer.f.nodes(viewer.render());
  for (let i = 0; i < 2; i++) {
    nodes()
      .find((n) => n.props.accessibilityLabel === "その他の操作")
      .props.onPress();
    nodes()
      .find((n) => n.props.accessibilityRole === "link")
      .props.onPress();
  }
  second.resolve();
  first.reject(new Error("old"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(!nodes().some((n) => n.props.children === "元URLを外部で開けませんでした" || n.props.children === "old"));
});
