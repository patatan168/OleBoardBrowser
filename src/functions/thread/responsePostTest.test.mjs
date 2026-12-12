/** 再現投稿はフォーム内容を一度だけ追記し、独立した一時データとして保持する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { createResponsePostTest } from "./responsePostTest.ts";

test("通常更新では増えず、連続投稿の本文・改行・自分のレス番号を保持する", () => {
  const initial = "名無し<>sage<>日時<>既存本文<>題名\n";
  const fixture = createResponsePostTest(initial);
  assert.equal(fixture.readDat(), initial);
  assert.equal(fixture.readDat(), initial);
  fixture.submit({ name: "<名前>", mail: "sage", message: ">>1\r\n投稿&本文<>" });
  const first = fixture.readDat();
  assert.ok(first.startsWith(initial));
  assert.ok(first.includes("&lt;名前&gt;<>sage<>"));
  assert.ok(first.includes("&gt;&gt;1<br>投稿&amp;本文&lt;&gt;<>\n"));
  fixture.submit({ name: "", mail: "", message: "2回目" });
  assert.ok(fixture.readDat().startsWith(first));
  assert.equal(fixture.readDat().trimEnd().split("\n").length, 3);
  assert.deepEqual(
    fixture.resolveOwnPostHashes([
      { index: 1, hash: "old" },
      { index: 2, hash: "first" },
      { index: 3, hash: "second" },
    ]),
    new Set(["first", "second"]),
  );
  assert.equal(createResponsePostTest(initial).readDat(), initial);
  assert.throws(() => fixture.submit({ name: "", mail: "", message: "  " }));
  assert.equal(fixture.readDat().trimEnd().split("\n").length, 3);
});
