/** DATがないスレッドの全文・差分更新・再読込で閲覧ページの全レスを使う。 */

import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import * as bbsThreadLocation from "../board/bbsThreadLocation.ts";
import { readResponseBytes } from "../common/readResponseBytes.ts";
import * as datByteRange from "./datByteRange.ts";
import * as datPreviewBoundaries from "./datPreviewBoundaries.ts";
import { DatTextDecoder } from "./datTextDecoder.ts";
import { htmlFixture } from "./fixtures/readCgiFixture.mjs";
import * as readCgi from "./readCgiDat.ts";

export function createFetchDatFixture(fetchResponse, dependencyOverrides = {}) {
  const { "@/functions/common/fetchText": fetchTextOverrides, ...moduleOverrides } = dependencyOverrides;
  const decodeTextBuffer = fetchTextOverrides?.decodeTextBuffer ?? ((bytes) => new TextDecoder().decode(bytes));
  const calls = [];
  const request = async (url, headers, signal) => {
    calls.push({ url, headers, signal });
    return fetchResponse(url, headers, signal);
  };
  const module = loadProjectModule(
    new URL("./fetchDat.ts", import.meta.url),
    {
      "@/functions/board/bbsThreadLocation": bbsThreadLocation,
      "@/functions/board/eddist": { getEddistDatUrl: () => null },
      "@/functions/board/machi": { getMachiOfflawUrl: () => null },
      "@/functions/board/shitaraba": { getShitarabaRawModeUrl: () => null },
      "@/functions/common/fetchText": {
        fetchStreamingResource: request,
        fetchResource: (url, headers, _cache, signal) => request(url, headers, signal),
        getLegacyTextEncoding: () => "Shift_JIS",
        decodeTextBuffer,
        decodeBoardText: (bytes, encoding) => ({ text: decodeTextBuffer(bytes, encoding), encoding }),
        createDatTextDecoder: () => null,
        getDatTransferMetadata: (response) => dependencyOverrides.transferMetadata?.(response) ?? null,
        getDatTransferProgress: (response) => dependencyOverrides.transferProgress?.(response) ?? null,
        ...fetchTextOverrides,
      },
      "@/functions/common/readResponseBytes": { readResponseBytes: async (r) => new Uint8Array(await r.arrayBuffer()) },
      "@/functions/common/waitForResponse": { RESPONSE_HEADER_INACTIVITY_TIMEOUT_MS: 60000 },
      "@/functions/dat/datByteRange": datByteRange,
      "@/functions/dat/datPreviewBoundaries": datPreviewBoundaries,
      "@/functions/dat/readCgiDat": readCgi,
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout: () => {} },
      ...moduleOverrides,
    },
    { URL, performance, AbortController, AbortSignal },
  );
  return { ...module, calls };
}
const threadUrl = "https://rio2016.5ch.io/test/read.cgi/jasmine/1624540015/";
test("旧5chの閲覧URLとDAT直リンクは現行ホストから本文を取得する", async () => {
  const f = createFetchDatFixture(() => new Response("名前<><>日時<>本文<>題名\n"));
  for (const url of [
    "http://egg.5ch.net/test/read.cgi/mobile/9240230711/12",
    "https://egg.5ch.net/mobile/dat/9240230711.dat",
  ]) {
    const result = await f.fetchDatUpdate(url, 0);
    assert.equal(f.calls.at(-1).url, "https://egg.5ch.io/mobile/dat/9240230711.dat");
    assert.match(result.datText, /本文/u);
  }
  const external = "https://egg.5ch.net.example/mobile/dat/9240230711.dat";
  assert.equal(f.toDatUrl(external), external);
});

test("レス番号差分は圧縮を許可し、新着本文だけを追記する", async () => {
  for (const [moduleName, functionName] of [
    ["shitaraba", "getShitarabaRawModeUrl"],
    ["machi", "getMachiOfflawUrl"],
  ]) {
    const f = createFetchDatFixture(() => new Response("2<>名前<>本文\n"), {
      [`@/functions/board/${moduleName}`]: {
        [functionName]: (_url, range) => `https://example.test/raw?responses=${range ?? "all"}`,
      },
    });
    const update = await f.fetchDatUpdate(threadUrl, 100, "1<>名前<>旧本文\n");
    assert.equal(f.calls[0].url, "https://example.test/raw?responses=2-");
    assert.equal(f.calls[0].headers["Accept-Encoding"], undefined);
    assert.equal(f.calls[0].headers.Range, undefined);
    assert.equal(update.mode, "partial");
    assert.equal(update.datText, "2<>名前<>本文\n");
    assert.equal(update.byteLength, 100 + new TextEncoder().encode(update.datText).byteLength);
  }
});

