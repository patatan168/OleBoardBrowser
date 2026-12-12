import assert from "node:assert/strict";
import test from "node:test";
import { isNumberedDatText, isNumberedResponseField, splitStandardDatLine } from "./datLineFields.ts";

test("通常DATはタイトル列を割り当てず先頭4列を抽出する", () => {
  const line = "名無しさん<>sage<>2026/08/20 ID:abc<> 本文 <br> 2行目 <>スレタイトル";
  assert.deepEqual(splitStandardDatLine(line, line.indexOf("<>")), {
    name: "名無しさん",
    mail: "sage",
    date: "2026/08/20 ID:abc",
    body: " 本文 <br> 2行目 ",
  });
});

test("末尾タイトル列がない通常DATも本文末尾まで抽出する", () => {
  const line = "name<>mail<>date<>body";
  assert.deepEqual(splitStandardDatLine(line, line.indexOf("<>")), {
    name: "name",
    mail: "mail",
    date: "date",
    body: "body",
  });
});

test("番号欄は空文字や符号を許可せずASCII数字だけを受け入れる", () => {
  assert.equal(isNumberedResponseField("123"), true);
  assert.equal(isNumberedResponseField("0"), true);
  assert.equal(isNumberedResponseField("001"), true);
  assert.equal(isNumberedResponseField(""), false);
  assert.equal(isNumberedResponseField("+123"), false);
  assert.equal(isNumberedResponseField("１２３"), false);
});

test("ネイティブ経路は番号列を持つしたらば・まちBBSだけを選ぶ", () => {
  assert.equal(isNumberedDatText("3<>name<>mail<>date<>body<><>id\n"), true);
  assert.equal(isNumberedDatText("387<>name<>mail<>2026/08/17 12:34:56<>body\n"), true);
  assert.equal(isNumberedDatText("name<>mail<>date<>body<>title\n"), false);
  assert.equal(isNumberedDatText("4000<><>Over 3999 Thread<>body<>title\n"), false);
});
