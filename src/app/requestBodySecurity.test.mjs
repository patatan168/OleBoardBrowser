import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { loadProjectModule } from "../../scripts/helpers/loadProjectModule.mjs";
import { GET as proxyGet, POST as proxyPost } from "./proxy+api.ts";

test("投稿中継は同一オリジンのPOSTだけを上流へ転送する", async (t) => {
  const url = `https://example.test/proxy?url=${encodeURIComponent("https://example.5ch.net/test/bbs.cgi")}`;
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response("ok"));
  for (const headers of [
    {},
    { Origin: "null" },
    { Origin: "https://other.test", "Sec-Fetch-Site": "cross-site" },
    { Origin: "https://other.example.test", "Sec-Fetch-Site": "same-site" },
    { Origin: "https://example.test", "Sec-Fetch-Site": "cross-site" },
  ]) {
    const response = await proxyPost(new Request(url, { method: "POST", headers, body: "MESSAGE=test" }));
    assert.equal(response.status, 403);
  }
  assert.equal(upstream.mock.callCount(), 0);
  const headers = { Origin: "https://example.test", "Sec-Fetch-Site": "same-origin", "X-Ore-Cookie": "sid=test" };
  const response = await proxyPost(new Request(url, { method: "POST", headers, body: "MESSAGE=test" }));
  assert.equal(response.status, 200);
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(upstream.mock.calls[0].arguments[1].headers.Cookie, "sid=test");
});

test("公開取得はCookieを上流へ送り返さず、上流のCookieも公開しない", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", async () => {
    return new Response("ok", { headers: { "Set-Cookie": "sid=upstream" } });
  });
  const url = `https://example.test/proxy?url=${encodeURIComponent("https://example.5ch.net/test/subject.txt")}`;
  const response = await proxyGet(new Request(url, { headers: { "X-Ore-Cookie": "sid=test" } }));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("X-Ore-Set-Cookie"), null);
  assert.equal(upstream.mock.calls[0].arguments[1].headers.Cookie, undefined);
});

/** 申告サイズを超えて送信し続ける要求と、受信中断の観測値を作る。 */
function oversizedRequest(url, chunkSize, headers = {}) {
  let canceled = false;
  const request = new Request(url, {
    method: "POST",
    headers: { "content-length": "1", ...headers },
    duplex: "half",
    body: new ReadableStream({
      pull(controller) {
        controller.enqueue(new Uint8Array(chunkSize));
      },
      cancel() {
        canceled = true;
      },
    }),
  });
  return { request, canceled: () => canceled };
}

/** OS境界を持たないアップロードAPIを、通信だけ差し替えて実行する。 */
function uploadApi(fetch) {
  return loadProjectModule(
    new URL("./upload+api.ts", import.meta.url),
    {},
    {
      Request,
      Response,
      Headers,
      Blob,
      FormData,
      AbortSignal,
      fetch,
    },
  );
}

test("投稿中継はサイズ申告なしでも受信中に上限超過を拒否し、上流へ送らない", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw Error("unexpected fetch");
  };
  try {
    const f = oversizedRequest(
      "https://example.test/proxy?url=https%3A%2F%2Fexample.5ch.net%2Ftest%2Fbbs.cgi",
      128 * 1024,
      { origin: "https://example.test" },
    );
    f.request.headers.delete("content-length");
    const response = await proxyPost(f.request);
    assert.equal(response.status, 413);
    assert.equal(f.canceled(), true);
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

for (const method of ["POST", "DELETE"]) {
  test(`${method}: アップロード中継は小さな申告値でも実際の過大本文を拒否する`, async () => {
    let calls = 0;
    const api = uploadApi(async () => {
      calls++;
      throw Error("unexpected fetch");
    });
    const f = oversizedRequest("https://example.test/upload?service=gyazo", method === "POST" ? 1024 * 1024 : 8192, {
      origin: "https://example.test",
    });
    const response = await api[method](f.request);
    assert.equal(response.status, 413);
    assert.equal(f.canceled(), true);
    assert.equal(calls, 0);
  });
}

for (const method of ["POST", "DELETE"]) {
  test(`${method}: 実HTTPの307応答へ認証情報・画像を再送しない`, async () => {
    const received = [];
    const server = createServer((request, response) => {
      received.push(request.url);
      request.resume();
      response.writeHead(307, { Location: "/capture" });
      response.end();
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const endpoint = `http://127.0.0.1:${server.address().port}/upload`;
      const api = uploadApi((_url, options) => fetch(endpoint, options));
      const form = new FormData();
      form.set("credential", "synthetic-token");
      form.set("imageId", "synthetic123");
      form.set("file", new Blob(["synthetic-image"], { type: "image/png" }));
      const request = new Request("https://example.test/upload?service=gyazo", {
        method,
        headers: { origin: "https://example.test", "content-length": "1000" },
        body: form,
      });
      const result = await api[method](request);
      assert.equal(result.status, 502);
      assert.deepEqual(received, ["/upload"]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
}