test("番号付きDATは末尾の有効な番号だけを使い、CRLF・空行・不正な末尾を除外する", async () => {
  for (const cached of [
    "1<>本文\r\n1000<>本文\r\n\r\n",
    "1<>本文\n1000<>本文\n不正な行\n0<>無効\n",
    "1<>本文\n1000<>本文\n9007199254740992<>無効\n",
  ]) {
    const f = createFetchDatFixture(() => new Response("1001<>本文\n"), {
      "@/functions/board/shitaraba": {
        getShitarabaRawModeUrl: (_url, range) => `https://example.test/raw?responses=${range ?? "all"}`,
      },
    });
    await f.fetchDatUpdate(threadUrl, 100000, cached);
    assert.equal(f.calls[0].url, "https://example.test/raw?responses=1001-");
  }
});

test("バイト差分は圧縮なしのRangeを送り、サイズ不変なら更新なしを返す", async () => {
  const f = createFetchDatFixture(
    () =>
      new Response(null, {
        status: 416,
        headers: { "Content-Range": "bytes */100" },
      }),
  );
  const update = await f.fetchDatUpdate(threadUrl, 100, "保存済み本文\n");
  assert.equal(f.calls[0].headers.Range, "bytes=100-");
  assert.equal(f.calls[0].headers["Accept-Encoding"], "identity");
  assert.equal(update.mode, "not-modified");
  assert.equal(update.byteLength, 100);
});

test("DATが404なら閲覧HTMLを取得し、上流Rangeを使わない全文として返す", async () => {
  const f = createFetchDatFixture(
    (url) => new Response(url.endsWith(".dat") ? "" : htmlFixture, { status: url.endsWith(".dat") ? 404 : 200 }),
  );
  const controller = new AbortController();
  const first = await f.fetchDatUpdate(threadUrl, 0, "", controller.signal);
  assert.equal(first.mode, "full");
  assert.equal(first.byteLength, 0);
  assert.match(first.datText, /スレ&#12479;イ/u);
  assert.equal(f.calls[1].url, threadUrl);
  assert.equal(f.calls[1].signal, controller.signal);
  assert.equal(f.calls[1].headers.Range, undefined);
  assert.equal(await f.fetchDat(threadUrl), first.datText);
  const range = await f.fetchDatUpdate(threadUrl, 30, "古いDAT");
  assert.equal(range.datText, first.datText);
  const reopened = await f.fetchDatUpdate(threadUrl, first.byteLength, first.datText);
  assert.equal(reopened.mode, "full");
  assert.equal(f.calls.at(-2).headers.Range, undefined);
});

test("大きな末尾差分は本文読取前に中断し、圧縮可能な全文を一度だけ取得する", async () => {
  let rangeBodyRead = false;
  const fullText = "名前<><>日付<>本文<>タイトル\n".repeat(6000);
  const f = createFetchDatFixture((_url, headers) => {
    if (!headers.Range) return new Response(fullText);
    return {
      status: 206,
      ok: true,
      headers: new Headers({ "Content-Range": "bytes 32768-163839/163840" }),
      arrayBuffer: async () => {
        rangeBodyRead = true;
        throw new Error("差分本文を読んではいけない");
      },
    };
  });
  const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
  assert.equal(rangeBodyRead, false);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].signal.aborted, true);
  assert.equal(f.calls[1].headers.Range, undefined);
  assert.equal(f.calls[1].headers["Accept-Encoding"], undefined);
  assert.equal(f.calls[1].signal.aborted, false);
  assert.equal(update.mode, "full");
  assert.equal(update.datText, fullText);
  assert.equal(update.byteLength, new TextEncoder().encode(fullText).byteLength);
});

