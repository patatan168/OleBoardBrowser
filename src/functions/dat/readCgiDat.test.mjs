/** 閲覧HTMLの変換でタイトル、番号、本文、名前欄が維持されることを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { getDatTitle } from "./datTitle.ts";
import { htmlFixture } from "./fixtures/readCgiFixture.mjs";
import { getReadCgiFallbackUrl, readCgiHtmlToDat } from "./readCgiDat.ts";

test("報告URLのDAT取得先だけを全レス閲覧URLへ変換する", () => {
  assert.equal(
    getReadCgiFallbackUrl("https://rio2016.5ch.io/jasmine/dat/1624540015.dat"),
    "https://rio2016.5ch.io/test/read.cgi/jasmine/1624540015/",
  );
  for (const url of [
    "https://bbs.jpnkn.com/nijifunbbs/dat/1765854797.dat",
    "https://5ch.io.evil.test/a/dat/1.dat",
    "https://rio2016.5ch.io/jasmine/subject.txt",
  ])
    assert.equal(getReadCgiFallbackUrl(url), null);
});
test("閲覧HTMLをタイトル・識別子・メール・入れ子の本文を維持してDATにする", () => {
  const dat = readCgiHtmlToDat(htmlFixture);
  assert.equal(getDatTitle(dat), "スレタイ & 続き");
  const lines = dat.trimEnd().split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /<b>名無し<\/b>\(ﾜｯﾁｮｲ abcd-1234\)/u);
  assert.match(lines[0], /22:06:55.66 ID:abc/u);
  assert.match(lines[0], /<div>内側<\/div>末尾/u);
  assert.equal(lines[1].split("<>")[1], "sage");
});
test("time形式の日時とボタン内のIDを読み、表示用の投稿数を除く", () => {
  const html = htmlFixture
    .replace(/<span class="date">([^<]+)<\/span>/u, '<time class="date">$1</time>')
    .replace(
      '<span class="uid">ID:abc</span>',
      '<button class="uid">ID:abc<span class="uid-count"> [2]</span></button>',
    );
  assert.equal(readCgiHtmlToDat(html), readCgiHtmlToDat(htmlFixture));
});
test("エラーページ・欠落レス・途中で切れた本文を保存しない", () => {
  for (const html of ["<h1>Just a moment</h1>", htmlFixture.replace('id="2"', 'id="3"'), htmlFixture.slice(0, -12)])
    assert.throws(() => readCgiHtmlToDat(html));
});
test("DATタイトルは通常・番号付きrawに対応し、本文やIDをタイトルにしない", () => {
  assert.equal(getDatTitle("名前<>sage<>日付<>本文<>タイトル&#32;A\n別レス<>"), "タイトル A");
  assert.equal(getDatTitle("1<>名前<>sage<>2026/09/29<>本文<>タイトル<>ID:abc\n"), "タイトル");
  assert.equal(getDatTitle("1<>名前<>sage<>2026/09/29<>本文\n"), null);
  assert.equal(getDatTitle("名前<>sage<>日付<>本文<>\n"), null);
});
