import assert from "node:assert/strict";
import test from "node:test";
import { normalizeHttpBoardUrl } from "./boardUrl.ts";

test("ぷにぷに公式板一覧のHTTP板URLを維持する", () => {
  assert.equal(normalizeHttpBoardUrl("http://bbs.punipuni.eu/leafeon/"), "http://bbs.punipuni.eu/leafeon/");
});

test("既存のHTTPS板URLは変更しない", () => {
  assert.equal(normalizeHttpBoardUrl("https://bbs.jpnkn.com/develop/"), "https://bbs.jpnkn.com/develop/");
});