test("全文が非圧縮なら本文を追加受信せず、元の大きな差分を継続する", async () => {
  const tail = "x".repeat(131072);
  let fullBodyRead = false;
  const f = createFetchDatFixture((_url, headers) =>
    headers.Range
      ? new Response(tail, { status: 206, headers: { "Content-Range": "bytes 32768-163839/163840" } })
      : {
          status: 200,
          ok: true,
          headers: new Headers({ "Content-Length": "163840" }),
          arrayBuffer: async () => {
            fullBodyRead = true;
            throw new Error("追加の全文は読まない");
          },
        },
  );
  const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
  assert.equal(update.mode, "partial");
  assert.equal(update.datText, tail);
  assert.equal(update.byteLength, 163840);
  assert.equal(fullBodyRead, false);
  assert.equal(f.calls[0].signal.aborted, false);
  assert.equal(f.calls[1].signal.aborted, true);
});

test("ネイティブ転送情報でchunkedの非圧縮全文と差分より大きい圧縮全文を除外する", async () => {
  for (const transfer of [
    { contentEncoding: "identity", contentLength: null },
    { contentEncoding: "gzip", contentLength: 131072 },
    { contentEncoding: "zstd", contentLength: 160000 },
    { contentEncoding: "unknown", contentLength: 1000 },
  ]) {
    let fullBodyRead = false;
    const tail = "x".repeat(131072);
    const f = createFetchDatFixture(
      (_url, headers) =>
        headers.Range
          ? new Response(tail, { status: 206, headers: { "Content-Range": "bytes 32768-163839/163840" } })
          : {
              status: 200,
              ok: true,
              headers: new Headers(),
              arrayBuffer: async () => {
                fullBodyRead = true;
                throw new Error("不利な全文は読み取らない");
              },
            },
      { transferMetadata: (response) => (response.status === 200 ? transfer : null) },
    );
    const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
    assert.equal(update.mode, "partial");
    assert.equal(update.datText, tail);
    assert.equal(fullBodyRead, false);
    assert.equal(f.calls[0].signal.aborted, false);
    assert.equal(f.calls[1].signal.aborted, true);
  }
});

test("すでに受信完了した大きな差分には、圧縮全文の追加要求を出さない", async () => {
  const tail = "x".repeat(131072);
  const f = createFetchDatFixture(
    () => new Response(tail, { status: 206, headers: { "Content-Range": "bytes 32768-163839/163840" } }),
    { transferProgress: () => ({ receivedByteLength: 131072, complete: true }) },
  );
  const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
  assert.equal(update.mode, "partial");
  assert.equal(update.datText, tail);
  assert.equal(f.calls.length, 1);
});

test("受信完了済みのidentity差分は一括バッファを使い、ストリームを開き直さない", async () => {
  const tail = new TextEncoder().encode("tail\n");
  let bufferedReads = 0;
  const f = createFetchDatFixture(
    () => ({
      status: 206,
      ok: true,
      headers: new Headers({ "Content-Range": "bytes 100-104/105" }),
      body: {
        getReader: () => {
          throw new Error("完了済みのidentityはブリッジを一度だけ通す");
        },
      },
      arrayBuffer: async () => {
        bufferedReads++;
        return tail.buffer;
      },
    }),
    {
      transferMetadata: () => ({ contentEncoding: "identity", contentLength: 5 }),
      transferProgress: () => ({ receivedByteLength: 5, complete: true }),
      "@/functions/common/readResponseBytes": { readResponseBytes },
    },
  );
  const update = await f.fetchDatUpdate(threadUrl, 100, "cached\n");
  assert.equal(update.datText, "tail\n");
  assert.equal(update.byteLength, 105);
  assert.equal(bufferedReads, 1);
});

test("圧縮応答は転送完了済みでもストリームの展開失敗・無通信検出を維持する", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("complete\n"));
      controller.close();
    },
  });
  const f = createFetchDatFixture(
    () => ({
      status: 200,
      ok: true,
      headers: new Headers(),
      body: stream,
      arrayBuffer: async () => {
        throw new Error("圧縮本文のbuffered完了待ちは使わない");
      },
    }),
    {
      transferMetadata: () => ({ contentEncoding: "gzip", contentLength: 5 }),
      transferProgress: () => ({ receivedByteLength: 5, complete: true }),
      "@/functions/common/readResponseBytes": { readResponseBytes },
    },
  );
  const update = await f.fetchDatUpdate(threadUrl);
  assert.equal(update.datText, "complete\n");
  assert.equal(update.byteLength, 9);
});

test("HTTPキャッシュの大きな全文には圧縮プローブを追加しない", async () => {
  const text = "x".repeat(163840);
  const f = createFetchDatFixture(() => new Response(text, { headers: { "Content-Length": "163840" } }), {
    transferMetadata: () => ({ contentEncoding: "identity", contentLength: 0, fromCache: true }),
  });
  const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
  assert.equal(update.mode, "full");
  assert.equal(update.datText, text);
  assert.equal(f.calls.length, 1);
});

