import assert from "node:assert/strict";
import test from "node:test";
import {
  getShitarabaBoardLocation,
  getShitarabaRawModeUrl,
  getShitarabaThreadUrl,
  parseShitarabaSubjectLine,
} from "./shitaraba.ts";

test("したらばの板URLをカテゴリ・板番号へ分解する", () => {
  assert.deepEqual(getShitarabaBoardLocation("https://jbbs.shitaraba.net/anime/11133/"), {
    category: "anime",
    boardId: "11133",
    origin: "https://jbbs.shitaraba.net",
    boardUrl: "https://jbbs.shitaraba.net/anime/11133/",
  });
});

test("したらばのスレッドURLから板URLとrawmode.cgiを組み立てる", () => {
  const location = getShitarabaBoardLocation("https://jbbs.shitaraba.net/bbs/read.cgi/anime/11133/1720314130/");
  assert.ok(location);
  assert.equal(
    getShitarabaThreadUrl(location, "1720314130"),
    "https://jbbs.shitaraba.net/bbs/read.cgi/anime/11133/1720314130/",
  );
  assert.equal(
    getShitarabaRawModeUrl(getShitarabaThreadUrl(location, "1720314130"), "144-"),
    "https://jbbs.shitaraba.net/bbs/rawmode.cgi/anime/11133/1720314130/144-",
  );
});

test("したらばsubject.txtのタイトル内括弧を保ったまま末尾件数を読む", () => {
  assert.deepEqual(parseShitarabaSubjectLine("1720314130.cgi,タイトル（仮）(143)"), {
    key: "1720314130",
    title: "タイトル（仮）",
    responseCount: 143,
  });
});
