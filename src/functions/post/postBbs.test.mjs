/** 確認応答を自動承諾せず、利用者の再操作でCookieとフォームを引き継ぐことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import iconv from "iconv-lite";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const input = {
  boardUrl: "https://test.5ch.io/software/",
  threadUrl: "https://test.5ch.io/test/read.cgi/software/1234567890/",
  name: "名前",
  mail: "sage",
  message: "投稿本文",
};
const confirmation = `<!-- _X:cookie --><h1>書き込み確認</h1><p>${"利用規約の本文。".repeat(200)}</p>
  <input type="hidden" name="token" value="a&amp;b">
  <input type="submit" name="submit" value="同意して書き込む">`;
const jpnkn = {
  ...input,
  boardUrl: "https://bbs.jpnkn.com/develop/",
  threadUrl: "https://bbs.jpnkn.com/test/read.cgi/develop/1568136883/",
};
const jpnknDatUrl = "https://bbs.jpnkn.com/develop/dat/1568136883.dat";
const jpnknDat = { body: iconv.encode("名前<><>日付<>レス本文<>スレッド名\n", "Shift_JIS") };

function fixture(responses, os = "android", boardPost) {
  const requests = [];
  const saved = new Map();
  const respond = async (url, options) => {
    requests.push({ url, method: "GET", ...options });
    const next = responses.shift();
    assert.ok(next, "想定外の通信");
    return typeof next === "function"
      ? next()
      : new Response(next.body, { status: next.status ?? 200, headers: next.headers });
  };
  const { postBbs } = loadProjectModule(
    new URL("./postBbs.ts", import.meta.url),
    {
      ...(boardPost ? { "../board/boardPostEncoding.ts": boardPost } : {}),
      "expo-device": { modelId: "test", osVersion: "16" },
      "expo/fetch": { fetch: respond },
      "expo-modules-core": { requireOptionalNativeModule: () => null },
      "react-native": { Platform: { OS: os } },
      "iconv-lite": iconv,
      "@/functions/common/sensitiveStorage": {
        loadSensitiveValue: async (key) => saved.get(key),
        saveSensitiveValue: async (key, value) => saved.set(key, value),
        deleteSensitiveValue: async (key) => saved.delete(key),
      },
      "@/functions/post/haruhiAuthStorage": {},
      "@/functions/thread/threadLayoutTrace": { traceThreadLayout: () => {} },
    },
    { fetch: respond, AbortSignal, Error },
  );
  return { postBbs, requests, saved };
}

test("Androidのjpnkn返信はDATを再取得し、従来の項目と参照元で一度だけ送信する", async () => {
  const f = fixture([jpnknDat, { body: "書きこみました。", headers: { "set-cookie": "sid=fresh; Path=/" } }]);
  f.saved.set("bbs-cookie-v1:bbs.jpnkn.com", "sid=old");
  const result = await f.postBbs(jpnkn);
  assert.equal(result.ok, true);
  assert.equal(f.requests.length, 2);
  const [read, post] = f.requests;
  assert.equal(read.method, "GET");
  assert.equal(read.url, jpnknDatUrl);
  assert.equal(read.headers["Cache-Control"], "no-cache");
  assert.equal(post.method, "POST");
  assert.equal(post.headers.Cookie, "sid=old");
  assert.equal(post.headers.Referer, jpnkn.threadUrl);
  assert.equal(post.url, "https://bbs.jpnkn.com/test/bbs.cgi");
  const fields = new URLSearchParams(post.body);
  assert.deepEqual([...fields.keys()].sort(), ["FROM", "MESSAGE", "bbs", "key", "mail", "submit", "time"]);
  assert.equal(fields.get("key"), "1568136883");
  assert.match(post.body, /(?:^|&)submit=%8F%91%82%AB%8D%9E%82%DE(?:&|$)/i);
  assert.match(fields.get("time"), /^\d+$/u);
  assert.equal(f.saved.get("bbs-cookie-v1:bbs.jpnkn.com"), "sid=fresh");
});

test("Androidのjpnkn新規スレッドは板を参照元として直接送信する", async () => {
  const f = fixture([{ body: "書きこみました。" }]);
  assert.equal((await f.postBbs({ ...jpnkn, threadUrl: undefined, subject: "題名" })).ok, true);
  assert.equal(f.requests.length, 1);
  const [post] = f.requests;
  assert.equal(post.method, "POST");
  assert.equal(post.headers.Referer, jpnkn.boardUrl);
  assert.deepEqual([...new URLSearchParams(post.body).keys()].sort(), [
    "FROM",
    "MESSAGE",
    "bbs",
    "mail",
    "subject",
    "submit",
    "time",
  ]);
});

test("jpnknの投稿先が403を返したらHTTPステータスと拒否理由を表示し、再送しない", async () => {
  for (const [body, expected] of [
    ["", "投稿先から詳細のない応答が返されました"],
    ["利用認証が必要です。", "利用認証が必要です。"],
  ]) {
    const f = fixture([jpnknDat, { body: iconv.encode(body, "Shift_JIS"), status: 403 }]);
    const result = await f.postBbs(jpnkn);
    assert.equal(result.ok, false);
    assert.equal(result.message, `jpnknへの書き込みに失敗しました (HTTP 403)\n${expected}`);
    assert.equal(result.retry, undefined);
    assert.equal(f.requests.length, 2);
    assert.equal(f.requests[1].method, "POST");
  }
});

test("jpnknのDAT取得が403なら準備段階のエラーを返して送信を止める", async () => {
  const f = fixture([{ body: "", status: 403 }]);
  const result = await f.postBbs(jpnkn);
  assert.equal(result.ok, false);
  assert.match(result.message, /DAT.*\n.*HTTP 403/u);
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, jpnknDatUrl);
});

test("jpnknのDAT取得中に投稿画面を閉じても、遅れて返信を送信しない", async () => {
  const controller = new AbortController();
  const f = fixture([
    () => {
      controller.abort();
      return new Response(jpnknDat.body);
    },
  ]);
  await assert.rejects(f.postBbs({ ...jpnkn, signal: controller.signal }), { name: "AbortError" });
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].url, jpnknDatUrl);
});

test("jpnknの規約確認後は利用者の再操作でDATを読み直し、更新Cookieで送信する", async () => {
  const f = fixture([
    jpnknDat,
    { body: confirmation, headers: { "set-cookie": "ticket=updated; Path=/" } },
    jpnknDat,
    { body: "書きこみました。" },
  ]);
  const result = await f.postBbs(jpnkn);
  assert.equal(result.ok, false);
  assert.equal(f.requests.length, 2);
  assert.equal((await result.retry()).ok, true);
  assert.equal(f.requests.length, 4);
  assert.equal(f.requests[2].url, jpnknDatUrl);
  assert.equal(f.requests[3].method, "POST");
  assert.equal(f.requests[3].headers.Cookie, "ticket=updated");
});

test("jpnknの投稿画面が閉じられていたら送信しない", async () => {
  const controller = new AbortController();
  const f = fixture([]);
  controller.abort();
  await assert.rejects(f.postBbs({ ...jpnkn, signal: controller.signal }), { name: "AbortError" });
  assert.equal(f.requests.length, 0);
});

test("Webのjpnkn返信は中継で送信せず、照合用URLと直前に表示する公式ページを返す", async () => {
  const f = fixture([], "web");
  const result = await f.postBbs({ ...jpnkn, threadUrl: `${jpnkn.threadUrl}l50` });
  assert.equal(result.browserPost.preloadUrl, "https://bbs.jpnkn.com/test/read.cgi/develop/1568136883/");
  assert.equal(result.browserPost.formUrl, `${result.browserPost.preloadUrl}l1`);
  assert.equal(result.browserPost.fields.key, "1568136883");
  assert.equal(f.requests.length, 0);
});

test("jpnknでは別の板や認証情報付きの閲覧URLを先行取得しない", async () => {
  const f = fixture([]);
  for (const threadUrl of [jpnkn.threadUrl.replace("/develop/", "/other/"), jpnkn.threadUrl.replace("//", "//name@")]) {
    assert.equal((await f.postBbs({ ...jpnkn, threadUrl })).ok, false);
  }
  assert.equal(f.requests.length, 0);
});

for (const os of ["android", "web"]) {
  test(`${os}: 規約を全文返し、明示リトライだけが更新Cookieと確認フィールドを再送する`, async () => {
    const f = fixture(
      [
        { body: confirmation, headers: { "x-ore-set-cookie": "ticket=updated; Path=/" } },
        { body: "<title>書きこみました。</title>" },
      ],
      os,
    );
    const result = await f.postBbs(input);
    assert.equal(f.requests.length, 1);
    assert.equal(result.ok, false);
    assert.ok(result.message.includes("利用規約の本文。".repeat(200)));
    assert.equal(typeof result.retry, "function");
    const accepted = await result.retry();
    assert.equal(accepted.ok, true);
    assert.equal(accepted.retry, undefined);
    assert.equal(f.requests.length, 2);
    const sent = f.requests[1];
    assert.equal(sent.headers[os === "web" ? "X-Ore-Cookie" : "Cookie"], "ticket=updated");
    assert.ok(sent.body.includes("token=a%26b"));
    assert.ok(sent.body.includes("suka=pontan"));
    assert.ok(sent.body.includes("MESSAGE="));
    assert.equal(f.saved.get("bbs-cookie-v1:5ch.net"), "ticket=updated");
  });
}

test("Androidの投稿はHTTPや標準外ポートで5ch共通Cookieを読み書きしない", async () => {
  const f = fixture([
    { body: "書きこみました。", headers: { "Set-Cookie": "sid=http-only" } },
    { body: "書きこみました。", headers: { "Set-Cookie": "sid=alternate-port" } },
    { body: "書きこみました。" },
  ]);
  f.saved.set("bbs-cookie-v1:5ch.net", "acorn=existing");
  for (const boardUrl of ["http://test.5ch.io/software/", "https://test.5ch.io:8443/software/", input.boardUrl]) {
    const result = await f.postBbs({ ...input, boardUrl, threadUrl: undefined });
    assert.equal(result.ok, true);
  }
  assert.deepEqual(
    f.requests.map((request) => request.headers.Cookie),
    [undefined, undefined, "acorn=existing"],
  );
  assert.equal(f.saved.get("bbs-cookie-v1:http://test.5ch.io"), "sid=http-only");
  assert.equal(f.saved.get("bbs-cookie-v1:test.5ch.io:8443"), "sid=alternate-port");
  assert.equal(f.saved.get("bbs-cookie-v1:5ch.net"), "acorn=existing");
});

test("どんぐりの植え直し応答にも明示リトライを提供する", async () => {
  const f = fixture([{ body: "どんぐりが枯れました" }, { body: "書きこみました。" }]);
  const result = await f.postBbs(input);
  assert.equal(result.ok, false);
  assert.equal(f.requests.length, 1);
  assert.equal((await result.retry()).ok, true);
});

test("確認が繰り返されても、自動で追加送信しない", async () => {
  const f = fixture([{ body: confirmation }, { body: confirmation }]);
  const first = await f.postBbs(input);
  const second = await first.retry();
  assert.equal(second.ok, false);
  assert.equal(typeof second.retry, "function");
  assert.equal(f.requests.length, 2);
});

test("互換掲示板の明示的な再投稿案内もポップアップ対象にする", async () => {
  const f = fixture([{ body: "Cookieを保存しました。もう一度書き込んでください。" }]);
  const result = await f.postBbs({
    ...input,
    boardUrl: "https://bbs.example.com/test/",
    threadUrl: undefined,
    subject: "題名",
  });
  assert.equal(result.ok, false);
  assert.equal(typeof result.retry, "function");
  assert.equal(f.requests.length, 1);
});

test("可読本文に確認の語がなくても、Cookie確認マーカーがあれば成功にしない", async () => {
  const f = fixture([{ body: "<!-- _X:cookie --><p>規約の本文</p>" }]);
  const result = await f.postBbs(input);
  assert.equal(result.ok, false);
  assert.equal(typeof result.retry, "function");
});

test("通常の拒否や成功応答にリトライを付けない", async () => {
  const f = fixture([
    { body: "ERROR: 投稿は禁止されています" },
    { body: "書きこみました。再度投稿しないでください。" },
  ]);
  const rejected = await f.postBbs(input);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.retry, undefined);
  const accepted = await f.postBbs(input);
  assert.equal(accepted.ok, true);
  assert.equal(accepted.retry, undefined);
});

test("OimoBBSのCAP拒否はタイトル・見出し・本文を重複表示しない", async () => {
  const message = "投稿内容または投稿条件を確認してください。";
  const body = `<!doctype html><html lang="ja"><head><meta charset="Shift_JIS"><title>ERROR: ${message}</title></head><body><h1>ERROR: ${message}</h1><p>${message}</p></body></html>`;
  const f = fixture([{ body: iconv.encode(body, "Shift_JIS") }]);
  const result = await f.postBbs({ ...input, threadUrl: undefined, subject: "新規スレッド" });
  assert.equal(result.ok, false);
  assert.equal(result.message, `ERROR: ${message}`);
  assert.equal(result.retry, undefined);
});

test("投稿エラーの見出しと本文が異なる場合は両方を残す", async () => {
  const f = fixture([
    {
      body: "<html><head><title>投稿エラー</title></head><body><h1>ERROR: 投稿できません</h1><p>スレッド作成の許可を確認してください。</p></body></html>",
    },
  ]);
  const result = await f.postBbs(input);
  assert.equal(result.ok, false);
  assert.equal(result.message, "ERROR: 投稿できません\nスレッド作成の許可を確認してください。");
});

test("確認応答のタイトル重複を除いても利用規約の全文を保持する", async () => {
  const terms = "規約の本文。".repeat(200);
  const f = fixture([
    {
      body: `<html><head><title>書き込み確認</title></head><body><!-- 2ch_X:cookie --><h1>書き込み確認</h1><p>Cookieの説明。</p><p>${terms}</p></body></html>`,
    },
  ]);
  const result = await f.postBbs(input);
  assert.equal(result.ok, false);
  assert.equal(result.message, `書き込み確認\nCookieの説明。\n${terms}`);
  assert.equal(typeof result.retry, "function");
});

test("本文のないタイトルだけの拒否応答もエラーとして表示する", async () => {
  const f = fixture([{ body: "<title>ERROR: 投稿できません</title>" }]);
  const result = await f.postBbs(input);
  assert.equal(result.ok, false);
  assert.equal(result.message, "ERROR: 投稿できません");
});

test("タイトルにだけエラー表示がある場合も拒否理由と本文を保持する", async () => {
  const f = fixture([
    {
      body: "<html><head><title>ERROR: 投稿できません</title></head><body><p>許可する操作を確認してください。</p></body></html>",
    },
  ]);
  const result = await f.postBbs(input);
  assert.equal(result.ok, false);
  assert.equal(result.message, "ERROR: 投稿できません\n許可する操作を確認してください。");
});

for (const [body, expected] of [
  ["<!-- 2ch_X:error --><p>しばらく時間をおいてください。</p>", "しばらく時間をおいてください。"],
  ["<title>書き込めませんでした</title><p>時間をおいてください。</p>", "書き込めませんでした\n時間をおいてください。"],
  ["<p>投稿できませんでした。</p>", "投稿できませんでした。"],
]) {
  test(`HTTP 200の投稿拒否を表示する (${expected.split("\n")[0]})`, async () => {
    const f = fixture([{ body: iconv.encode(body, "Shift_JIS") }]);
    const result = await f.postBbs(input);
    assert.equal(result.ok, false);
    assert.equal(result.message, expected);
    assert.equal(result.retry, undefined);
    assert.equal(f.requests.length, 1);
  });
}

test("CAPでの新規作成はメール欄を保ち、同意操作後に同じ投稿を送る", async () => {
  const capMail = `sage #cap:00000000000000000000000000000001:${"A".repeat(43)}`;
  const f = fixture([
    {
      body: "<!-- 2ch_X:cookie --><h1>書き込み確認</h1><p>Cookieの使用と利用規約に同意する場合は、再送してください。</p>",
      headers: { "x-ore-set-cookie": "oimo_anon=anonymous; Path=/, oimo_confirm=confirmation; Path=/" },
    },
    { body: "<title>書きこみが終わりました。</title>" },
  ]);
  const result = await f.postBbs({
    ...input,
    boardUrl: "https://bbs.example.com/news/",
    threadUrl: undefined,
    subject: "CAPの新規スレッド",
    mail: capMail,
  });
  assert.equal(f.requests.length, 1);
  assert.equal(result.ok, false);
  assert.equal((await result.retry()).ok, true);
  assert.equal(f.requests.length, 2);
  for (const request of f.requests) {
    const fields = new URLSearchParams(request.body);
    assert.equal(request.url, "https://bbs.example.com/test/bbs.cgi");
    assert.equal(fields.get("bbs"), "news");
    assert.equal(fields.get("mail"), capMail);
    assert.equal(fields.has("key"), false);
    assert.equal(fields.has("subject"), true);
  }
  assert.equal(f.requests[1].headers.Cookie, "oimo_anon=anonymous; oimo_confirm=confirmation");
});

test("通常板は通信前に返信URLを照合し、レス指定をスレッド番号として送らない", async () => {
  for (const threadUrl of [
    "https://other.example/test/read.cgi/software/123/",
    "http://test.5ch.io/test/read.cgi/software/123/",
    "https://test.5ch.io:8443/test/read.cgi/software/123/",
    "https://test.5ch.io/test/read.cgi/other/123/",
    "https://name@test.5ch.io/test/read.cgi/software/123/",
    "invalid",
  ]) {
    const f = fixture([]);
    assert.equal((await f.postBbs({ ...input, threadUrl })).ok, false);
    assert.equal(f.requests.length, 0);
  }
  for (const threadUrl of [`${input.threadUrl}42`, "https://itest.5ch.io/test/test/read.cgi/software/1234567890/42"]) {
    const f = fixture([{ body: "ok" }]);
    assert.equal((await f.postBbs({ ...input, threadUrl })).ok, true);
    assert.equal(new URLSearchParams(f.requests[0].body).get("key"), "1234567890");
    assert.equal(f.requests.length, 1);
  }
});

test("HTTP専用板とエッヂの返信先を保ち、参照元からクエリとフラグメントを除く", async () => {
  for (const [boardUrl, threadUrl] of [
    ["http://board.example:8080/news/", "http://board.example:8080/news/dat/123.dat"],
    ["https://bbs.eddibb.cc/liveedge/", "https://bbs.eddibb.cc/liveedge/123"],
  ]) {
    const f = fixture([{ body: "ok" }]);
    assert.equal((await f.postBbs({ ...input, boardUrl, threadUrl: `${threadUrl}?view=single#r42` })).ok, true);
    assert.equal(f.requests.length, 1);
    assert.equal(f.requests[0].url, new URL("/test/bbs.cgi", boardUrl).href);
    assert.equal(f.requests[0].headers.Referer, threadUrl);
    assert.equal(new URLSearchParams(f.requests[0].body).get("key"), "123");
  }
});

test("Shift_JIS投稿で異体字セレクターや別の文字へ変換される記号も保持する", async () => {
  const f = fixture([{ body: "OK" }]);
  await f.postBbs({ ...input, message: "☯️¥‾?" });
  assert.equal(new URLSearchParams(f.requests[0].body).get("MESSAGE"), "&#9775;&#65039;&#165;&#8254;?");
});

test("Web・Androidの投稿バイト列を各charsetで読み、絵文字とJISローマ字を復元できる", async () => {
  const { formatDatBody } = await import("../dat/formatDatBody.ts");
  const message = "日本語☯️ ☯ 🇯🇵 1️⃣ 🧑🏽‍💻 ¥‾";
  for (const os of ["web", "android"]) {
    for (const encoding of ["UTF-8", "Shift_JIS", "EUC-JP", "ISO-2022-JP"]) {
      const boardPost = loadProjectModule(new URL("../board/boardPostEncoding.ts", import.meta.url));
      boardPost.rememberBoardPostEncoding(`${input.boardUrl}subject.txt`, encoding);
      const f = fixture(
        [
          {
            body: Buffer.concat([Buffer.from("ERROR: "), Buffer.from("1b2442467c4b5c1b2842", "hex")]),
            headers: { "content-type": "text/plain; charset=ISO-2022-JP" },
          },
        ],
        os,
        boardPost,
      );
      const result = await f.postBbs({ ...input, message });
      assert.match(result.message, /日本/u);
      assert.equal(f.requests[0].headers["Content-Type"], `application/x-www-form-urlencoded; charset=${encoding}`);
      const field = f.requests[0].body.match(/(?:^|&)MESSAGE=([^&]*)/)[1];
      const bytes = Buffer.from(
        field.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16))),
        "latin1",
      );
      assert.equal(formatDatBody(new TextDecoder(encoding).decode(bytes)), message);
    }
  }
});

test("中継から返る307・308は成功扱いせずCookieも更新しない", async () => {
  for (const status of [307, 308]) {
    const f = fixture(
      [{ status, headers: { "x-ore-location": "https://example.invalid/", "x-ore-set-cookie": "sid=other" } }],
      "web",
    );
    await assert.rejects(f.postBbs(input), /投稿結果/);
    assert.equal(f.requests.length, 1);
    assert.equal(f.requests[0].redirect, undefined);
    assert.equal(f.saved.size, 0);
  }
});