test("圧縮プローブのHTTPキャッシュが古いサイズなら、元の差分を継続する", async () => {
  const tail = "x".repeat(131072);
  const f = createFetchDatFixture(
    (_url, headers) =>
      headers.Range
        ? new Response(tail, { status: 206, headers: { "Content-Range": "bytes 32768-163839/163840" } })
        : new Response("older cached body\n"),
    {
      transferMetadata: (response) =>
        response.status === 200 ? { contentEncoding: "gzip", contentLength: 0, fromCache: true } : null,
    },
  );
  const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
  assert.equal(update.mode, "partial");
  assert.equal(update.datText, tail);
  assert.equal(f.calls[0].signal.aborted, false);
});

test("圧縮応答の到着までに元の受信が完了・進行した場合は、切替による残り通信を増やさない", async () => {
  for (const progressAfterProbe of [
    { receivedByteLength: 131072, complete: true },
    { receivedByteLength: 131000, complete: false },
  ]) {
    const tail = "x".repeat(131072);
    const f = createFetchDatFixture(
      (_url, headers) =>
        headers.Range
          ? new Response(tail, { status: 206, headers: { "Content-Range": "bytes 32768-163839/163840" } })
          : {
              status: 200,
              ok: true,
              headers: new Headers(),
              arrayBuffer: async () => {
                throw new Error("完了済み・残りが小さい差分を取り直さない");
              },
            },
      {
        transferProgress: () =>
          f.calls.length === 1 ? { receivedByteLength: 0, complete: false } : progressAfterProbe,
        transferMetadata: (response) =>
          response.status === 200 ? { contentEncoding: "gzip", contentLength: 100 } : null,
      },
    );
    const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
    assert.equal(update.mode, "partial");
    assert.equal(update.datText, tail);
    assert.equal(f.calls.length, 2);
    assert.equal(f.calls[0].signal.aborted, false);
    assert.equal(f.calls[1].signal.aborted, true);
  }
});

test("透過展開で消える圧縮206も転送情報から検出し、全文で更新位置を復元する", async () => {
  const f = createFetchDatFixture(
    (_url, headers) =>
      headers.Range
        ? {
            status: 206,
            ok: true,
            headers: new Headers({ "Content-Range": "bytes 100-199/200" }),
            arrayBuffer: async () => {
              throw new Error("圧縮されたバイトRangeは使わない");
            },
          }
        : new Response("complete\n"),
    {
      transferMetadata: (response) => (response.status === 206 ? { contentEncoding: "gzip", contentLength: 30 } : null),
    },
  );
  const update = await f.fetchDatUpdate(threadUrl, 100, "cached\n");
  assert.equal(update.mode, "full");
  assert.equal(update.byteLength, 9);
  assert.equal(f.calls[0].signal.aborted, true);
});

test("圧縮全文の応答開始失敗・HTTPエラーでは元の差分を捨てない", async () => {
  for (const fail of [
    () => {
      throw new Error("応答開始失敗");
    },
    () => new Response("", { status: 500 }),
  ]) {
    const tail = "x".repeat(131072);
    const f = createFetchDatFixture((_url, headers) =>
      headers.Range
        ? new Response(tail, { status: 206, headers: { "Content-Range": "bytes 32768-163839/163840" } })
        : fail(),
    );
    const update = await f.fetchDatUpdate(threadUrl, 32768, "cached\n");
    assert.equal(update.mode, "partial");
    assert.equal(update.datText, tail);
    assert.equal(f.calls[0].signal.aborted, false);
    assert.equal(f.calls[1].signal.aborted, true);
  }
});

test("小さな差分は追加リクエストなしでそのまま追記する", async () => {
  const f = createFetchDatFixture(
    () => new Response("tail\n", { status: 206, headers: { "Content-Range": "bytes 100-104/105" } }),
  );
  assert.deepEqual(JSON.parse(JSON.stringify(await f.fetchDatUpdate(threadUrl, 100, "cached\n"))), {
    mode: "partial",
    datText: "tail\n",
    encoding: "UTF-8",
    byteLength: 105,
  });
  assert.equal(f.calls.length, 1);
});

