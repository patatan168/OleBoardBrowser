/** 同一commitの差分欠落と、前のcommitを二重適用する補正を防ぐ。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const { createNativeRelativeRebase } = loadTypeScriptModule(new URL("./nativeRelativeRebase.ts", import.meta.url));

test("同じcommitの正負の差分は合算し、次のcommitでは前回分を加算しない", () => {
  const first = createNativeRelativeRebase({ sequence: 4, offset: 100, relative: true }, 4, 30);
  const next = createNativeRelativeRebase(first, 4, -20);
  assert.equal(next.offset, 10);
  assert.equal(next.sequence, 6);
  assert.equal(createNativeRelativeRebase(next, 6, 50).offset, 50);
});

test("取消と絶対位置の大きな値は、相対補正へ持ち込まない", () => {
  assert.equal(createNativeRelativeRebase({ sequence: 5, offset: 150000, relative: false }, 4, -20).offset, -20);
});
