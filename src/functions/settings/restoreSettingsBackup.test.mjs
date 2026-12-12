/** 復元サービス全体の保存・再読込・端末固有設定の引き継ぎを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as queue from "../common/serialTaskQueue.ts";
import * as operations from "./restoreOperations.ts";

function fixture(failingSave) {
  const values = {},
    writes = [];
  const dependencies = { "../common/serialTaskQueue.ts": queue, "./restoreOperations": operations };
  let markerSettings = [
    { boardUrl: "https://example.test/board", words: ["existing"], color: "yellow", enabled: true },
  ];
  dependencies["../thread/boardWordMarkers"] = {
    loadBoardWordMarkers: async () => markerSettings,
    saveBoardWordMarkers: async (value) => {
      writes.push("BoardWordMarkers");
      if (failingSave === "BoardWordMarkers") throw Error("failed");
      markerSettings = value;
      return value;
    },
  };
  const bindings = [
    ["../backgroundDat/backgroundDatSettings", "BackgroundDatSettings"],
    ["../board/favoriteBoards", "FavoriteBoards", "FavoriteBoardsAsTop"],
    ["../media/mediaSettings", "MediaDisplaySettings"],
    ["../memo/responseMemo", "ResponseMemos"],
    ["../ng/ngRuleStorage", "NgRules"],
    ["../notification/notificationSettings", "NotificationSettings"],
    ["../post/kakikomiSettings", "KakikomiSettings"],
    ["../post/postIdentityStorage", "PostIdentities"],
    ["../source/sourceStorage", "Sources"],
    ["../thread/responseAliasStorage", "ResponseAliases"],
    ["../thread/threadListPreferences", "ThreadSortMode"],
    ["../upload/uploadHistory", "UploadHistory"],
    ["../upload/uploadSettings", "UploadSettings"],
    ["./interactionSettings", "InteractionSettings"],
    ["./themeSettings", "ThemeSettings"],
  ];
  for (const [path, ...names] of bindings) {
    dependencies[path] = {};
    for (const name of names) {
      values[name] = name === "Sources" ? [{ id: "old", name: "old", menuUrl: "https://example.com/" }] : { old: name };
      dependencies[path][`load${name}`] = async () => values[name];
      const prefix = ["ResponseMemos", "UploadHistory"].includes(name) ? "replace" : "save";
      dependencies[path][`${prefix}${name}`] = async (value) => {
        writes.push(name);
        if (name === failingSave) throw new Error("failed");
        values[name] = value;
        return value;
      };
    }
  }
  dependencies["../upload/uploadSettings"].restoreUploadSettings = (value) =>
    dependencies["../upload/uploadSettings"].saveUploadSettings(value);
  const api = loadTypeScriptModule(new URL("./restoreSettingsBackup.ts", import.meta.url), dependencies);
  const snapshot = {
    sources: [],
    favoriteBoards: [],
    favoriteBoardsAsTop: true,
    mediaSettings: { thumbnailSize: "large" },
    interactionSettings: {},
    uploadSettings: { service: "gyazo", deleteRemoteOnHistoryDelete: false },
    ngRules: [],
    postIdentities: [],
    responseAliases: [],
    responseMemos: [],
    uploadHistory: [],
    backgroundDatSettings: {},
    notificationSettings: {},
    kakikomiSettings: {},
    threadSortMode: "newest",
    themeSettings: { mode: "light" },
  };
  const local = {
    mediaSettings: { saveDirectoryUri: "local-uri", saveDirectoryName: "local-name" },
    replaceThemeSettings: dependencies["./themeSettings"].saveThemeSettings,
  };
  return { api, snapshot, local, writes, values, markers: () => markerSettings };
}

test("旧形式で本文マーカーを維持し、収録された設定だけ復元・読み戻しする", async () => {
  const f = fixture();
  await f.api.restoreSettingsBackup(f.snapshot, f.local);
  assert.equal(f.markers()[0].words[0], "existing");
  assert(!f.writes.includes("BoardWordMarkers"));
  f.snapshot.wordMarkers = [];
  const restored = await f.api.restoreSettingsBackup(f.snapshot, f.local);
  assert.deepEqual(f.markers(), []);
  assert.deepEqual(restored.fields.wordMarkers.value, []);
});

test("本文マーカーの復元に失敗しても既存値を読み戻す", async () => {
  const f = fixture("BoardWordMarkers");
  f.snapshot.wordMarkers = [];
  const result = await f.api.restoreSettingsBackup(f.snapshot, f.local);
  assert.equal(result.fields.wordMarkers.value[0].words[0], "existing");
  assert.match(result.message, /キーワードマーカー/);
});

test("保存失敗後も実際の掲示板設定を返し、テーマを含む全結果を待つ", async () => {
  const { api, snapshot, local, writes } = fixture("Sources");
  const result = await api.restoreSettingsBackup(snapshot, local);
  assert.equal(result.fields.sources.value[0].id, "old");
  assert.equal(result.fields.theme.value.mode, "light");
  assert.equal(writes.length, 16);
  assert.match(result.message, /16項目中15項目/);
  assert.match(result.message, /掲示板/);
});

test("端末の保存先を維持し、アップロードの復元には収録された公開設定を渡す", async () => {
  const { api, snapshot, local, values } = fixture();
  const result = await api.restoreSettingsBackup(snapshot, local);
  assert.equal(result.message, null);
  assert.equal(values.MediaDisplaySettings.saveDirectoryUri, "local-uri");
  assert.deepEqual(values.UploadSettings, snapshot.uploadSettings);
});

test("旧バックアップにないメモ帳と履歴を書き換えない", async () => {
  const { api, snapshot, local, writes } = fixture();
  delete snapshot.responseMemos;
  delete snapshot.uploadHistory;
  await api.restoreSettingsBackup(snapshot, local);
  assert(!writes.includes("ResponseMemos"));
  assert(!writes.includes("UploadHistory"));
});

test("テーマ保存の失敗も一部成功として通知し、元のテーマを返す", async () => {
  const { api, snapshot, local } = fixture("ThemeSettings");
  const result = await api.restoreSettingsBackup(snapshot, local);
  assert.equal(result.fields.theme.value.old, "ThemeSettings");
  assert.match(result.message, /テーマ/);
});

test("各保存先の失敗を個別に報告し、残りの保存と読み戻しを完了する", async () => {
  const names = Object.keys(fixture().values);
  assert.equal(names.length, 16);
  for (const name of names) {
    const { api, snapshot, local, values, writes } = fixture(name);
    const before = values[name];
    const { result } = await api.restoreSettingsBackup(snapshot, local);
    assert.equal(result.saved, 15, name);
    assert.equal(result.writeFailures.length, 1, name);
    assert.equal(result.readFailures.length, 0, name);
    assert.equal(writes.length, 16, name);
    assert.equal(values[name], before, name);
  }
});
