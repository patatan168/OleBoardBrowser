/** 短文の高速経路と長文分割が同じ本文を維持することを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { getThreadResponseFingerprint } from "../src/functions/common/getThreadResponseHash.ts";
import {
  maySplitResponseBodyIntoRenderChunks,
  splitResponseBodyIntoRenderChunks,
} from "../src/functions/thread/responseBodyRenderChunks.ts";

test("上限内の短文は分割せず一つの完成ブロックを返す", () => {
  const body = "1行目\n2行目";
  assert.deepEqual(splitResponseBodyIntoRenderChunks(body), [body]);
});

test("上限を超える本文も改行で再結合すると元本文へ戻る", () => {
  const body = Array.from({ length: 12 }, (_, index) => `行${index + 1}`).join("\n");
  const chunks = splitResponseBodyIntoRenderChunks(body, 4, 480);
  assert.ok(chunks.length > 1);
  assert.equal(chunks.join("\n"), body);
});

test("段階描画の判定はDATの行数を使い、ヒントがない保存済みレスは従来どおり扱う", () => {
  const short = "短い1行目\n短い2行目";
  const singleLine = "😺".repeat(500);
  const manyLines = short.repeat(10);
  const longLines = `${singleLine}\n2行目`;
  for (const [body, expected] of [
    [short, false],
    [singleLine, false],
    [manyLines, true],
    [longLines, true],
  ]) {
    const { bodyLayoutHint } = getThreadResponseFingerprint("", body);
    assert.equal(maySplitResponseBodyIntoRenderChunks(body.length, bodyLayoutHint), expected);
    assert.equal(splitResponseBodyIntoRenderChunks(body).length > 1, expected);
  }
  assert.equal(maySplitResponseBodyIntoRenderChunks(short.length, undefined), true);
});