test("保存済みレスの描画待ち中も本文を受信し、描画後にだけ変換する", async () => {
  let release;
  const renderReady = new Promise((resolve) => {
    release = resolve;
  });
  let decoded = false;
  let bodyRead = false;
  const f = createFetchDatFixture(
    () => new Response("tail\n", { status: 206, headers: { "Content-Range": "bytes 100-104/105" } }),
    {
      "@/functions/common/readResponseBytes": {
        readResponseBytes: async (response) => {
          bodyRead = true;
          return new Uint8Array(await response.arrayBuffer());
        },
      },
      "@/functions/common/fetchText": {
        fetchStreamingResource: async () =>
          new Response("tail\n", { status: 206, headers: { "Content-Range": "bytes 100-104/105" } }),
        getLegacyTextEncoding: () => "Shift_JIS",
        getDatTransferMetadata: () => null,
        decodeTextBuffer: (bytes) => {
          decoded = true;
          return new TextDecoder().decode(bytes);
        },
      },
    },
  );
  const pending = f.fetchDatUpdate(threadUrl, 100, "cached\n", undefined, undefined, renderReady);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(bodyRead, true);
  assert.equal(decoded, false);
  release();
  assert.equal((await pending).datText, "tail\n");
  assert.equal(decoded, true);
});

test("描画待ち中の中断は、描画Promiseが未完了でも文字コード変換せず終了する", async () => {
  const controller = new AbortController();
  let decoded = false;
  const f = createFetchDatFixture(
    () => new Response("tail\n", { status: 206, headers: { "Content-Range": "bytes 100-104/105" } }),
    {
      "@/functions/common/fetchText": {
        fetchStreamingResource: async () =>
          new Response("tail\n", { status: 206, headers: { "Content-Range": "bytes 100-104/105" } }),
        getLegacyTextEncoding: () => "Shift_JIS",
        getDatTransferMetadata: () => null,
        decodeTextBuffer: () => {
          decoded = true;
          return "tail\n";
        },
      },
    },
  );
  const pending = f.fetchDatUpdate(threadUrl, 100, "cached\n", controller.signal, undefined, new Promise(() => {}));
  await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(decoded, false);
});

