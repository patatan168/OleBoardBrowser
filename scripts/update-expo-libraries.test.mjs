/** 外部の更新コマンドだけを置き換え、実際のlib-updでテストを呼び分ける。 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { selectNodeLtsVersions, toolchainCandidates } from "./toolchainVersions.mjs";
import { alignExpoDependencies } from "./update-expo-sdk.mjs";

async function fixture(t) {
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
case "$1" in
  install) exit 0 ;;
  use) echo "PIN $3 $4"; exit 0 ;;
esac
shift 2
# miseが指定版より先にNode.js同梱のnpmを解決する場合も再現する。
if [[ "$1" == npm || "$1" == npx ]]; then exit 9; fi
if [[ "$1" == env ]]; then shift; fi
case "$1 $2" in
  "node -p") echo "\${MISE_NODE_VERSION:-24.1.0}" ;;
  "npm --version") echo "\${MISE_NPM_VERSION:-11.0.0}" ;;
  "node ./scripts/toolchainVersions.mjs") echo "$CANDIDATES" ;;
  "node -e") exec "$@" ;;
  "node ./scripts/update-expo-sdk.mjs") echo SDK_UPDATED ;;
  "node ./scripts/update-android-libraries.mjs") cp next.json "$TARGET" ;;
  "npx expo")
    if [[ "$3" == export ]]; then
      [[ "$4 $5" == "--platform android" ]] || exit 2
      echo "BUILD $MISE_NODE_VERSION:$MISE_NPM_VERSION"
      if [[ "$FAIL_BUILDS" == *"$MISE_NODE_VERSION:$MISE_NPM_VERSION"* ]]; then exit 1; fi
    fi ;;
  "npm ci") echo "REINSTALL $MISE_NODE_VERSION:$MISE_NPM_VERSION" ;;
  "npm test") echo TEST_CALLED; exit "$TEST_STATUS" ;;
esac
`,
    { mode: 0o755 },
  );
  const lock = { packages: { "node_modules/a/node_modules/b": { version: "1.0.0" } } };
  const android = { emoji2: "androidx.emoji2:emoji2-bundled:1.7.0", expo: { okHttpVersion: "4.9.2" } };
  const run = async ({ target = "package-lock.json", next = lock, ...env } = {}) => {
    await writeFile(join(root, "package-lock.json"), JSON.stringify(lock));
    await writeFile(join(root, "plugins/androidLibraries.json"), JSON.stringify(android));
    await writeFile(join(root, "next.json"), JSON.stringify(next));
    return spawnSync("bash", [script, "--allow-dirty"], {
      env: {
        ...process.env,
        PATH: `${root}:${process.env.PATH}`,
        TARGET: target,
        CANDIDATES: "24.1.0:11.0.0",
        TEST_STATUS: "0",
        ...env,
      },
      encoding: "utf8",
    });
  };
  return { run, lock, android };
}

test("最終的なnpm・Androidの依存版が変わった場合だけビルドとnpm testを実行する", async (t) => {
  const { run, lock, android } = await fixture(t);
  for (const [target, next, expected] of [
    ["package-lock.json", { ...lock, lockfileVersion: 3 }, false],
    ["package-lock.json", { packages: { "node_modules/a/node_modules/b": { version: "1.0.1" } } }, true],
    ["plugins/androidLibraries.json", { ...android, emoji2: "androidx.emoji2:emoji2-bundled:1.8.0" }, true],
    ["plugins/androidLibraries.json", { ...android, expo: { okHttpVersion: "4.12.0" } }, true],
  ]) {
    const { status, stdout, stderr } = await run({ target, next });
    assert.equal(status, 0, stderr);
    assert.ok(stdout.includes("SDK_UPDATED"));
    assert.equal(stdout.includes("BUILD "), expected);
    assert.equal(stdout.includes("TEST_CALLED"), expected);
    assert.ok(!stdout.includes("PIN "));
  }
});

test("サポート中のLTSを各1件、対応するnpm正式版と組み合わせる", () => {
  const active = { lts: "2025-10-01", end: "2028-04-30" };
  const schedule = { v22: { ...active, end: "2026-12-01" }, v24: active, v26: active, v27: active };
  const releases = ["v24.9.1", "v26.3.1", "v24.10.0", "v26.3.11", "v26.3.2", "v27.1.0-rc.1", "v22.9.1"].map(
    (version) => ({ version, lts: "LTS" }),
  );
  releases.push({ version: "v27.0.0", lts: false });
  const nodes = selectNodeLtsVersions(releases, schedule, "2026-12-01");
  assert.deepEqual(nodes, ["26.3.11", "24.10.0"]);
  assert.throws(() => selectNodeLtsVersions(releases, schedule, "2029-01-01"), /LTS/);
  const registry = {
    "dist-tags": { latest: "12.1.0" },
    versions: {
      "12.1.0": { engines: { node: ">=26" } },
      "12.0.0-beta.1": {},
      "11.9.0": {},
      "11.10.0": {},
      "11.11.0": { deprecated: "old" },
      "13.0.0": {},
    },
  };
  assert.deepEqual(toolchainCandidates(nodes, registry, "11.1.0"), [
    "26.3.11:12.1.0",
    "26.3.11:11.10.0",
    "24.10.0:11.10.0",
  ]);
  assert.deepEqual(toolchainCandidates(nodes, registry, "12.0.0"), toolchainCandidates(nodes, registry, "11.1.0"));
  registry["dist-tags"].latest = "12.0.0-beta.1";
  assert.throws(() => toolchainCandidates(nodes, registry, "11.1.0"), /正式版/);
});

test("Node.jsまたはnpmだけの更新も検証し、ビルド失敗時だけ次の候補を試す", async (t) => {
  const { run } = await fixture(t);
  const pairs = ["26.2.0:12.0.0", "24.3.0:12.0.0", "26.2.0:11.1.0"];
  const CANDIDATES = pairs.join(" ");
  for (const attempts of [["24.1.0:12.0.0"], ["26.2.0:11.0.0"], pairs.slice(0, 2), pairs]) {
    const { status, stdout, stderr } = await run({
      CANDIDATES: attempts.join(" "),
      FAIL_BUILDS: attempts.slice(0, -1).join(" "),
    });
    assert.equal(status, 0, stderr);
    assert.deepEqual(
      stdout.match(/^BUILD .+$/gm),
      attempts.map((v) => `BUILD ${v}`),
    );
    assert.deepEqual(
      stdout.match(/^REINSTALL .+$/gm) ?? [],
      attempts.slice(1).map((v) => `REINSTALL ${v}`),
    );
    const [node, npm] = attempts.at(-1).split(":");
    assert.ok(stdout.includes(`TEST_CALLED\nPIN node@${node} npm@${npm}`));
  }
  for (const env of [{ FAIL_BUILDS: CANDIDATES }, { TEST_STATUS: "1" }]) {
    const { status, stdout } = await run({ CANDIDATES, ...env });
    assert.equal(status, 1);
    assert.ok(!stdout.includes("PIN "));
    assert.equal(stdout.match(/^BUILD /gm).length, env.TEST_STATUS ? 1 : 3);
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
