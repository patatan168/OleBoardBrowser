/** BBSMENUの自作データと各互換形式から、カテゴリと全板を欠落なく取得できることを検証する。 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import { decodeHtmlEntities } from "../common/decodeHtmlEntities.ts";
import * as boardUrl from "./boardUrl.ts";
import { parseCgiSubjectLine } from "./cgiSubjectLine.ts";
import * as eddist from "./eddist.ts";
import * as knownBoardMenus from "./knownBoardMenus.ts";
import * as machi from "./machi.ts";
import * as open2ch from "./open2ch.ts";
import * as shitaraba from "./shitaraba.ts";

/** 通信境界のみを差し替え、候補探索からカテゴリ生成まで実行する。 */
function load(fetchText) {
  return loadTypeScriptModule(
    new URL("./fetchBoards.ts", import.meta.url),
    {
      "@/functions/common/decodeHtmlEntities": { decodeHtmlEntities },
      "@/functions/common/fetchText": { fetchText },
      "./boardUrl": boardUrl,
      "./cgiSubjectLine": { parseCgiSubjectLine },
      "./eddist": eddist,
      "./knownBoardMenus": knownBoardMenus,
      "./machi": machi,
      "./open2ch": open2ch,
      "./shitaraba": shitaraba,
    },
    { URL },
  );
}

test("架空の36カテゴリ347板を、トップURLとメニューURLから取得する", async () => {
  // ホスト名は候補探索の互換性確認に使い、見出し・板名・配列は自作する。
  const html = readFileSync(new URL("./fixtures/synthetic-bbsmenu.html.txt", import.meta.url), "utf8");
  const expectedUrls = [...html.matchAll(/<A HREF=([^>]+)>/g)].map((match) => boardUrl.normalizeHttpBoardUrl(match[1]));
  const expectedNames = [...html.matchAll(/<B>([^<]+)<\/B>/g)].map((match) => match[1]);
  const calls = [];
  const { fetchBoards } = load(async (url) => {
    calls.push(url);
    if (url.endsWith("/bbsmenu.html")) return html;
    throw new Error("HTTP 404");
  });
  for (const input of ["https://next2ch.net/", "http://next2ch.net/bbsmenu.html"]) {
    const categories = await fetchBoards(input);
    assert.equal(categories.length, 36);
    assert.equal(categories.flatMap((category) => category.boards).length, 347);
    assert.deepEqual(
      Array.from(categories, (category) => category.name),
      expectedNames,
    );
    assert.deepEqual(
      Array.from(
        categories.flatMap((category) => category.boards),
        (board) => board.url,
      ),
      expectedUrls,
    );
    assert.equal(categories[0].boards[0].name, "検証板1");
    assert.equal(categories.at(-1).boards.at(-1).name, "検証板347");
  }
  assert.deepEqual(calls, [
    "https://next2ch.net/bbsmenu.json",
    "https://next2ch.net/bbsmenu.html",
    "https://next2ch.net/bbsmenu.html",
  ]);
});

test("BR・BODY・BASEを見出しにせず、リンク属性・相対URL・文字参照を扱う", async () => {
  const { fetchBoards } = load(
    async () => `<body><base target="cont"><a href="/ignored/">案内</a>
    <b class="category">カテゴリ&amp;一</b><br><a data-href="/wrong/" href="../one/">板&#49;</a><br/>
    <br /><b>カテゴリ二</b><a href='/two/'>板2</a><br><a href=//example.test/three/>板3</a></body>`,
  );
  const result = await fetchBoards("https://example.test/menu/bbsmenu.html");
  assert.deepEqual(JSON.parse(JSON.stringify(result)), [
    { name: "カテゴリ&一", boards: [{ name: "板1", url: "https://example.test/one/" }] },
    {
      name: "カテゴリ二",
      boards: [
        { name: "板2", url: "https://example.test/two/" },
        { name: "板3", url: "https://example.test/three/" },
      ],
    },
  ]);
});

for (const [kind, host, count] of [
  ["open2ch", "menu.open2ch.net", 763],
  ["machi", "machi.to", 15],
]) {
  test(`${kind}形式のHTMLを同梱一覧へ逃げずに全板解析する`, async () => {
    const expected = knownBoardMenus.getKnownBoardMenuFallback(kind);
    const html = `<body>${expected
      .map(
        (category) =>
          `<BR><B>取得:${category.name}</B><BR>${category.boards
            .map((board) => `<A HREF="${board.url}">${board.name}</A><BR>`)
            .join("")}`,
      )
      .join("")}</body>`;
    const { fetchBoards } = load(async () => html);
    const categories = await fetchBoards(`https://${host}/bbsmenu.html`);
    assert.equal(categories.flatMap((category) => category.boards).length, count);
    assert.deepEqual(
      Array.from(categories, (category) => category.name),
      expected.map((category) => `取得:${category.name}`),
    );
  });
}