test("描画待ちがある全文は、既存の先行表示デコーダーを作らず描画後に変換する", async () => {
  const text = "本文\n".repeat(200000);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let decoderCreated = false;
  let decoded = false;
  let previewed = false;
  const request = async () =>
    new Response(text, { headers: { "Content-Length": String(new TextEncoder().encode(text).byteLength) } });
  const f = createFetchDatFixture(request, {
    "@/functions/common/fetchText": {
      fetchStreamingResource: request,
      getLegacyTextEncoding: () => "Shift_JIS",
      createDatTextDecoder: () => {
        decoderCreated = true;
        throw new Error("先行変換は不要");
      },
      decodeTextBuffer: (bytes) => {
        decoded = true;
        return new TextDecoder().decode(bytes);
      },
    },
  });
  const pending = f.fetchDatUpdate(
    threadUrl,
    0,
    "",
    undefined,
    () => {
      previewed = true;
    },
    gate,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(decoded, false);
  assert.equal(decoderCreated, false);
  release();
  assert.equal((await pending).datText, text);
  assert.equal(previewed, false);
});

test("レス番号差分とHTML復元も、保存済みレスの描画後に本文を変換する", async () => {
  for (const numbered of [true, false]) {
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    let decoded = false;
    const request = async (url) =>
      new Response(numbered ? "2<>新着本文\n" : url.endsWith(".dat") ? "" : htmlFixture, {
        status: !numbered && url.endsWith(".dat") ? 404 : 200,
      });
    const f = createFetchDatFixture(request, {
      ...(numbered
        ? {
            "@/functions/board/shitaraba": {
              getShitarabaRawModeUrl: (_url, range) => `https://example.test/raw?responses=${range ?? "all"}`,
            },
          }
        : {}),
      "@/functions/common/fetchText": {
        fetchStreamingResource: request,
        fetchResource: request,
        getLegacyTextEncoding: () => "Shift_JIS",
        getDatTransferMetadata: () => null,
        decodeTextBuffer: (bytes) => {
          decoded = true;
          return new TextDecoder().decode(bytes);
        },
      },
    });
    const pending = f.fetchDatUpdate(threadUrl, 100, "1<>保存本文\n", undefined, undefined, gate);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(decoded, false);
    release();
    const update = await pending;
    assert.equal(decoded, true);
    assert.equal(update.mode, numbered ? "partial" : "full");
  }
});

test("Rangeを無視するサーバーの大きな全文も、圧縮応答へ切り替える", async () => {
  let identityBodyRead = false;
  const f = createFetchDatFixture((_url, headers) =>
    headers.Range
      ? {
          status: 200,
          ok: true,
          headers: new Headers({ "Content-Length": "200000" }),
          arrayBuffer: async () => {
            identityBodyRead = true;
            throw new Error("非圧縮全文は読まない");
          },
        }
      : new Response("圧縮後の全文\n", { headers: { "Content-Encoding": "gzip" } }),
  );
  const update = await f.fetchDatUpdate(threadUrl, 100, "cached\n");
  assert.equal(update.mode, "full");
  assert.equal(update.datText, "圧縮後の全文\n");
  assert.equal(identityBodyRead, false);
  assert.equal(f.calls[0].signal.aborted, true);
});

test("不整合な206ヘッダーは本文を受信せず全文へ戻り、古い位置へ追記しない", async () => {
  for (const contentRange of ["bytes 101-199999/200000", "bytes 100-199998/200000", "bytes 100-199999/*", null]) {
    let invalidBodyRead = false;
    const f = createFetchDatFixture((_url, headers) =>
      headers.Range
        ? {
            status: 206,
            ok: true,
            headers: new Headers(contentRange ? { "Content-Range": contentRange } : {}),
            arrayBuffer: async () => {
              invalidBodyRead = true;
              throw new Error("不整合本文は読まない");
            },
          }
        : new Response("置換全文\n"),
    );
    const update = await f.fetchDatUpdate(threadUrl, 100, "cached\n");
    assert.equal(update.mode, "full");
    assert.equal(update.datText, "置換全文\n");
    assert.equal(invalidBodyRead, false);
    assert.equal(f.calls[0].signal.aborted, true);
    assert.equal(f.calls.length, 2);
  }
});

test("全文圧縮への切替で呼び出し元を中断せず、画面離脱の中断は再取得へ引き継ぐ", async () => {
  const controller = new AbortController();
  const f = createFetchDatFixture((_url, headers, signal) => {
    if (headers.Range)
      return new Response("", { status: 206, headers: { "Content-Range": "bytes 32768-163839/163840" } });
    assert.equal(controller.signal.aborted, false);
    controller.abort();
    assert.equal(signal.aborted, true);
    const error = new Error("中断");
    error.name = "AbortError";
    throw error;
  });
  await assert.rejects(f.fetchDatUpdate(threadUrl, 32768, "cached\n", controller.signal), { name: "AbortError" });
  assert.equal(f.calls.length, 2);
});

test("既知長のDATは最終chunkで先行表示せず、受信中だけ完全行を通知する", async () => {
  const bytes = new TextEncoder().encode("名前<><>日付<>あ😀本文<>タイトル\n".repeat(1400));
  for (const { chunkSize, knownLength, expectPreview } of [
    { chunkSize: 8192, knownLength: true, expectPreview: true },
    { chunkSize: bytes.length, knownLength: true, expectPreview: false },
    { chunkSize: bytes.length, knownLength: false, expectPreview: true },
  ]) {
    const previews = [];
    const f = createFetchDatFixture(
      () =>
        new Response(
          new ReadableStream({
            start(stream) {
              for (let offset = 0; offset < bytes.length; offset += chunkSize)
                stream.enqueue(bytes.subarray(offset, offset + chunkSize));
              stream.close();
            },
          }),
          { headers: knownLength ? { "Content-Length": String(bytes.length) } : undefined },
        ),
      { "@/functions/common/readResponseBytes": { readResponseBytes } },
    );
    const update = await f.fetchDatUpdate(threadUrl, 0, "", undefined, (text) => previews.push(text));
    assert.equal(update.datText, new TextDecoder().decode(bytes));
    assert.equal(previews.length > 0, expectPreview);
    for (const preview of previews) {
      assert.ok(update.datText.startsWith(preview));
      assert.ok(preview.endsWith("\n"));
      assert.ok(!preview.includes("�"));
    }
  }
});

test("途中通知を保留しても完全行の境界を保持し、再開時の最新区間と全文を変換する", async () => {
  const text = `名前<><>日付<>${"あ".repeat(200)}😀<>タイトル\r\n`.repeat(1800);
  const bytes = new TextEncoder().encode(text);
  const previews = [];
  let received = 0;
  let decodedBytes = 0;
  let scannedBytes = 0;
  const resumeAt = 512 * 1024;
  const fixture = createFetchDatFixture(
    () => new Response(bytes, { headers: { "Content-Length": String(bytes.length) } }),
    {
      "@/functions/dat/datPreviewBoundaries": {
        ...datPreviewBoundaries,
        scanDatPreviewBoundaries: (state, chunk, end, targets) => {
          if (previews.length > 0 && received < resumeAt) assert.fail("保留中の改行を走査した");
          assert.equal(end, scannedBytes + chunk.length);
          scannedBytes = end;
          datPreviewBoundaries.scanDatPreviewBoundaries(state, chunk, end, targets);
        },
      },
      "@/functions/common/readResponseBytes": {
        readResponseBytes: async (_response, _signal, _timeout, onChunk) => {
          for (let offset = 0; offset < bytes.length; offset += 16_384) {
            const chunk = bytes.subarray(offset, offset + 16_384);
            received += chunk.byteLength;
            onChunk(chunk, received);
          }
          return bytes;
        },
      },
      "@/functions/common/fetchText": {
        createDatTextDecoder: () =>
          new DatTextDecoder((chunk) => {
            if (previews.length > 0 && received < resumeAt) assert.fail("保留中の本文を変換した");
            decodedBytes += chunk.byteLength;
            return { text: new TextDecoder("utf-8", { fatal: true }).decode(chunk), utf8: true };
          }),
      },
    },
  );
  const update = await fixture.fetchDatUpdate(threadUrl, 0, "", undefined, (preview) => {
    previews.push({ preview, received });
    return () => received >= resumeAt;
  });
  assert.ok(previews.length >= 2);
  assert.equal(previews[1].received, resumeAt);
  assert.ok(scannedBytes >= resumeAt);
  for (const { preview } of previews) assert.ok(preview.endsWith("\r\n") && text.startsWith(preview));
  assert.equal(update.datText, text);
  assert.equal(decodedBytes, bytes.length);
});
test("通常DAT成功時・非対応ホスト・403や通信中断で閲覧ページを追加取得しない", async () => {
  const ok = createFetchDatFixture(() => new Response("名前<><>日付<>本文<>タイトル\n"));
  assert.match((await ok.fetchDatUpdate(threadUrl, 0)).datText, /タイトル/u);
  assert.equal(ok.calls.length, 1);
  for (const [url, status] of [
    [threadUrl, 403],
    ["https://bbs.jpnkn.com/test/read.cgi/nijifunbbs/1765854797/", 404],
  ]) {
    const f = createFetchDatFixture(() => new Response("", { status }));
    await assert.rejects(f.fetchDatUpdate(url, 0), new RegExp(`HTTP ${status}`));
    assert.equal(f.calls.length, 1);
  }
  const f = createFetchDatFixture(() => {
    throw new Error("aborted");
  });
  await assert.rejects(f.fetchDatUpdate(threadUrl, 0), /aborted/u);
  assert.equal(f.calls.length, 1);
});

test("初回取得と本文だけの取得は、不要なHTTPエラー本文の通信をヘッダーで止める", async () => {
  for (const fetchBodyOnly of [false, true]) {
    const f = createFetchDatFixture(() => new Response("受信する必要のないエラーページ", { status: 403 }));
    await assert.rejects(fetchBodyOnly ? f.fetchDat(threadUrl) : f.fetchDatUpdate(threadUrl, 0), /HTTP 403/u);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].signal.aborted, true);
  }
});

