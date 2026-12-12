/** 表示対象と遠隔削除先を照合し、履歴の取り込みで削除先が変わらないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("表示URLが示すGyazo画像に限り、確認画面と削除処理が同じ判断をする", async () => {
  const calls = [];
  const api = loadProjectModule(
    new URL("./deleteUploadedImage.ts", import.meta.url),
    {
      "react-native": { Platform: { OS: "android" } },
    },
    {
      fetch: async (url) => {
        calls.push(url);
        return new Response(null, { status: 204 });
      },
    },
  );
  const settings = { deleteRemoteOnHistoryDelete: true, gyazoAccessToken: "synthetic" };
  const entry = { serviceId: "gyazo", url: "https://i.gyazo.com/image123.png" };
  for (const extra of [
    { remoteDeleteKey: "other123" },
    { url: "https://example.test/image123.png", remoteDeleteKey: "image123" },
    { url: "https://i.gyazo.com/thumb/image123.png" },
    { url: "https://i.gyazo.com:8080/image123.png" },
    { retentionUnknown: true },
  ]) {
    assert.equal(api.canDeleteUploadedImage({ ...entry, ...extra }, settings), false);
    assert.equal(await api.deleteUploadedImage({ ...entry, ...extra }, settings), false);
  }
  assert.deepEqual(calls, []);
  for (const extra of [{}, { remoteDeleteKey: "image123" }]) {
    assert.equal(await api.deleteUploadedImage({ ...entry, ...extra }, settings), true);
  }
  assert.deepEqual(calls, Array(2).fill("https://api.gyazo.com/api/images/image123"));
});
