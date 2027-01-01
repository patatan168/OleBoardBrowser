import test from "node:test";
import { verifyImageRuntime } from "./verify-image-runtime.mjs";

test("画像専用の AAR は固定版・モデル・告知と一致し、4 ABI と 16 KiB ページに対応する", () => {
  verifyImageRuntime();
});