test("携帯向けスレッドのDAT変換は有効なサーバー名とスレッド番号を使い、HTTPも保持する", () => {
  const { toDatUrl } = createFetchDatFixture();
  for (const scheme of ["http", "https"]) {
    assert.equal(
      toDatUrl(`${scheme}://itest.5ch.io/mevius/test/read.cgi/news/123/42`),
      `${scheme}://mevius.5ch.io/news/dat/123.dat`,
    );
  }
  for (const url of [
    "https://itest.5ch.io:8443/mevius/test/read.cgi/news/123/",
    "https://itest.5ch.io/two.labels/test/read.cgi/news/123/",
    "https://itest.5ch.io/mevius/test/read.cgi/news/latest/",
  ])
    assert.equal(toDatUrl(url), url);
});

test("charsetを省略したRangeに、全文取得時のEUC-JPを引き継ぐ", async () => {
  const fullBytes = Uint8Array.of(0xc2, 0xa1, 10);
  const responses = [
    new Response(fullBytes, { headers: { "content-type": "text/plain; charset=EUC-JP" } }),
    new Response(fullBytes, { status: 206, headers: { "content-type": "text/plain", "content-range": "bytes 3-5/6" } }),
  ];
  const f = createFetchDatFixture(() => responses.shift(), {
    "@/functions/common/fetchText": {
      getLegacyTextEncoding: (_, type) => (type?.includes("EUC-JP") ? "EUC-JP" : "auto"),
      decodeTextBuffer: (bytes, encoding) => new TextDecoder(encoding).decode(bytes),
    },
  });
  const full = await f.fetchDatUpdate(threadUrl, 0);
  assert.equal(full.encoding, "EUC-JP");
  const next = await f.fetchDatUpdate(
    threadUrl,
    full.byteLength,
    full.datText,
    undefined,
    undefined,
    undefined,
    full.encoding,
  );
  assert.equal(full.datText + next.datText, "臓\n臓\n");
  assert.equal(next.byteLength, 6);
});

