/** ビューアーがGIFの実データ判定に従って表示を選ぶことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as mediaUrl from "../../functions/media/mediaUrl.ts";

/** 描画先と非同期の判定結果を観測できるよう、Reactと端末の境界を置き換える。 */
function createViewer(detect, os = "android", blocked = false) {
  const states = [];
  const effects = [];
  let stateIndex = 0;
  let effectIndex = 0;
  const gesture = new Proxy({}, { get: () => () => gesture });
  const jsx = (type, props) => ({ type, props });
  const { ZoomableImage } = loadTypeScriptModule(new URL("./ZoomableImage.tsx", import.meta.url), {
    react: {
      useMemo: (factory) => factory(),
      useEffect(callback, deps) {
        const index = effectIndex++;
        if (effects[index]?.deps.every((value, i) => value === deps[i])) return;
        effects[index]?.cleanup?.();
        effects[index] = { deps, cleanup: callback() };
      },
      useLayoutEffect: () => {},
      useRef: (current) => ({ current }),
      useState(initial) {
        const index = stateIndex++;
        if (!(index in states)) states[index] = initial;
        return [states[index], (value) => (states[index] = value)];
      },
    },
    "react/jsx-runtime": { jsx },
    "react-native": { Platform: { OS: os }, StyleSheet: { create: (styles) => styles } },
    "react-native-gesture-handler": { Gesture: gesture, GestureDetector: "GestureDetector" },
    "react-native-reanimated": {
      default: { View: "View" },
      useAnimatedStyle: () => ({}),
      useSharedValue: (value) => ({ value }),
    },
    "@/functions/media/mediaPreviewFailureMemory": { isMediaAutoRetryBlocked: () => blocked },
    "@/functions/media/animatedImageFormat": { detectAnimatedImageFormat: detect },
    "@/functions/media/mediaUrl": mediaUrl,
    "@/functions/media/mediaViewerSwipe": {},
    "./ImageAdjustments": {
      ImagePresentation: "ImagePresentation",
      getImageAdjustmentStyle: () => ({ filter: [{ contrast: 0.4 }] }),
    },
    "./AndroidAnimatedImage": { AndroidAnimatedImage: "AndroidAnimatedImage" },
    "./CachedMediaImage": { CachedMediaImage: "CachedMediaImage" },
  });

  return (url) => {
    stateIndex = 0;
    effectIndex = 0;
    return ZoomableImage({ adjustments: { rotation: 0 }, item: { url, previewUrl: url } }).props.children.props.children
      .props.children;
  };
}

test("Androidでは1フレームGIFを通常表示し、複数フレームGIFを専用表示する", async () => {
  const still = "https://example.com/image?format=gif";
  const animated = "https://example.com/animated.GIF";
  const detectedUrls = [];
  const render = createViewer(async (url) => {
    detectedUrls.push(url);
    return url === animated ? "gif" : null;
  });

  assert.equal(render(still).type, "CachedMediaImage");
  await Promise.resolve();
  assert.equal(render(still).type, "CachedMediaImage");
  assert.equal(render(animated).type, "CachedMediaImage");
  await Promise.resolve();
  const playback = render(animated);
  assert.equal(playback.type, "AndroidAnimatedImage");
  assert.equal(playback.props.format, "gif");
  assert.deepEqual(detectedUrls, [still, animated]);
});

test("明示APNGとAndroid以外のGIFは従来の画像表示を使う", () => {
  const detect = () => assert.fail("形式判定を呼び出さない");
  assert.equal(createViewer(detect)("https://example.com/image.apng").type, "AndroidAnimatedImage");
  assert.equal(createViewer(detect, "ios")("https://example.com/image.gif").type, "CachedMediaImage");
});

test("GIF判定中は最初の描画から読込中を保ち、古い判定で次の画像の表示を消さない", async () => {
  const first = Promise.withResolvers();
  const second = Promise.withResolvers();
  const still = "https://example.test/a.gif";
  const animated = "https://example.test/b?fm=gif";
  const render = createViewer((url) => (url === still ? first.promise : second.promise));
  assert.equal(render(still).props.awaitingAnimation, true);
  assert.equal(render(animated).props.awaitingAnimation, true);
  first.resolve(null);
  await Promise.resolve();
  assert.equal(render(animated).props.awaitingAnimation, true);
  second.resolve("gif");
  await Promise.resolve();
  const playback = render(animated);
  assert.equal(playback.type, "AndroidAnimatedImage");
  playback.props.onError();
  assert.equal(render(animated).props.awaitingAnimation, false);
  assert.equal(render(still).props.awaitingAnimation, true);
  await Promise.resolve();
  assert.equal(render(still).props.awaitingAnimation, false);
  assert.equal(render("https://example.test/image.png").props.awaitingAnimation, false);
  assert.equal(createViewer(async () => null, "ios")(still).props.awaitingAnimation, false);
});

test("再取得を停止したGIFでは形式判定と読み込み表示を同時に止める", () => {
  const render = createViewer(assert.fail, "android", true);
  const image = render("https://example.invalid/blocked.gif");
  assert.equal(image.type, "CachedMediaImage");
  assert.equal(image.props.awaitingAnimation, false);
});

test("静止画とアニメーションの色補正は背景を含むstyleから分離する", () => {
  const render = createViewer(assert.fail);
  for (const ext of ["jpg", "apng"]) {
    const { props } = render(`https://example.test/image.${ext}`);
    assert.equal(props.style.filter, undefined);
    assert.equal(props.imageStyle.filter[0].contrast, 0.4);
  }
});
