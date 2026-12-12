/** 全文取得の圧縮交渉と、バイト範囲・サイズ確認の非圧縮維持を検証する。 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { GET, HEAD } from "./proxy+api.ts";

const target = "https://example.5ch.net/test/subject.txt";

test("全文GETは圧縮をFetchへ任せ、Rangeと明示identityとHEADは非圧縮を維持する", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (_url, init) => {
    calls.push(init);
    return new Response(null, { headers: { "content-length": "100" } });
  };
  try {
    const request = (url, headers = {}) =>
      new Request(`https://example.test/proxy?url=${encodeURIComponent(url)}`, { headers });
    await GET(request(target));
    assert.equal(calls.at(-1).headers["Accept-Encoding"], undefined);
    await GET(request(target, { Range: "bytes=100-" }));
    assert.equal(calls.at(-1).headers["Accept-Encoding"], "identity");
    assert.equal(calls.at(-1).headers.Range, "bytes=100-");
    await GET(request(target, { "Accept-Encoding": "identity" }));
    assert.equal(calls.at(-1).headers["Accept-Encoding"], "identity");
    const head = await HEAD(request("https://files.catbox.moe/test.jpg"));
    assert.equal(calls.at(-1).headers["Accept-Encoding"], "identity");
    assert.equal(head.headers.get("content-length"), "100");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("実HTTPのgzip本文を展開して中継し、圧縮時のContent-Lengthを転送しない", async () => {
  const originalFetch = globalThis.fetch;
  const body = "123.dat<>スレッド一覧 (10)\n".repeat(100);
  const compressed = gzipSync(body);
  let acceptEncoding;
  const server = createServer((request, response) => {
    acceptEncoding = request.headers["accept-encoding"];
    response.writeHead(200, {
      "Content-Encoding": "gzip",
      "Content-Length": String(compressed.byteLength),
    });
    response.end(compressed);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const localUrl = `http://127.0.0.1:${server.address().port}/subject.txt`;
  globalThis.fetch = (_url, init) => originalFetch(localUrl, init);
  try {
    const response = await GET(new Request(`https://example.test/proxy?url=${encodeURIComponent(target)}`));
    assert.match(acceptEncoding, /gzip/u);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-encoding"), null);
    assert.equal(response.headers.get("content-length"), null);
    assert.equal(await response.text(), body);
  } finally {
    globalThis.fetch = originalFetch;
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test("Catbox中継は配信元の保存条件と期限を守り、Cookie付き応答を共有しない", async (t) => {
  let upstream = {};
  t.mock.method(globalThis, "fetch", async () => new Response(null, { headers: upstream }));
  const request = new Request("https://app.test/proxy?url=https://files.catbox.moe/photo.png");
  for (const policy of ["no-store", "private, max-age=30", "public, max-age=60, must-revalidate"]) {
    upstream = { "Cache-Control": policy, Date: "Tue, 01 Dec 2026 10:00:00 GMT", Age: "40", Vary: "Accept-Encoding" };
    const response = await GET(request);
    assert.equal(response.headers.get("cache-control"), policy);
    assert.equal(response.headers.get("age"), "40");
    assert.equal(response.headers.get("date"), upstream.Date);
    assert.equal(response.headers.get("vary"), upstream.Vary);
  }
  for (const headers of [
    {},
    { "Set-Cookie": "session=example", "Cache-Control": "public" },
    { Vary: "Cookie", "Cache-Control": "public" },
  ]) {
    upstream = headers;
    const response = await GET(request);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("set-cookie"), null);
  }
});
