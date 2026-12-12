/** 実ストレージ境界を差し替え、壊れた保存値と複数領域への保存失敗を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as boardDisplay from "../board/boardDisplay.ts";
import * as urlPolicy from "../common/externalUrlPolicy.ts";
import * as storedJson from "../common/parseStoredSettingsJson.ts";
import * as serial from "../common/serialTaskQueue.ts";

function moduleAt(path, value, extra = {}) {
  if (
    [
      "../ng/ngRuleStorage.ts",
      "../backgroundDat/backgroundDatSettings.ts",
      "../notification/notificationSettings.ts",
    ].includes(path)
  ) {
    return loadProjectModule(new URL(path, import.meta.url), {
      "@react-native-async-storage/async-storage": { getItem: async () => value },
    });
  }
  return loadTypeScriptModule(new URL(path, import.meta.url), {
    "@react-native-async-storage/async-storage": { getItem: async () => value, setItem: async () => {} },
    "@/functions/upload/uploadCredentialStorage": {
      loadUploadCredentialsValue: async () => "",
      saveUploadCredentialsValue: async () => {},
    },
    "@/functions/common/externalUrlPolicy": urlPolicy,
    "../board/boardDisplay.ts": boardDisplay,
    "./boardDisplay.ts": boardDisplay,
    "../common/parseStoredSettingsJson.ts": storedJson,
    "../common/serialTaskQueue.ts": serial,
    ...extra,
  });
}
for (const [path, method] of [
  ["../upload/uploadSettings.ts", "loadUploadSettings"],
  ["../board/favoriteBoards.ts", "loadFavoriteBoards"],
  ["../backgroundDat/backgroundDatSettings.ts", "loadBackgroundDatSettings"],
  ["../notification/notificationSettings.ts", "loadNotificationSettings"],
  ["../ng/ngRuleStorage.ts", "loadNgRules"],
  ["../thread/responseAliasStorage.ts", "loadResponseAliases"],
]) {
  test(`${method}は破損JSONを初期値へ変換しない`, async () => {
    const api = moduleAt(path, "{BROKEN_PRIVATE");
    await assert.rejects(
      api[method](),
      (e) => /保存データを読み込めません/.test(e.message) && !e.message.includes("BROKEN_PRIVATE"),
    );
  });
  test(`${method}は未保存時の初期値を維持する`, async () => {
    const api = moduleAt(path, null);
    assert.ok(await api[method]());
  });
}
test("認証情報の破損を空文字として扱わない", async () => {
  const api = moduleAt("../upload/uploadSettings.ts", "{}", {
    "@/functions/upload/uploadCredentialStorage": { loadUploadCredentialsValue: async () => "{SECRET_BROKEN" },
  });
  await assert.rejects(
    api.loadUploadSettings(),
    (e) => /保存データを読み込めません/.test(e.message) && !e.message.includes("SECRET_BROKEN"),
  );
});
/** 古い公開設定とデバイス認証情報を持つ保存先に、読み書きの競合と失敗を注入する。 */
function uploadFixture({ beforeCredentials = async () => {}, beforeSettings = async () => {} } = {}) {
  let settings = JSON.stringify({ service: "gyazo", deleteRemoteOnHistoryDelete: true });
  let credentials = JSON.stringify({ gyazoAccessToken: "old", imgbbApiKey: "" });
  const writes = [];
  const api = moduleAt("../upload/uploadSettings.ts", settings, {
    "@react-native-async-storage/async-storage": {
      getItem: async () => settings,
      setItem: async (_key, value) => {
        await beforeSettings(value);
        settings = value;
        writes.push("settings");
      },
    },
    "@/functions/upload/uploadCredentialStorage": {
      loadUploadCredentialsValue: async () => credentials,
      saveUploadCredentialsValue: async (value) => {
        await beforeCredentials(value);
        credentials = value;
        writes.push("credentials");
      },
    },
  });
  return { api, writes };
}

test("認証情報の保存失敗時は公開設定を書き換えない", async () => {
  const { api, writes } = uploadFixture({
    beforeCredentials: async () => {
      throw Error("secure storage");
    },
  });
  await assert.rejects(api.saveUploadSettings(api.DEFAULT_UPLOAD_SETTINGS), /secure storage/);
  assert.deepEqual(writes, []);
  assert.equal((await api.loadUploadSettings()).service, "gyazo");
});

