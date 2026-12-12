import assert from "node:assert/strict";
import test from "node:test";
import {
  appendThreadResponseHashText,
  createThreadResponseHashState,
  finishThreadResponseHash,
  getThreadResponseFingerprint,
  getThreadResponseHash,
} from "./getThreadResponseHash.ts";

test("分割追記と範囲指定でも既存の本文ハッシュと一致する", () => {
  const text = "名前😀\n:marker-before\ud800本文".repeat(80);
  for (const size of [1, 7, 64, text.length]) {
    const state = createThreadResponseHashState();
    for (let start = 0; start < text.length; start += size) {
      const chunk = text.slice(start, start + size);
      appendThreadResponseHashText(state, `${chunk}除外`, chunk.length);
      appendThreadResponseHashText(state, "変更しない", 0);
    }
    assert.equal(finishThreadResponseHash(state), getThreadResponseFingerprint("", text).hash);
  }
});

test("本文走査へ相乗りしても既存のv2ハッシュを維持する", () => {
  const cases = [
    { body: "", prefix: "name2026/08/20" },
    { body: "短文", prefix: "名無しsageID" },
    { body: "半角URL https://example.com/a\n😀か\u3099", prefix: "名前mailidﾜｯﾁｮｲdate" },
  ];

  for (const { body, prefix } of cases) {
    assert.equal(getThreadResponseFingerprint(prefix, body).hash, getThreadResponseHash(prefix + body));
  }
});

test("初期高さ用の文字幅を明示改行ごとに保持する", () => {
  assert.equal(getThreadResponseFingerprint("", "abc").bodyLayoutHint, 165);
  assert.deepEqual(getThreadResponseFingerprint("", "あa\n\n😀か\u3099").bodyLayoutHint, [155, 0, 200]);
});

test("メディア判定を省略できるURLスキームの有無を本文走査中に保持する", () => {
  assert.equal(getThreadResponseFingerprint("", "本文だけ").bodyHasUrlScheme, false);
  assert.equal(getThreadResponseFingerprint("", "https://example.com/image.jpg").bodyHasUrlScheme, true);
  assert.equal(getThreadResponseFingerprint("", "ttps://example.com/image.jpg").bodyHasUrlScheme, true);
});
