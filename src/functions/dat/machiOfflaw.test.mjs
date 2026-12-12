import assert from "node:assert/strict";
import test from "node:test";
import { parseMachiOfflawLine } from "./machiOfflaw.ts";

test("まちBBS offlaw.cgiのレス番号・名前・本文を5フィールドから読む", () => {
  assert.deepEqual(
    parseMachiOfflawLine(
      "387<>なまら名無し<><>2026/08/17(月) 12:34:56 ID:AbCdEf12<>長文<br>画像 https://example.com/a.jpg",
    ),
    {
      index: 387,
      name: "なまら名無し",
      mail: "",
      date: "2026/08/17(月) 12:34:56 ID:AbCdEf12",
      body: "長文<br>画像 https://example.com/a.jpg",
    },
  );
});

test("名前が数字の通常DATをofflaw形式と誤認しない", () => {
  assert.equal(parseMachiOfflawLine("774<>sage<>2026/08/17(月) 12:34:56 ID:AbCdEf12<>本文<>スレ名"), null);
});
