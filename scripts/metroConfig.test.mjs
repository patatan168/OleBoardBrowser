/** 開発サーバーが検証用のビルド成果物を走査しないことを検証する。 */
import assert from "node:assert/strict";
import { join } from "node:path";
import test from "node:test";
import config from "../metro.config.js";

const isBlocked = (relativePath) =>
  config.resolver.blockList.some((pattern) => pattern.test(join(config.projectRoot, relativePath)));

test("ローカルの検証用ビルドを除外し、アプリとExpoの静的描画用モジュールを解決できる", () => {
  assert.equal(isBlocked(".expo/thumbnail-rendering"), true);
  assert.equal(isBlocked(".expo/android-release-build-cache/working/build/node_modules"), true);
  assert.equal(isBlocked(".expo/static-tmp/render.js"), false);
  assert.equal(isBlocked("src/app/index.tsx"), false);
  assert.equal(isBlocked("node_modules/expo-router/entry.js"), false);
});

test("Androidの生成先は親ディレクトリから除外し、モジュールのソースとJS配布物は監視する", () => {
  for (const root of ["modules/android-scroll-placeholder", "node_modules/expo-image", "node_modules/@expo/log-box"]) {
    for (const output of ["build", ".gradle", ".cxx"]) {
      const directory = `${root}/android/${output}`;
      assert.ok(isBlocked(directory), directory);
      assert.ok(isBlocked(`${directory}/intermediates/debug`));
    }
    assert.ok(!isBlocked(`${root}/android/build.gradle`));
    assert.ok(!isBlocked(`${root}/android/src/main`));
    assert.ok(!isBlocked(`${root}/build/index.js`));
  }
});

test("Expoのネイティブ配布物だけを監視から外す", () => {
  assert.ok(isBlocked("node_modules/expo-image/prebuilds"));
  assert.ok(isBlocked("node_modules/expo-image/prebuilds/spm-deps/libavif/release/libavif.xcframework/dSYMs"));
  assert.ok(isBlocked("node_modules/expo-video/prebuilds/output"));
  assert.ok(!isBlocked("node_modules/expo-image/build/index.js"));
  assert.ok(!isBlocked("node_modules/expo-image/prebuilds.js"));
  assert.ok(!isBlocked("node_modules/example/prebuilds/index.js"));
});
