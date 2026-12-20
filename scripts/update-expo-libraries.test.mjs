/** 外部の更新コマンドだけを置き換え、実際のlib-updでテストを呼び分ける。 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { alignExpoDependencies } from "./update-expo-sdk.mjs";

test("最終的なnpm・Androidの版が変わった場合だけnpm testを実行する", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ole lib update "));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ["scripts", "plugins", "node_modules/expo"]) await mkdir(join(root, dir), { recursive: true });
  const script = join(root, "scripts/update-expo-libraries.sh");
  await copyFile(new URL("./update-expo-libraries.sh", import.meta.url), script);
  await writeFile(join(root, "package.json"), "{}");
  await writeFile(join(root, "node_modules/expo/bundledNativeModules.json"), "{}");
  await writeFile(
    join(root, "mise"),
    `#!/usr/bin/env bash
shift 2
case "$1 $2" in
  "node -e") exec "$@" ;;
  "node ./scripts/update-expo-sdk.mjs") echo SDK_UPDATED ;;
  "node ./scripts/update-android-libraries.mjs") cp next.json "$TARGET" ;;
  "npm test") echo TEST_CALLED ;;
esac
`,
    { mode: 0o755 },
  );
  const lock = { packages: { "node_modules/a/node_modules/b": { version: "1.0.0" } } };
  const android = { emoji2: "androidx.emoji2:emoji2-bundled:1.7.0", expo: { okHttpVersion: "4.9.2" } };
  for (const [target, next, expected] of [
    ["package-lock.json", { ...lock, lockfileVersion: 3 }, false],
    ["package-lock.json", { packages: { "node_modules/a/node_modules/b": { version: "1.0.1" } } }, true],
    ["plugins/androidLibraries.json", { ...android, emoji2: "androidx.emoji2:emoji2-bundled:1.8.0" }, true],
    ["plugins/androidLibraries.json", { ...android, expo: { okHttpVersion: "4.12.0" } }, true],
  ]) {
    await writeFile(join(root, "package-lock.json"), JSON.stringify(lock));
    await writeFile(join(root, "plugins/androidLibraries.json"), JSON.stringify(android));
    await writeFile(join(root, "next.json"), JSON.stringify(next));
    const output = execFileSync("bash", [script, "--allow-dirty"], {
      env: { ...process.env, PATH: `${root}:${process.env.PATH}`, TARGET: target },
      encoding: "utf8",
    });
    assert.ok(output.includes("SDK_UPDATED"));
    assert.equal(output.includes("TEST_CALLED"), expected);
  }
});

test("SDKメジャーをまたいで更新先のReactとネイティブ依存を同時に揃える", () => {
  const manifest = { dependencies: { expo: "57.0.34", react: "19.2.3", "react-native": "0.86.3", other: "1.0.0" } };
  const bundled = { react: "19.3.0", "react-native": "0.88.2", "expo-image": "~58.0.19" };
  alignExpoDependencies(manifest, "58.1.4", bundled);
  assert.deepEqual(manifest.dependencies, {
    expo: "58.1.4",
    react: "19.3.0",
    "react-native": "0.88.2",
    other: "1.0.0",
  });
  assert.throws(() => alignExpoDependencies(manifest, "59.0.0-beta.1", bundled), /正式版/u);
  assert.throws(() => alignExpoDependencies(manifest, "59.0.0", { ...bundled, react: "20.0.0-rc.1" }), /安定版/u);
});
