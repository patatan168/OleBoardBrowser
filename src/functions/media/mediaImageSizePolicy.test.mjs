import assert from "node:assert/strict";
import test from "node:test";
import { evaluateMediaImageSize, parseMediaContentLength } from "./mediaImageSizePolicy.ts";

const limitedPolicy = { maximumBytes: 10 * 1024 * 1024, allowUnknownSize: false };

test("Content-Lengthは安全な非負整数だけをサイズとして採用する", () => {
  assert.equal(parseMediaContentLength("1048576"), 1_048_576);
  assert.equal(parseMediaContentLength(" 25 "), 25);
  assert.equal(parseMediaContentLength(null), null);
  assert.equal(parseMediaContentLength("1.5"), null);
  assert.equal(parseMediaContentLength("-1"), null);
});

test("上限以下を許可し、上限超過を拒否する", () => {
  assert.equal(evaluateMediaImageSize(10 * 1024 * 1024, limitedPolicy).allowed, true);
  assert.deepEqual(evaluateMediaImageSize(10 * 1024 * 1024 + 1, limitedPolicy), {
    allowed: false,
    byteLength: 10 * 1024 * 1024 + 1,
    reason: "too-large",
  });
});

test("無制限とサイズ不明の許可設定を独立して扱う", () => {
  assert.equal(evaluateMediaImageSize(null, limitedPolicy).allowed, false);
  assert.equal(evaluateMediaImageSize(null, { ...limitedPolicy, allowUnknownSize: true }).allowed, true);
  assert.equal(evaluateMediaImageSize(null, { maximumBytes: null, allowUnknownSize: false }).allowed, true);
});
