/** Androidの新旧native・iOSで保存先と要求ヘッダーを保ち、通信失敗を再送しない。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

function load(platform, nativeModule) {
  const calls = [];
  const destination = { uri: "file:///cache/image.png" };
  const module = loadTypeScriptModule(new URL("./downloadMediaFile.native.ts", import.meta.url), {
    "expo-file-system": {
      File: {
        downloadFileAsync: async (...args) => {
          calls.push(args);
          return destination;
        },
      },
    },
    "expo-modules-core": { requireOptionalNativeModule: () => nativeModule },
    "react-native": { Platform: { OS: platform } },
  });
  return { ...module, calls, destination };
}

test("Androidの画像保存はネイティブHTTP/3取得へヘッダーとキャッシュ保存先を渡す", async () => {
  const calls = [];
  const module = load("android", { downloadFileAsync: async (...args) => calls.push(args) });
  const headers = { "User-Agent": "fixture", Referer: "https://example.test/" };
  const result = await module.downloadMediaFile("https://example.test/image.png", module.destination, headers);
  assert.equal(result, module.destination);
  assert.deepEqual(calls[0], ["https://example.test/image.png", module.destination.uri, headers]);
  assert.equal(module.calls.length, 0);
});

test("Androidの取得失敗をExpo通信で再送せず、そのまま通知する", async () => {
  const failure = new Error("download failed");
  const module = load("android", {
    downloadFileAsync: async () => {
      throw failure;
    },
  });
  await assert.rejects(module.downloadMediaFile("https://example.test/image.png", module.destination), failure);
  assert.equal(module.calls.length, 0);
});

for (const platform of ["android", "ios"]) {
  test(`${platform}の旧nativeでは既存のExpo保存と置換動作を維持する`, async () => {
    const module = load(platform, {});
    const headers = { Referer: "https://example.test/" };
    assert.equal(
      await module.downloadMediaFile("https://example.test/image.png", module.destination, headers),
      module.destination,
    );
    assert.equal(module.calls[0][0], "https://example.test/image.png");
    assert.equal(module.calls[0][1], module.destination);
    assert.equal(module.calls[0][2].headers, headers);
    assert.equal(module.calls[0][2].idempotent, true);
  });
}

test("Androidの再取得にも画像用の通信を使い、動画保存は従来の通信を使う", async () => {
  const calls = [];
  const module = load("android", {
    downloadImageFileAsync: async () => calls.push("image"),
    downloadFileAsync: async () => calls.push("video"),
  });
  const url = "https://example.test/media";
  await module.downloadMediaFile(url, module.destination);
  await module.downloadMediaFile(url, module.destination, {}, "image");
  await module.downloadMediaFile(url, module.destination, {}, "video");
  assert.deepEqual(calls, ["image", "image", "video"]);
});

test("Androidのサムネイル再取得はGETにサイズ制限を渡し、失敗時は別経路で再送しない", async () => {
  const calls = [];
  const module = load("android", {
    downloadPreviewFileAsync: async (...args) => {
      calls.push(args);
      throw new Error("HTTP 410");
    },
    downloadImageFileAsync: async () => calls.push("unexpected"),
  });
  const url = "https://example.test/expired.jpg";
  const headers = { "User-Agent": "fixture" };
  assert.equal(module.checksPreviewSizeOnDownload, true);
  await assert.rejects(
    module.downloadMediaFile(url, module.destination, headers, "image", {
      maximumBytes: 1024,
      allowUnknownSize: false,
    }),
    /410/,
  );
  assert.deepEqual(calls, [[url, module.destination.uri, headers, 1024, false]]);
  assert.equal(load("android", {}).checksPreviewSizeOnDownload, false);
});
