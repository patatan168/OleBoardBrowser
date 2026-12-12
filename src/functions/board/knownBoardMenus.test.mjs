import assert from "node:assert/strict";
import test from "node:test";
import { getKnownBoardMenuFallback, getKnownBoardMenuKind, isCompleteKnownBoardMenu } from "./knownBoardMenus.ts";

test("おーぷん2chとまちBBSの包括メニューURLを識別する", () => {
  assert.equal(getKnownBoardMenuKind("https://menu.open2ch.net/bbsmenu.html"), "open2ch");
  assert.equal(getKnownBoardMenuKind("https://open2ch.net/"), "open2ch");
  assert.equal(getKnownBoardMenuKind("https://machi.to/bbsmenu.html"), "machi");
  assert.equal(getKnownBoardMenuKind("https://example.com/bbsmenu.html"), null);
});

test("削除依頼など一部しかない応答を完全な板一覧として採用しない", () => {
  const partial = [{ name: "運営", boards: [{ name: "削除要請", url: "https://qb5.open2ch.net/saku2ch/" }] }];
  assert.equal(isCompleteKnownBoardMenu("open2ch", partial), false);
  assert.equal(isCompleteKnownBoardMenu("machi", partial), false);
});

test("通信不能時の同梱一覧はおーぷん2ch全763板とまちBBS全15板を含む", () => {
  const open2ch = getKnownBoardMenuFallback("open2ch");
  const machi = getKnownBoardMenuFallback("machi");
  const open2chBoards = open2ch.flatMap((category) => category.boards);
  const machiBoards = machi.flatMap((category) => category.boards);

  assert.equal(open2chBoards.length, 763);
  assert.equal(machiBoards.length, 15);
  assert.equal(isCompleteKnownBoardMenu("open2ch", open2ch), true);
  assert.equal(isCompleteKnownBoardMenu("machi", machi), true);
  assert.ok(open2chBoards.some((board) => board.url.endsWith("/livejupiter/")));
  assert.ok(open2chBoards.some((board) => board.url.endsWith("/software/")));
  assert.ok(machiBoards.some((board) => board.url.endsWith("/hokkaidou/")));
  assert.ok(machiBoards.some((board) => board.url.endsWith("/tawara/")));
});
