import assert from "node:assert/strict";
import test from "node:test";
import { GET, HEAD, POST } from "./proxy+api.ts";

const statusUrl = "https://x.com/fixture_user/status/2006561011921846289";

function createProxyRequest(target) {
  return new Request(`https://example.test/proxy?url=${encodeURIComponent(target)}`);
}

test("Catbox画像のHEADはContent-Lengthを本文なしで中継する", async () => {
  const originalFetch = globalThis.fetch;
  const upstream = [];
  globalThis.fetch = async (input, init) => {
    upstream.push({ url: String(input), init });
    return new Response(null, {
      status: 200,
      headers: { "Content-Length": "5242880", "Content-Type": "image/jpeg" },
    });
  };

  try {
    const target = "https://files.catbox.moe/example.jpg";
    const response = await HEAD(createProxyRequest(target));
    assert.equal(response.status, 200);
    assert.equal(response.body, null);
    assert.equal(response.headers.get("content-length"), "5242880");
    assert.equal(response.headers.get("content-type"), "image/jpeg");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.equal(upstream[0]?.url, target);
    assert.equal(upstream[0]?.init?.method, "HEAD");
    assert.equal((await HEAD(createProxyRequest(statusUrl))).status, 400);
    assert.equal((await HEAD(createProxyRequest("https://example.5ch.net/test/subject.txt"))).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("掲示板本文は上流HTMLを実行可能なContent-Typeで返さない", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response("<script>globalThis.pwned = true</script>", {
      headers: { "Content-Type": "text/html; charset=UTF-8" },
    });

  try {
    const response = await GET(createProxyRequest("https://example.5ch.net/test/head.txt"));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/plain; charset=UTF-8");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'none'/u);
    assert.match(await response.text(), /<script>/u);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("任意ホスト、掲示板以外の平文HTTP、標準外ポート、実行可能SVGを中継しない", async () => {
  for (const target of [
    "https://attacker.example/subject.txt",
    "http://files.catbox.moe/image.png",
    "https://example.5ch.net:8443/test/subject.txt",
    "https://files.catbox.moe/attack.svg",
  ]) {
    assert.equal((await GET(createProxyRequest(target))).status, 400);
  }
});

test("許可掲示板のトップページはタイトル取得用にGETだけをテキストとして中継する", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response("<title>おいも掲示板</title><script>bad()</script>", {
      headers: { "Content-Type": "text/html; charset=UTF-8" },
    });
  };
  try {
    for (const url of [
      "http://bbs.jpnkn.com/",
      "https://bbs.jpnkn.com/",
      "https://bbs.jpnkn.com/bbs/",
      "https://bbs.jpnkn.com/first/bbs/",
    ]) {
      const response = await GET(createProxyRequest(url));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "text/plain; charset=UTF-8");
      assert.equal(response.headers.get("x-content-type-options"), "nosniff");
      assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'none'/u);
      assert.match(await response.text(), /<title>おいも掲示板<\/title>/u);
      assert.equal((await HEAD(createProxyRequest(url))).status, 400);
      assert.equal((await POST(createProxyRequest(url))).status, 400);
    }
    for (const url of [
      "https://attacker.example/",
      "https://bbs.jpnkn.com.evil.test/",
      "https://bbs.jpnkn.com:8443/",
      "https://bbs.jpnkn.com/admin.cgi/",
      "https://bbs.jpnkn.com/admin%2ecgi/",
      "https://bbs.jpnkn.com/invalid%zz/",
    ]) {
      assert.equal((await GET(createProxyRequest(url))).status, 400);
    }
    assert.equal(calls.length, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("上限超過のCookieを上流へ送らない", async () => {
  const target = "https://example.5ch.net/test/bbs.cgi";
  const request = new Request(`https://example.test/proxy?url=${encodeURIComponent(target)}`, {
    method: "POST",
    headers: { Origin: "https://example.test", "X-Ore-Cookie": `sid=${"x".repeat(16 * 1024)}` },
    body: "MESSAGE=test",
  });
  assert.equal((await POST(request)).status, 400);
});

test("X公式oEmbedの公開投稿URLだけを中継する", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamUrl = "";
  globalThis.fetch = async (input) => {
    upstreamUrl = String(input);
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const endpoint = new URL("https://publish.x.com/oembed");
    endpoint.searchParams.set("url", statusUrl);
    const response = await GET(createProxyRequest(endpoint.href));
    assert.equal(response.status, 200);
    assert.equal(new URL(upstreamUrl).hostname, "publish.x.com");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("ハンドルを含まないX共有URLもoEmbedと投稿ページだけ中継する", async () => {
  const originalFetch = globalThis.fetch;
  const upstreamUrls = [];
  globalThis.fetch = async (input) => {
    upstreamUrls.push(String(input));
    return new Response("{}", { status: 200 });
  };

  try {
    const sharedStatusUrl = "https://x.com/i/status/2006561011921846289";
    const endpoint = new URL("https://publish.x.com/oembed");
    endpoint.searchParams.set("url", sharedStatusUrl);
    assert.equal((await GET(createProxyRequest(endpoint.href))).status, 200);
    assert.equal((await GET(createProxyRequest(sharedStatusUrl))).status, 200);
    assert.deepEqual(upstreamUrls, [endpoint.href, sharedStatusUrl]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("X oEmbedを装った外部ホストやローカルURLを拒否する", async () => {
  for (const status of [
    "https://example.com/user/status/2006561011921846289",
    "http://127.0.0.1/user/status/2006561011921846289",
  ]) {
    const endpoint = new URL("https://publish.x.com/oembed");
    endpoint.searchParams.set("url", status);
    assert.equal((await GET(createProxyRequest(endpoint.href))).status, 400);
  }
});

test("X関連proxyは標準HTTPS以外のポートを拒否する", async () => {
  for (const target of [
    "https://x.com:444/user/status/2006561011921846289",
    "https://t.co:444/Photo123",
    "https://publish.x.com:444/oembed?url=https%3A%2F%2Fx.com%2Fuser%2Fstatus%2F2006561011921846289",
    "https://publish.x.com/oembed?url=https%3A%2F%2Fx.com%3A444%2Fuser%2Fstatus%2F2006561011921846289",
  ]) {
    assert.equal((await GET(createProxyRequest(target))).status, 400);
  }
});

test("t.coは短縮URL自身の応答だけを中継し、リダイレクト先を取得しない", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamUrl = "";
  globalThis.fetch = async (input, init) => {
    upstreamUrl = String(input);
    assert.equal(init?.redirect, "manual");
    return new Response(null, { status: 301, headers: { Location: "https://example.com/original" } });
  };

  try {
    const response = await GET(createProxyRequest("https://t.co/Photo123"));
    assert.equal(response.status, 301);
    assert.equal(upstreamUrl, "https://t.co/Photo123");
    assert.equal(response.headers.get("x-ore-location"), "https://example.com/original");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("X投稿ページは公開status URLだけを画像メタデータ取得用に中継する", async () => {
  const originalFetch = globalThis.fetch;
  let upstreamUrl = "";
  globalThis.fetch = async (input) => {
    upstreamUrl = String(input);
    return new Response('<meta property="og:image" content="https://pbs.twimg.com/media/example.jpg">');
  };

  try {
    const response = await GET(createProxyRequest(statusUrl));
    assert.equal(response.status, 200);
    assert.equal(upstreamUrl, statusUrl);
    assert.equal((await GET(createProxyRequest("https://x.com/home"))).status, 400);
    assert.equal((await GET(createProxyRequest(`${statusUrl}/likes`))).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("SNS貼付の公開ページと公式oEmbedをGETだけで安全な形式へ中継する", async () => {
  const originalFetch = globalThis.fetch;
  const upstream = [];
  globalThis.fetch = async (url, init) => {
    upstream.push({ url: String(url), init });
    return new Response("public metadata", { headers: { "Content-Type": "text/html" } });
  };
  try {
    for (const url of [
      "https://www.youtube.com/watch?v=AbCdEf123_-",
      "https://www.nicovideo.jp/watch/sm123",
      "https://live.nicovideo.jp/watch/lv123",
      "https://www.twitch.tv/fixture/clip/FixtureClip",
      "https://www.instagram.com/p/Fixture/",
      "https://vt.tiktok.com/Fixture/",
      "https://www.tiktok.com/oembed?url=https%3A%2F%2Fwww.tiktok.com%2F%40fixture%2Fvideo%2F123",
    ]) {
      const response = await GET(createProxyRequest(url));
      assert.equal(response.status, 200);
      assert.equal(
        response.headers.get("content-type"),
        url.includes("/oembed?") ? "application/json; charset=UTF-8" : "text/plain; charset=UTF-8",
      );
      assert.match(response.headers.get("content-security-policy"), /default-src 'none'/);
      assert.equal(upstream.at(-1).init.redirect, "manual");
      assert.equal(upstream.at(-1).init.headers["Accept-Language"], "en-US,en;q=0.8");
      assert.equal((await HEAD(createProxyRequest(url))).status, 400);
      assert.equal((await POST(createProxyRequest(url))).status, 400);
    }
    for (const url of [
      "https://www.youtube.com/redirect?q=https://127.0.0.1/",
      "https://www.twitch.tv/settings",
      "https://www.instagram.com/accounts/login/",
    ]) {
      assert.equal((await GET(createProxyRequest(url))).status, 400);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("まちBBSはofflaw本文とwrite.cgiだけを専用経路で中継する", async () => {
  const originalFetch = globalThis.fetch;
  const upstream = [];
  globalThis.fetch = async (input, init) => {
    upstream.push({ url: String(input), init });
    return new Response("ok", { status: 200 });
  };

  try {
    const rawUrl = "https://machi.to/bbs/offlaw.cgi/2/kanto/1758681011/258-";
    assert.equal((await GET(createProxyRequest(rawUrl))).status, 200);

    const endpoint = "https://machi.to/bbs/write.cgi";
    const request = new Request(`https://example.test/proxy?url=${encodeURIComponent(endpoint)}`, {
      method: "POST",
      headers: { Origin: "https://example.test", "X-Ore-Referer": "https://machi.to/bbs/read.cgi/kanto/1758681011/" },
      body: "BBS=kanto&KEY=1758681011&MESSAGE=test",
    });
    assert.equal((await POST(request)).status, 200);
    assert.equal(upstream[1]?.url, endpoint);
    assert.equal(upstream[1]?.init?.headers.Referer, "https://machi.to/bbs/read.cgi/kanto/1758681011/");
    assert.match(upstream[1]?.init?.headers["Content-Type"] ?? "", /charset=Shift_JIS/u);

    assert.equal((await GET(createProxyRequest("https://example.com/bbs/offlaw.cgi/2/kanto/1758681011"))).status, 400);
    assert.equal((await GET(createProxyRequest("https://machi.to/bbs/config.cgi"))).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("どんぐり認証は公式ホストの状態確認・ログイン・ログアウトだけを中継する", async () => {
  const originalFetch = globalThis.fetch;
  const upstream = [];
  globalThis.fetch = async (input, init) => {
    upstream.push({ url: String(input), init });
    return String(input).endsWith("/login")
      ? new Response(null, {
          status: 302,
          headers: { Location: "/", "Set-Cookie": "acorn=authenticated; Path=/; Domain=.5ch.io" },
        })
      : new Response("<main>どんぐり基地</main>", { status: 200 });
  };

  try {
    assert.equal((await GET(createProxyRequest("https://donguri.5ch.io/"))).status, 200);
    assert.equal((await GET(createProxyRequest("https://donguri.5ch.io/logout"))).status, 200);

    const loginRequest = new Request(
      `https://example.test/proxy?url=${encodeURIComponent("https://donguri.5ch.io/login")}`,
      {
        method: "POST",
        headers: { Origin: "https://example.test", "X-Ore-Cookie": "sid=before" },
        body: "email=user%40example.com&password=secret",
      },
    );
    const loginResponse = await POST(loginRequest);
    assert.equal(loginResponse.status, 302);
    assert.equal(loginResponse.headers.get("x-ore-set-cookie"), "acorn=authenticated; Path=/; Domain=.5ch.io");
    assert.equal(upstream[2]?.init?.headers.Cookie, "sid=before");
    assert.equal(upstream[2]?.init?.headers.Origin, "https://donguri.5ch.io");
    assert.equal(upstream[2]?.init?.headers.Referer, "https://donguri.5ch.io/");
    assert.match(upstream[2]?.init?.headers["Content-Type"] ?? "", /charset=UTF-8/u);

    for (const target of [
      "http://donguri.5ch.io/login",
      "https://donguri.5ch.io/registeracct",
      "https://example.com/login",
    ]) {
      const request = new Request(`https://example.test/proxy?url=${encodeURIComponent(target)}`, {
        method: "POST",
        body: "email=user%40example.com&password=secret",
      });
      assert.equal((await POST(request)).status, 400);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("5ch全レス閲覧ページだけをGET中継し、HTMLは実行可能形式にしない", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<h1>タイトル</h1>", { headers: { "Content-Type": "text/html" } });
  try {
    const url = "https://rio2016.5ch.io/test/read.cgi/jasmine/1624540015/";
    const response = await GET(createProxyRequest(url));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "text/plain");
    for (const target of [
      `${url}l50`,
      `${url}?x=1`,
      url.replace("5ch.io", "5ch.io.evil.test"),
      url.replace("rio2016.5ch.io", "bbs.jpnkn.com"),
    ])
      assert.equal((await GET(createProxyRequest(target))).status, 400);
    assert.equal((await POST(createProxyRequest(url))).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("一般板の投稿charsetと上流が返したcharsetを独立して引き渡す", async () => {
  const original = globalThis.fetch,
    calls = [];
  globalThis.fetch = async (_, init) => {
    calls.push(init);
    return new Response(Uint8Array.of(0xc2, 0xa1), { headers: { "content-type": "text/html; charset=EUC-JP" } });
  };
  try {
    const url = "https://example.5ch.net/test/bbs.cgi";
    const request = new Request(createProxyRequest(url), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=ISO-2022-JP",
        Origin: "https://example.test",
      },
      body: "MESSAGE=%1B%24%42",
    });
    const response = await POST(request);
    assert.equal(response.status, 200);
    assert.equal(calls[0].headers["Content-Type"], "application/x-www-form-urlencoded; charset=ISO-2022-JP");
    assert.equal(response.headers.get("content-type"), "text/plain; charset=EUC-JP");
    assert.deepEqual([...new Uint8Array(await response.arrayBuffer())], [0xc2, 0xa1]);
  } finally {
    globalThis.fetch = original;
  }
});
