import assert from "node:assert/strict";
import test from "node:test";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as safety from "../../functions/media/imageSafety.ts";

const settings = { hideGore: true, hideAdult: false, hideUnclassified: true };
const sample = { gore: 0.41, adult: 0.55 };

test("画像判定は注意返信がある場合だけグロのしきい値を下げる", () => {
  const reason = (changes = {}, options = {}, warnings = 0) =>
    safety.hiddenImageReason({ ...sample, ...changes }, { ...settings, ...options }, warnings);
  assert.equal(reason(), null);
  assert.match(reason({}, { hideAdult: true }), /アダルト/);
  assert.match(reason({}, {}, 1), /グロ/);
  assert.equal(reason({ gore: 0.39 }, {}, 1), null);
  assert.match(reason({ gore: 0.5 }), /グロ/);
  assert.equal(reason({ gore: 0.499 }), null);
  assert.match(reason({ gore: 0.4 }, {}, 1), /グロ/);
  assert.match(reason({ adult: 0.5 }, { hideAdult: true }), /アダルト/);
  assert.equal(reason({ adult: 0.499 }, { hideGore: false, hideAdult: true }, 1), null);
  assert.equal(safety.hiddenImageReason(null, settings, 0), "判定できません");
  assert.equal(safety.hiddenImageReason(null, { ...settings, hideUnclassified: false }, 0), null);
});

test("判定中は隠し、初回タップは開示だけに使い、破棄された画像の遅延判定を無視する", async () => {
  const f = componentFixture();
  let action, finish, signal, concealed, loaded;
  const register = (next) => {
    action = next;
    return () => {
      action = null;
    };
  };
  const { ImageSafetyGate } = loadTypeScriptModule(
    new URL("./ImageSafetyGate.tsx", import.meta.url),
    {
      react: { ...f.react, useLayoutEffect: f.react.useEffect, useContext: () => register },
      "react/jsx-runtime": f.jsx,
      "react-native": { StyleSheet: { create: (x) => x }, View: "View", Text: "Text" },
      "@/functions/media/imageSafety": safety,
      "@/functions/media/imageSafetyNative": {
        inspectThumbnail: (_source, _url, s) => {
          signal = s;
          return new Promise((resolve) => {
            finish = resolve;
          });
        },
      },
      "./MediaPreviewPressable": {},
    },
    { AbortController },
  );
  const render = () =>
    f.render(ImageSafetyGate, {
      settings,
      url: "a",
      warnings: 0,
      children: (hidden, onLoad) => {
        concealed = hidden;
        loaded = onLoad;
      },
    });
  render();
  assert.equal(concealed, true);
  loaded("a");
  render();
  assert.equal(concealed, true);
  finish({ ...sample, gore: 0.9 });
  await Promise.resolve();
  render();
  assert.equal(concealed, true);
  assert.equal(action.onLongPress, undefined);
  action.onPress();
  render();
  assert.equal(concealed, false);
  assert.equal(action.onPress, undefined);
  assert.equal(action.hint, "長押しで再取得");
  f.render(() => null);
  render();
  loaded("b");
  f.render(() => null);
  assert.equal(signal.aborted, true);
  finish(sample);
  await Promise.resolve();
  render();
  assert.equal(concealed, true);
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
