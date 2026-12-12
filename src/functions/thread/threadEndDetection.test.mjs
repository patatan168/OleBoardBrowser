/** URL別名・レス上限の終了判定と、板一覧を繰り返し読まないことを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  createThreadCatalogLookup,
  createThreadEndStateUpdates,
  getThreadUrlIdentity,
  isThreadEndedInCatalog,
  isThreadPresentInThreadList,
} from "./threadEndDetection.ts";

const createThread = (url, responseCount = 1000) => ({ key: "123", title: "スレッド", responseCount, url });

test("少数履歴が先頭で見つかる場合は残りの一覧を解析せず、後続照合で続きから読む", () => {
  let reads = 0;
  const threads = Array.from({ length: 1000 }, (_, i) => ({
    ...createThread(""),
    get url() {
      reads += 1;
      return `https://example.com/test/read.cgi/board/${i}/`;
    },
  }));
  const lookup = createThreadCatalogLookup({ threads, responseLimit: null });
  assert.equal(reads, 0);
  assert.equal(lookup.isPresent("https://example.com/board/dat/0.dat"), true);
  assert.equal(reads, 1);
  assert.equal(lookup.isPresent("https://example.com/board/dat/5.dat"), true);
  assert.equal(reads, 6);
  assert.equal(lookup.isPresent("https://example.com/board/dat/0.dat"), true);
  assert.equal(reads, 6);
  assert.equal(lookup.isPresent("https://example.com/board/dat/9999.dat"), false);
  assert.equal(reads, 1000);
});

test("索引化した終了判定も各掲示板のURL表記・上限境界と一致する", () => {
  const pairs = [
    ["https://example.com/test/read.cgi/board/123/", "http://example.com/board/dat/123.dat?x=1#r"],
    ["https://jbbs.shitaraba.net/bbs/read.cgi/game/123/456/", "https://jbbs.livedoor.jp/bbs/rawmode.cgi/game/123/456/"],
    ["https://machi.to/bbs/read.cgi/board/123/", "https://machi.to/bbs/offlaw.cgi/2/board/123/"],
    ["https://server.5ch.io/test/read.cgi/board/123/", "https://itest.5ch.io/server/test/read.cgi/board/123/"],
    ["https://bbs.eddibb.cc/test/read.cgi/liveedge/123/", "https://bbs.eddibb.cc/liveedge/123/"],
    ["invalid-url/", "invalid-url"],
  ];
  for (const [url, alias] of pairs) {
    assert.equal(getThreadUrlIdentity(url), getThreadUrlIdentity(alias));
    for (const responseLimit of [null, 1000]) {
      const catalog = { threads: [createThread(url)], responseLimit };
      const lookup = createThreadCatalogLookup(catalog);
      for (const target of [url, alias, "https://other.invalid/thread/999/"]) {
        assert.equal(lookup.isPresent(target), isThreadPresentInThreadList(target, catalog.threads));
        for (const count of [0, 999, 1000, 1001]) {
          assert.equal(lookup.isEnded(target, count), isThreadEndedInCatalog(target, count, catalog));
        }
      }
    }
  }
});

test("多数の履歴を照合するときも板一覧のURLを一度だけ読む", () => {
  let reads = 0;
  const threads = Array.from({ length: 1000 }, (_, i) => ({
    ...createThread(""),
    get url() {
      reads += 1;
      return `https://example.com/test/read.cgi/board/${i}/`;
    },
  }));
  const entries = Array.from({ length: 100 }, (_, i) => ({
    url: `https://example.com/board/dat/${999 - i}.dat`,
    responseCount: 1000,
  }));
  const result = createThreadEndStateUpdates(entries, { threads, responseLimit: 1000 });
  assert.ok(result.every((entry) => entry.ended === false));
  assert.equal(reads, threads.length);
});

test("レス数にかかわらずsubject.txtに残るスレッドを進行中と判定する", () => {
  const threadUrl = "https://example.com/test/read.cgi/board/123/";
  assert.equal(isThreadPresentInThreadList(threadUrl, [createThread(threadUrl, 1000)]), true);
  assert.equal(isThreadPresentInThreadList(threadUrl, [createThread(threadUrl, 1500)]), true);
});

test("取得に成功した現行一覧から消えたスレッドだけを終了と判定できる", () => {
  const threadUrl = "https://example.com/test/read.cgi/board/123/";
  assert.equal(
    isThreadPresentInThreadList(threadUrl, [createThread("https://example.com/test/read.cgi/board/456/")]),
    false,
  );
});

test("末尾スラッシュやDAT URLの表記差を同じスレッドとして扱う", () => {
  assert.equal(
    isThreadPresentInThreadList("https://example.com/board/dat/123.dat", [
      createThread("https://example.com/test/read.cgi/board/123/"),
    ]),
    true,
  );
});

test("板が明示した投稿上限の次に入る終了レスまで取得する", () => {
  const threadUrl = "https://example.com/test/read.cgi/board/123/";
  assert.equal(
    isThreadEndedInCatalog(threadUrl, 1000, { threads: [createThread(threadUrl, 1000)], responseLimit: 3999 }),
    false,
  );
  assert.equal(
    isThreadEndedInCatalog(threadUrl, 3999, { threads: [createThread(threadUrl, 3999)], responseLimit: 3999 }),
    false,
  );
  assert.equal(
    isThreadEndedInCatalog(threadUrl, 3999, { threads: [createThread(threadUrl, 4000)], responseLimit: 3999 }),
    false,
  );
  assert.equal(
    isThreadEndedInCatalog(threadUrl, 4000, { threads: [createThread(threadUrl, 4000)], responseLimit: 3999 }),
    true,
  );
  assert.equal(
    isThreadEndedInCatalog(threadUrl, 5000, { threads: [createThread(threadUrl, 5000)], responseLimit: null }),
    false,
  );
});

test("板一覧から消えた履歴と終了レス保存済みの履歴だけを終了化する", () => {
  const activeUrl = "https://example.com/test/read.cgi/board/123/";
  const endedUrl = "https://example.com/test/read.cgi/board/456/";
  assert.deepEqual(
    createThreadEndStateUpdates(
      [
        { url: activeUrl, responseCount: 3999 },
        { url: endedUrl, responseCount: 250 },
      ],
      { threads: [createThread(activeUrl, 4000)], responseLimit: 3999 },
    ),
    [
      { url: activeUrl, ended: false },
      { url: endedUrl, ended: true },
    ],
  );
});
