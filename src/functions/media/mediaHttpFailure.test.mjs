import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as http from "./mediaHttpFailure.ts";

test("メディアのHTTP応答とSDKエラーだけを判定し、ファイル名や対象外のエラーは除く", () => {
  for (const reason of [
    { status: 403 },
    { message: "Source error Response code: 403" },
    { status: 404 },
    new http.MediaHttpError(503, "サービスを利用できません"),
    "HTTP 503",
    { responseCode: 410 },
    { error: "invalid status code (404)" },
    new Error("HTTP/1.1 410 Gone"),
  ]) {
    assert.equal(http.shouldStopMediaAutoRetry(reason), true);
  }
  for (const reason of [
    null,
    "https://example.test/404.jpg",
    "HTTP 405",
    { statusCode: 429 },
    new http.MediaHttpError(429, "HTTP 503という文字列を含む説明"),
    "HTTP 500",
    "HTTP 502",
    "timeout 410 ms",
    "HTTP 4040",
  ]) {
    assert.equal(http.shouldStopMediaAutoRetry(reason), false);
  }
});

test("Web一括保存では自動再試行対象外の画像・動画を別画面で再取得せず失敗として数える", async () => {
  let opened = 0;
  const statuses = [403, 404, 410, 503];
  const { saveMediaBatch } = loadTypeScriptModule(
    new URL("./saveMedia.web.ts", import.meta.url),
    {
      "@/functions/media/mediaHttpFailure": http,
      "@/functions/media/mediaFileName": { getMediaFileName: () => "file" },
      "@/functions/media/mediaRequestUrl": { getMediaRequestUrl: (url) => url },
    },
    {
      fetch: async () => new Response(null, { status: statuses.shift() }),
      document: {
        createElement() {
          opened++;
          throw new Error("unexpected");
        },
      },
    },
  );
  const result = await saveMediaBatch(
    statuses.map((status) => ({ previewUrl: status % 2 ? "video.mp4" : "image.jpg" })),
    {},
  );
  assert.equal(result.failed, 4);
  assert.equal(statuses.length, 0);
  assert.equal(opened, 0);
});
