/** ホーム復元の保存待ち、端末専用値の引継ぎ、部分失敗後の再同期を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture({ wait = Promise.resolve(), loadFailure = false, registrationFailure = false, message = null } = {}) {
  const events = [];
  const fields = Object.fromEntries(
    [
      "sources",
      "favorites",
      "media",
      "interaction",
      "upload",
      "ng",
      "aliases",
      "wordMarkers",
      "favoriteTop",
      "background",
      "theme",
      "sort",
    ].map((key) => [key, { value: { field: key } }]),
  );
  const queues = Object.fromEntries(
    ["sources", "favorites", "media", "interaction", "upload", "ng", "aliases", "wordMarkers"].map((key) => [
      key,
      {
        waitForPending: () => wait,
        replace: (value) => events.push(["replace", key, value]),
        invalidate: () => events.push(["invalidate", key]),
      },
    ]),
  );
  queues.media.getLoaded = async () => {
    if (loadFailure) throw Error("端末専用設定を読み込めません");
    return { device: "media" };
  };
  const api = loadProjectModule(
    new URL("./restoreHomeSettingsBackup.ts", import.meta.url),
    {
      "@/functions/settings/restoreSettingsBackup": {
        restoreSettingsBackup: async (snapshot, local) => {
          events.push(["restore", snapshot, local]);
          return { fields, message };
        },
      },
      "@/functions/backgroundDat/backgroundDatTask": {
        syncBackgroundDatTaskRegistration: async (value) => {
          events.push(["register", value]);
          if (registrationFailure) throw Error("OS failed");
        },
      },
    },
    { Error },
  );
  const dependencies = {
    queues,
    beforeRestore: () => events.push(["begin"]),
    waitForOtherSaves: () => wait,
    replaceThemeSettings: async () => {},
  };
  for (const key of ["FavoriteTop", "Background", "Sort", "Sources"])
    dependencies[`apply${key}`] = (value) => {
      events.push(["apply", key, value]);
      return Promise.resolve();
    };
  return { fields, events, run: () => api.restoreHomeSettingsBackup({ snapshot: true }, dependencies) };
}

test("保存待ちが終わるまで復元を始めず、初期値ではなく読込済み端末設定を引き継ぐ", async () => {
  let release;
  const f = fixture({
    wait: new Promise((resolve) => {
      release = resolve;
    }),
  });
  const operation = f.run();
  assert.deepEqual(f.events, [["begin"]]);
  release();
  await operation;
  const local = f.events.find(([kind]) => kind === "restore")[2];
  assert.deepEqual(local.mediaSettings, { device: "media" });
  assert.equal(f.events.filter(([kind]) => kind === "replace").length, 8);
});

test("端末専用値の読み込み失敗では、バックアップを書き込まない", async () => {
  const f = fixture({ loadFailure: true });
  await assert.rejects(f.run(), /端末専用設定/);
  assert.equal(
    f.events.some(([kind]) => kind === "restore"),
    false,
  );
});

test("部分失敗でも実値を確認できた項目は採用し、不明項目だけを無効化する", async () => {
  const f = fixture({ message: "一部の保存状態が不明です" });
  f.fields.interaction.value = undefined;
  f.fields.sources.value = undefined;
  f.fields.wordMarkers = null;
  await assert.rejects(f.run(), /一部の保存状態/);
  assert.ok(f.events.some(([kind, key]) => kind === "replace" && key === "media"));
  assert.deepEqual(
    f.events.filter(([kind]) => kind === "invalidate"),
    [
      ["invalidate", "interaction"],
      ["invalidate", "sources"],
    ],
  );
  assert.equal(
    f.events.some(([kind, key]) => kind === "apply" && key === "Sources"),
    false,
  );
  assert.equal(
    f.events.some(([, key]) => key === "wordMarkers"),
    false,
  );
});

test("保存キューを同期してからOS登録の失敗を返し、復元結果の説明も保持する", async () => {
  const f = fixture({ registrationFailure: true, message: "一部の項目を保存できません" });
  await assert.rejects(f.run(), /一部の項目を保存できません\n設定は保存しましたが/);
  assert.ok(f.events.findIndex(([kind]) => kind === "replace") < f.events.findIndex(([kind]) => kind === "register"));
});

test("復元で読み戻した値は表示に使い、OS登録は設定の再読込に委ねる", async () => {
  const f = fixture();
  await f.run();
  assert.deepEqual(
    f.events.find(([kind, key]) => kind === "apply" && key === "Background"),
    ["apply", "Background", f.fields.background.value],
  );
  assert.deepEqual(
    f.events.find(([kind]) => kind === "register"),
    ["register", undefined],
  );
});
