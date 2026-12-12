/** 開発サーバーが検証用のビルド成果物を走査しないことを検証する。 */
import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import config from "../metro.config.js";

test("ローカルの検証用ビルドを除外し、アプリとExpoの静的描画用モジュールを解決できる", () => {
  const isBlocked = (relativePath) =>
    config.resolver.blockList.some((pattern) => pattern.test(join(config.projectRoot, relativePath)));

  assert.equal(isBlocked(".expo/thumbnail-rendering"), true);
  assert.equal(isBlocked(".expo/android-release-build-cache/working/build/node_modules"), true);
  assert.equal(isBlocked(".expo/static-tmp/render.js"), false);
  assert.equal(isBlocked("src/app/index.tsx"), false);
  assert.equal(isBlocked("node_modules/expo-router/entry.js"), false);
});
