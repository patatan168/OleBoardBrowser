import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as safety from "../../functions/media/imageSafety.ts";
import { PreviewReveals } from "./ThreadPreviewRequests.ts";

const settings = { hideGore: true, hideAdult: false, hideUnclassified: true };
const sample = { gore: 0.41, adult: 0.55 };

test("グロは0.4、アダルトは0.5を含めて非表示にする", () => {
  const reason = (changes = {}, options = {}) =>
    safety.hiddenImageReason({ ...sample, ...changes }, { ...settings, ...options });
  assert.equal(reason({ gore: 0.399 }), null);
  assert.match(reason({ gore: 0.4 }), /グロ/);
  assert.match(reason({}, { hideAdult: true }), /グロ/);
  assert.equal(reason({}, { hideGore: false }), null);
  assert.match(reason({ gore: 0.399, adult: 0.5 }, { hideAdult: true }), /アダルト/);
  assert.equal(reason({ adult: 0.499 }, { hideGore: false, hideAdult: true }), null);
  assert.equal(safety.hiddenImageReason(null, settings), "判定できません");
  assert.equal(safety.hiddenImageReason(null, { ...settings, hideUnclassified: false }), null);
});

test("判定中は隠し、初回タップは開示だけに使い、破棄された画像の遅延判定を無視する", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const f = componentFixture();
  let notifications = 0;
  let action, finish, signal, concealed, loaded, priority;
  const register = (next) => {
    action = next;
    return () => {
      action = null;
    };
  };
  const { ImageSafetyGate } = loadTypeScriptModule(
    new URL("./ImageSafetyGate.tsx", import.meta.url),
    {
      react: {
        ...f.react,
        useSyncExternalStore(subscribe, read) {
          f.react.useEffect(
            () =>
              subscribe(() => {
                notifications++;
              }),
            [subscribe],
          );
          return read();
        },
        useLayoutEffect: f.react.useEffect,
        useContext: () => register,
      },
      "react/jsx-runtime": f.jsx,
      "react-native": { StyleSheet: { create: (x) => x }, View: "View", Text: "Text" },
      "@/functions/media/imageSafety": safety,
      "@/functions/media/imageSafetyNative": {
        prepareImageSafety: () => {},
        inspectThumbnail: (_source, _url, s, _video, hideGore) => {
          priority = hideGore;
          signal = s;
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
      "./MediaPreviewPressable": {},
    },
    { AbortController, setTimeout, clearTimeout },
  );
  const render = (options = settings, props = {}) =>
    f.render(ImageSafetyGate, {
      settings: options,
      url: "a",
      mediaUrl: "a",
      ...props,
      children: (hidden, onLoad) => {
        concealed = hidden;
        loaded = onLoad;
      },
    });
  const labels = (tree) =>
    f
      .nodes(tree)
      .filter((node) => node.type === "Text")
      .map((node) => node.props.children);
  assert.deepEqual(labels(render()), []);
  assert.equal(concealed, true);
  loaded("a");
  t.mock.timers.tick(299);
  assert.deepEqual(labels(render()), []);
  assert.equal(action, undefined);
  assert.equal(concealed, true);
  finish({ ...sample, gore: 0.9 });
  await Promise.resolve();
  t.mock.timers.tick(1);
  assert.deepEqual(labels(render()), ["グロ画像の可能性", "タップして表示"]);
  assert.equal(concealed, true);
  assert.equal(action.onLongPress, undefined);
  action.onPress();
  render();
  assert.equal(concealed, false);
  assert.equal(action.onPress, undefined);
  assert.equal(action.hint, "長押しで再取得");
  const adultOnly = { ...settings, hideGore: false, hideAdult: true };
  render(adultOnly);
  assert.equal(concealed, false);
  assert.equal(priority, true);
  f.render(() => null);
  render();
  loaded("a");
  t.mock.timers.tick(300);
  assert.deepEqual(labels(render()), ["画像を判定中…"]);
  assert.equal(concealed, true);
  finish({ gore: 0.4, adult: 0 });
  await Promise.resolve();
  assert.deepEqual(labels(render(adultOnly)), []);
  assert.equal(concealed, true);
  assert.equal(priority, false);
  finish({ gore: 0, adult: 0.5 });
  await Promise.resolve();
  render(adultOnly);
  assert.match(action.label, /アダルト/);
  f.render(() => null);
  render();
  // 開示した画像も、同じスレッドで再マウントされたら再判定する。
  assert.equal(concealed, true);
  loaded("a");
  finish({ ...sample, gore: 0.9 });
  await Promise.resolve();
  render();
  assert.equal(concealed, true);
  assert.equal(typeof action.onPress, "function");
  action.onPress();
  render();
  assert.equal(concealed, false);
  f.render(() => null);
  render();
  loaded("a");
  finish({ ...sample, gore: 0.39 });
  await Promise.resolve();
  render();
  assert.equal(concealed, false);
  f.render(() => null);
  render();
  let reveals = new PreviewReveals();
  const allowedImages = new Set();
  const remount = async (options, props = {}) => {
    f.render(() => null);
    assert.equal(allowedImages.size, 0);
    const inputs = { reveals, allowedImages, ...props };
    render(options, inputs);
    loaded("a");
    assert.equal(concealed, true);
    finish(sample);
    await Promise.resolve();
    render(options, inputs);
  };
  // 本文で警告を出したまま、ポップアップ側から解除する。
  await remount(settings);
  const popupReveal = { url: "a", reason: action.label, version: 0 };
  const before = notifications;
  reveals.set("other", popupReveal);
  assert.equal(notifications, before);
  reveals.set("a", popupReveal);
  assert.equal(notifications, before + 1);
  render(settings, { reveals, allowedImages });
  assert.equal(concealed, false);
  assert.equal(action.onPress, undefined);
  f.render(() => null);
  reveals.set("a", popupReveal);
  assert.equal(notifications, before + 1);

  for (const [options, category] of [
    [settings, "グロ"],
    [adultOnly, "アダルト"],
  ]) {
    for (const props of [{}, { video: true }, { videoPoster: true }]) {
      reveals = new PreviewReveals();
      await remount(options, props);
      const kind = props.video || props.videoPoster ? "動画" : "画像";
      assert.equal(action.label, `${category}${kind}の可能性`);
      action.onPress();
      await remount(options, props);
      assert.equal(concealed, false);
      assert.equal(action.label, `${kind}を開く`);
      assert.equal(allowedImages.has("a"), true);
      await remount(options, { ...props, url: "different-preview" });
      assert.equal(concealed, !props.videoPoster);
      await remount(options, { ...props, refreshVersion: 1 });
      assert.equal(concealed, true);
      await remount(options, { ...props, mediaUrl: "other" });
      assert.equal(concealed, true);
      await remount(options === settings ? adultOnly : settings, props);
      assert.equal(concealed, true);
    }
  }
  f.render(() => null);
  render();
  loaded("b");
  f.render(() => null);
  assert.equal(signal.aborted, true);
  t.mock.timers.tick(500);
  finish(sample);
  await Promise.resolve();
  assert.deepEqual(labels(render()), []);
  assert.equal(concealed, true);
  // 動画も待ち時間が長い場合だけ案内を出し、判定完了時にすぐ画像を表示する。
  f.render(() => null);
  const video = { video: true };
  render(settings, video);
  loaded("a");
  t.mock.timers.tick(300);
  assert.deepEqual(labels(render(settings, video)), ["動画を判定中…"]);
  finish({ gore: 0, adult: 0 });
  await Promise.resolve();
  assert.deepEqual(labels(render(settings, video)), []);
  assert.equal(concealed, false);
});

test("画像フィルターの各スイッチを個別に保存してバックアップに含める", async () => {
  let value = null;
  const media = loadTypeScriptModule(new URL("../../functions/media/mediaSettings.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      __esModule: true,
      default: {
        getItem: async () => value,
        setItem: async (_, next) => {
          value = next;
        },
      },
    },
  });
  const loaded = await media.loadMediaDisplaySettings();
  const switches = { hideGore: true, hideAdult: false, hideUnclassified: false };
  await media.saveMediaDisplaySettings({ ...loaded, ...switches });
  const saved = await media.loadMediaDisplaySettings();
  const portable = media.createPortableMediaSettings(saved);
  for (const [key, enabled] of Object.entries(switches)) {
    assert.equal(saved[key], enabled);
    assert.equal(portable[key], enabled);
  }
});