test("キャッシュと異なるcharsetのRange応答は全文へ切り替える", async () => {
  const responses = [
    new Response("x", {
      status: 206,
      headers: { "content-type": "text/plain; charset=UTF-8", "content-range": "bytes 5-5/6" },
    }),
    new Response("更新後"),
  ];
  const f = createFetchDatFixture(() => responses.shift());
  const next = await f.fetchDatUpdate(threadUrl, 5, "old\n", undefined, undefined, undefined, "ISO-2022-JP");
  assert.equal(f.calls.length, 2);
  assert.equal(next.mode, "full");
  assert.equal(next.datText, "更新後");
});

test("大きいと判明したDATは48KiBに達する前でも先頭64件を通知する", async () => {
  const line = "名前<><>日付<>本文<>タイトル\n";
  const first = line.repeat(64);
  const text = line.repeat(2000);
  const bytes = new TextEncoder().encode(text);
  const split = new TextEncoder().encode(first).length;
  const previews = [];
  const fixture = createFetchDatFixture(
    () => new Response(bytes, { headers: { "Content-Length": String(bytes.length) } }),
    {
      "@/functions/common/readResponseBytes": {
        readResponseBytes: async (_response, _signal, _timeout, onChunk) => {
          onChunk(bytes.subarray(0, split - 1), split - 1);
          assert.deepEqual(previews, []);
          onChunk(bytes.subarray(split - 1, split), split);
          assert.deepEqual(previews, [first]);
          onChunk(bytes.subarray(split), bytes.length);
          return bytes;
        },
      },
    },
  );
  const update = await fixture.fetchDatUpdate(threadUrl, 0, "", undefined, (value) => previews.push(value));
  assert.equal(update.datText, text);
  assert.deepEqual(previews, [first]);
});

test("差分復号は大きな先頭chunkでも64件を先行し、保留した区間も一度だけ変換する", async () => {
  const line = "名前<><>日時<>本文<>タイトル\n";
  const text = line.repeat(9000);
  const bytes = new TextEncoder().encode(text);
  const lineBytes = new TextEncoder().encode(line).length;
  let decoded = 0;
  const previews = [];
  const fixture = createFetchDatFixture(
    () => new Response(bytes, { headers: { "Content-Length": String(bytes.length) } }),
    {
      "@/functions/common/fetchText": {
        createDatTextDecoder: () =>
          new DatTextDecoder((chunk) => {
            decoded += chunk.length;
            return { text: new TextDecoder().decode(chunk), utf8: true };
          }),
      },
      "@/functions/common/readResponseBytes": {
        readResponseBytes: async (_response, _signal, _timeout, onChunk) => {
          let start = 0;
          for (const end of [lineBytes * 300, lineBytes * 600, bytes.length]) {
            onChunk(bytes.subarray(start, end), end);
            start = end;
          }
          return bytes;
        },
      },
    },
  );
  const result = await fixture.fetchDatUpdate(threadUrl, 0, "", undefined, (value) => previews.push(value));
  assert.deepEqual(previews, [line.repeat(64), line.repeat(512)]);
  assert.equal(decoded, bytes.length);
  assert.equal(result.datText, text);
});
