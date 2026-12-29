/** アップロードの上限・失敗時の切替・中断・Web中継の拒否を実行する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

function fixture(fetch, platform = "android") {
  const timers = new Map();
  let id = 0;
  const upload = loadProjectModule(
    new URL("./uploadImage.ts", import.meta.url),
    {
      "react-native": { Platform: { OS: platform } },
      "expo-file-system": {
        File: class {
          size = 10;
        },
      },
      "@react-native-async-storage/async-storage": {},
      "@/functions/upload/uploadCredentialStorage": {},
    },
    {
      fetch,
      FormData,
      Blob,
      Error,
      setTimeout: (callback, ms) => {
        timers.set(++id, { callback, ms });
        return id;
      },
      clearTimeout: (key) => timers.delete(key),
    },
  );
  const input = { uri: "file:///synthetic.png", fileName: "synthetic.png", mimeType: "image/png", fileSize: 10 };
  const settings = { service: "auto", deleteRemoteOnHistoryDelete: false, gyazoAccessToken: "", imgbbApiKey: "" };
  return { ...upload, timers, input, settings };
}
test("自動選択は失敗した先から次へ進み、成功URLと失敗履歴を返す", async () => {
  const calls = [];
  const f = fixture(async (url) => {
    calls.push(url);
    if (calls.length === 1) throw Error("synthetic network error");
    return new Response("https://litter.catbox.moe/synthetic.png");
  });
  const result = await f.uploadImage(f.input, f.settings);
  assert.equal(calls.length, 2);
  assert.equal(result.url, "https://litter.catbox.moe/synthetic.png");
  assert.equal(result.failedServices.length, 1);
  assert.equal(f.timers.size, 0);
});

test("画面を閉じた後に元の送信が失敗しても、次のサービスへ再送しない", async () => {
  let active = true;
  let failFirst;
  const calls = [];
  const f = fixture(async (url) => {
    calls.push(url);
    if (calls.length === 1)
      return new Promise((_, reject) => {
        failFirst = reject;
      });
    return new Response("https://litter.catbox.moe/synthetic.png");
  });
  const pending = f.uploadImage(f.input, f.settings, () => active);
  active = false;
  failFirst(Error("synthetic failure"));
  await assert.rejects(pending, (err) => !err.message.includes("synthetic failure"));
  assert.equal(calls.length, 1);
  assert.equal(f.timers.size, 0);
});
for (const [kind, maximum] of [
  ["image", 20],
  ["video", 100],
]) {
  test(`${kind}: 上限超過は通信せず拒否する`, async () => {
    let calls = 0;
    const f = fixture(async () => {
      calls++;
      throw Error("unexpected request");
    });
    await assert.rejects(
      f[kind === "image" ? "uploadImage" : "uploadVideo"](
        { ...f.input, fileSize: maximum * 1024 * 1024 + 1 },
        f.settings,
      ),
      new RegExp(`${maximum}MB`),
    );
    assert.equal(calls, 0);
    assert.equal(f.timers.size, 0);
  });
}
test("無応答を中断して次のサービスへ進み、タイマーをすべて解放する", async () => {
  let count = 0;
  let firstSignal;
  const f = fixture(async (_url, options) => {
    count++;
    if (count === 1) {
      firstSignal = options.signal;
      return new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(Error("aborted"))));
    }
    return new Response("https://litter.catbox.moe/synthetic.png");
  });
  const pending = f.uploadImage(f.input, f.settings);
  assert.equal(f.timers.size, 1);
  const timeout = [...f.timers.values()][0];
  assert.equal(timeout.ms, 21000);
  timeout.callback();
  const result = await pending;
  assert.equal(firstSignal.aborted, true);
  assert.equal(result.failedServices.length, 1);
  assert.equal(f.timers.size, 0);
});

function serverFixture(upstreamBody = '{"ok":true}') {
  const calls = [];
  const module = loadProjectModule(
    new URL("../../app/upload+api.ts", import.meta.url),
    {},
    {
      Request,
      Response,
      Headers,
      Blob,
      FormData,
      AbortSignal,
      fetch: async (...args) => {
        calls.push(args);
        return new Response(upstreamBody);
      },
    },
  );
  function request({
    origin = "https://example.test",
    service = "gyazo",
    length = "100",
    site = "same-origin",
    file = new Blob(["synthetic"], { type: "image/png" }),
    credential = "test-token",
  } = {}) {
    let reads = 0;
    const headers = new Headers({ origin, "sec-fetch-site": site });
    if (length !== null) headers.set("content-length", length);
    const form = new FormData();
    form.set("file", file);
    form.set("credential", credential);
    const request = new Request(`https://example.test/upload?service=${service}`, {
      method: "POST",
      headers,
      body: form,
    });
    const getReader = request.body.getReader.bind(request.body);
    request.body.getReader = (...args) => {
      reads++;
      return getReader(...args);
    };
    request.reads = () => reads;
    return request;
  }
  return { ...module, calls, request };
}
for (const [label, options, status] of [
  ["他オリジン", { origin: "https://other.test" }, 403],
  ["cross-site", { site: "cross-site" }, 403],
  ["匿名サービス", { service: "catbox" }, 400],
  ["サイズなし", { length: null }, 411],
  ["不正サイズ", { length: "abc" }, 411],
  ["ゼロサイズ", { length: "0" }, 400],
  ["過大サイズ", { length: String(22 * 1024 * 1024) }, 413],
]) {
  test(`Web中継は${label}をフォーム読込前に拒否する`, async () => {
    const f = serverFixture();
    const request = f.request(options);
    assert.equal((await f.POST(request)).status, status);
    assert.equal(request.reads(), 0);
    assert.equal(f.calls.length, 0);
  });
}
for (const [label, options, status] of [
  ["画像以外", { file: new Blob(["synthetic"], { type: "video/mp4" }) }, 415],
  ["認証なし", { credential: "" }, 400],
  ["空ファイル", { file: new Blob([]) }, 400],
]) {
  test(`Web中継は${label}を外部へ送信しない`, async () => {
    const f = serverFixture();
    assert.equal((await f.POST(f.request(options))).status, status);
    assert.equal(f.calls.length, 0);
  });
}
test("Web中継は認証付き画像だけを固定のAPIへ送り、安全な応答ヘッダーを返す", async () => {
  const f = serverFixture();
  const response = await f.POST(f.request());
  assert.equal(response.status, 200);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][0], "https://upload.gyazo.com/api/upload");
  assert.equal(f.calls[0][1].redirect, "error");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("アップロード結果に認証情報や標準外ポートを含むURLを採用しない", async () => {
  for (const authority of ["user:password@files.catbox.moe", "files.catbox.moe:8080"]) {
    const f = fixture(async () => new Response(`https://${authority}/image.png`));
    await assert.rejects(f.uploadImage(f.input, { ...f.settings, service: "catbox" }));
  }
});

test("Web中継はGyazoの応答本文を256KiBまで受け付ける", async () => {
  for (const [size, status] of [
    [256 * 1024, 200],
    [256 * 1024 + 1, 502],
  ]) {
    const f = serverFixture(new Uint8Array(size));
    const response = await f.POST(f.request());
    assert.equal(response.status, status);
    if (status === 200) assert.equal((await response.arrayBuffer()).byteLength, size);
  }
});

test("直接送信は転送・Cookieを無効化し、応答や例外の秘密をエラー表示に含めない", async () => {
  for (const mode of ["error", "oversize", "failure"]) {
    let options;
    const f = fixture(async (_url, init) => {
      options = init;
      if (mode === "failure") throw new Error("API_KEY_TEST");
      if (mode === "oversize") return new Response(`https://files.catbox.moe/${"x".repeat(256 * 1024)}`);
      return new Response("API_KEY_TEST", { status: 400 });
    });
    await assert.rejects(
      f.uploadImage(f.input, { ...f.settings, service: "catbox" }),
      (err) => !err.message.includes("API_KEY_TEST"),
    );
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
  }
});

test("Webで選択時の申告より実ファイルが大きい場合も送信前に拒否する", async () => {
  const f = fixture(async () => assert.fail("送信不可"), "web");
  await assert.rejects(
    f.uploadImage({ ...f.input, fileSize: 1, file: { size: 21 * 1024 * 1024 } }, f.settings),
    /20MB/,
  );
});
