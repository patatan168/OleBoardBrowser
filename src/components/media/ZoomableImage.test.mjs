/** ビューアーがGIFの実データ判定に従って表示を選ぶことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as mediaUrl from "../../functions/media/mediaUrl.ts";

/** 描画先と非同期の判定結果を観測できるよう、Reactと端末の境界を置き換える。 */
function createViewer(detect, os = "android") {
  const states = [];
  const effects = [];
  let stateIndex = 0;
  let effectIndex = 0;
  const gesture = new Proxy({}, { get: () => () => gesture });
  const jsx = (type, props) => ({ type, props });
  const { ZoomableImage } = loadTypeScriptModule(new URL("./ZoomableImage.tsx", import.meta.url), {
    react: {
      useEffect(callback, [url]) {
        const index = effectIndex++;
        if (effects[index]?.url === url) return;
        effects[index]?.cleanup?.();
        effects[index] = { url, cleanup: callback() };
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
    "@/functions/media/animatedImageFormat": { detectAnimatedImageFormat: detect },
    "@/functions/media/mediaUrl": mediaUrl,
    "@/functions/media/mediaViewerSwipe": {},
    "./AndroidAnimatedImage": { AndroidAnimatedImage: "AndroidAnimatedImage" },
    "./CachedMediaImage": { CachedMediaImage: "CachedMediaImage" },
  });

  return (url) => {
    stateIndex = 0;
    effectIndex = 0;
    return ZoomableImage({ item: { url, previewUrl: url } }).props.children.props.children;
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