test("JSONメニューと、メニューを持たない単一板の取得を維持する", async () => {
  const json = load(async () =>
    JSON.stringify({
      menu_list: [
        { category_name: "分類", category_content: [{ board_name: "板", url: "http://example.test/board/" }] },
      ],
    }),
  );
  assert.equal((await json.fetchBoards("https://example.test/"))[0].boards[0].url, "http://example.test/board/");
  const direct = load(async (url) => {
    if (url.endsWith("subject.txt")) return "1234567890.dat<>タイトル (1)";
    if (url.endsWith("SETTING.TXT")) return "BBS_TITLE=単一板";
    return '<body><br><a href="/help/">案内</a></body>';
  });
  const categories = await direct.fetchBoards("https://example.test/board/");
  assert.equal(categories[0].name, "直接登録");
  assert.equal(categories[0].boards[0].name, "単一板");
});

test("互換掲示板はメニュー探索を省き、掲示板固有の取得先と失敗時の案内を使う", async () => {
  for (const { input, board, setting, subject, error } of [
    {
      input: "https://bbs.eddibb.cc/liveedge/123",
      board: "https://bbs.eddibb.cc/liveedge/",
      subject: "123.dat<>タイトル (1)",
      error: /エッヂのSETTING\.TXTまたはsubject\.txt/u,
    },
    {
      input: "https://jbbs.livedoor.jp/bbs/read.cgi/game/456/123/",
      board: "https://jbbs.shitaraba.net/game/456/",
      setting: "https://jbbs.shitaraba.net/bbs/api/setting.cgi/game/456/",
      subject: "123.cgi,タイトル (1)",
      error: /したらば掲示板の設定またはsubject\.txt/u,
    },
    {
      input: "https://machi.to/bbs/offlaw.cgi/2/kanto/123/",
      board: "https://machi.to/kanto/",
      subject: "123.cgi,タイトル (1)",
      error: /まちBBSのSETTING\.TXTまたはsubject\.txt/u,
    },
    {
      input: "https://hayabusa.open2ch.net/test/read.cgi/livejupiter/123/",
      board: "https://hayabusa.open2ch.net/livejupiter/",
      subject: "123.dat<>タイトル (1)",
      error: /オープン2chのSETTING\.TXTまたはsubject\.txt/u,
    },
  ]) {
    const calls = [];
    const { fetchBoards } = load(async (url) => {
      calls.push(url);
      return url.endsWith("subject.txt") ? subject : "BBS_TITLE=互換板";
    });
    const [category] = await fetchBoards(input);
    assert.equal(category.boards[0].url, board);
    assert.equal(category.boards[0].name, "互換板");
    assert.deepEqual(calls, [`${board}subject.txt`, setting ?? `${board}SETTING.TXT`]);
    const unsupported = load(async () => "スレッド一覧なし");
    await assert.rejects(unsupported.fetchBoards(input), error);
  }
});

test("中断時は次の候補や同梱一覧へ進まない", async () => {
  const controller = new AbortController();
  const error = new Error("cancelled");
  let calls = 0;
  const { fetchBoards } = load(async () => {
    calls += 1;
    controller.abort();
    throw error;
  });
  await assert.rejects(fetchBoards("https://menu.open2ch.net/", controller.signal), (caught) => caught === error);
  assert.equal(calls, 1);
});

test("板一覧の入力とJSON・HTML内のリンクを取得前に検証する", async () => {
  const invalid = ["file:///local", "https://name:pass@example.test/board/", "https://"];
  const calls = [];
  const names = [...invalid, "http://example.test/ok/"];
  for (const menu of [
    JSON.stringify({
      menu_list: [{ category_name: "板", category_content: names.map((url) => ({ board_name: "名前", url })) }],
    }),
    `<b>板</b>${names.map((url) => `<a href="${url}">名前</a>`).join("")}`,
  ]) {
    const { fetchBoards } = load(async (url) => {
      calls.push(url);
      return menu;
    });
    const count = calls.length;
    for (const url of invalid) await assert.rejects(fetchBoards(url));
    assert.equal(calls.length, count);
    const categories = await fetchBoards("https://menu.test/bbsmenu.json");
    assert.deepEqual(
      Array.from(categories[0].boards, (board) => board.url),
      ["http://example.test/ok/"],
    );
  }
});

test("HTTP登録はHTTPSの実取得を優先し、失敗したときだけHTTPの相対リンクを使う", async () => {
  for (const supported of ["https:", "http:"]) {
    const calls = [];
    const { fetchBoards } = load(async (target) => {
      const url = new URL(target);
      calls.push(url.protocol);
      if (url.protocol !== supported) throw Error("unavailable");
      return '<b>メニュー</b><a href="/board/">板</a>';
    });
    const [category] = await fetchBoards("http://example.test/bbsmenu.html");
    assert.equal(calls[0], "https:");
    assert.equal(calls.includes("http:"), supported === "http:");
    assert.equal(category.boards[0].url, `${supported}//example.test/board/`);
  }
});

test("HTTPだけの掲示板から実際に板メニューを取得できる", async () => {
  const paths = [];
  const server = createServer((request, response) => {
    paths.push(request.url);
    response.end('<b>一覧</b><a href="/local/">ローカル板</a>');
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const attempts = [];
  try {
    const { fetchBoards } = load(async (url, signal) => {
      attempts.push(new URL(url).protocol);
      return (await fetch(url, { signal })).text();
    });
    const [category] = await fetchBoards(`${origin}/bbsmenu.html`);
    assert.equal(attempts[0], "https:");
    assert.deepEqual(paths, ["/bbsmenu.html"]);
    assert.equal(category.boards[0].url, `${origin}/local/`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