test("公開設定の保存失敗時に認証情報を元へ戻してから後続の読込を許可する", async () => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  const { api, writes } = uploadFixture({
    beforeSettings: () => {
      entered.resolve();
      return gate.promise;
    },
  });
  const save = assert.rejects(api.saveUploadSettings(api.DEFAULT_UPLOAD_SETTINGS), /disk/u);
  await entered.promise;
  const read = api.loadUploadSettings();
  gate.reject(Error("disk"));
  await save;
  assert.equal((await read).gyazoAccessToken, "old");
  assert.deepEqual(writes, ["credentials", "credentials"]);
});

test("バックアップ復元は先行編集後の端末認証情報でサービスを判定し、認証情報を書き込まない", async () => {
  const { api, writes } = uploadFixture();
  const save = api.saveUploadSettings({ ...api.DEFAULT_UPLOAD_SETTINGS, imgbbApiKey: "new" });
  const restore = api.restoreUploadSettings({ service: "imgbb", deleteRemoteOnHistoryDelete: false });
  await save;
  const value = await restore;
  assert.equal(value.imgbbApiKey, "new");
  assert.equal(value.service, "imgbb");
  assert.deepEqual(writes, ["credentials", "settings", "settings"]);
});

test("復元先に必要な認証情報がなければ自動選択で保存する", async () => {
  const { api, writes } = uploadFixture();
  const value = await api.restoreUploadSettings({ service: "imgbb", deleteRemoteOnHistoryDelete: false });
  assert.equal(value.service, "auto");
  assert.equal(value.gyazoAccessToken, "old");
  assert.deepEqual(writes, ["settings"]);
});

for (const [path, method, value] of [
  ["../upload/uploadSettings.ts", "loadUploadSettings", "[]"],
  ["../board/favoriteBoards.ts", "loadFavoriteBoards", "{}"],
  ["../backgroundDat/backgroundDatSettings.ts", "loadBackgroundDatSettings", "[]"],
  ["../notification/notificationSettings.ts", "loadNotificationSettings", "null"],
  ["../ng/ngRuleStorage.ts", "loadNgRules", "{}"],
  ["../thread/responseAliasStorage.ts", "loadResponseAliases", "null"],
]) {
  test(`${method}は異なる種類のJSONを設定なしとみなさない`, async () => {
    const api = moduleAt(path, value);
    await assert.rejects(api[method](), /保存データを読み込めません/);
  });
}

test("お気に入り板の項目除外と重複整理は有効な配列の読込で維持する", async () => {
  const api = moduleAt(
    "../board/favoriteBoards.ts",
    JSON.stringify([
      null,
      {},
      { name: "old", url: "https://example.invalid/a" },
      { name: " new ", url: "https://example.invalid/a/" },
      { name: "", url: "https://example.invalid/b/" },
    ]),
  );
  assert.equal(
    JSON.stringify(await api.loadFavoriteBoards()),
    JSON.stringify([{ name: "new", url: "https://example.invalid/a/" }]),
  );
});

test("お気に入り板の空文字は未保存として扱わない", async () => {
  await assert.rejects(moduleAt("../board/favoriteBoards.ts", "").loadFavoriteBoards(), /保存データを読み込めません/u);
});

for (const failed of [false, true]) {
  test(`お気に入り板の読み込みは先行する保存の${failed ? "失敗" : "成功"}を待つ`, async () => {
    const before = [{ name: "前の板", url: "https://example.invalid/before/" }];
    const after = [{ name: "次の板", url: "https://example.invalid/after/" }];
    const started = Promise.withResolvers();
    const release = Promise.withResolvers();
    let stored = JSON.stringify(before);
    let reads = 0;
    const api = moduleAt("../board/favoriteBoards.ts", stored, {
      "@react-native-async-storage/async-storage": {
        getItem: async () => {
          reads++;
          return stored;
        },
        setItem: async (_key, value) => {
          started.resolve();
          await release.promise;
          if (failed) throw new Error("disk");
          stored = value;
        },
      },
    });
    const write = api.saveFavoriteBoards(after);
    const settled = failed ? assert.rejects(write, /disk/u) : write;
    await started.promise;
    const read = api.loadFavoriteBoards();
    await new Promise((resolve) => setImmediate(resolve));
    const readsBeforeWrite = reads;
    release.resolve();
    await settled;
    assert.equal(JSON.stringify(await read), JSON.stringify(failed ? before : after));
    assert.equal(readsBeforeWrite, 0);
  });
}
