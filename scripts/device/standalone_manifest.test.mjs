/** OTAが残った古い生成物を受け付けず、同梱コードを使うManifestだけを検証する。 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./standalone_manifest.py", import.meta.url));
/** 実際のCLIへXMLを渡し、終了状態とエラーを記録する。 */
function verify(metadata) {
  return spawnSync("python3", [script, "-"], {
    input: `<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application>${metadata}</application></manifest>`,
    encoding: "utf8",
  });
}
const entry = (name, value) => `<meta-data android:name="expo.modules.updates.${name}" android:value="${value}"/>`;

test("SDKが出す無効設定と、更新モジュールのないManifestを受け付ける", () => {
  for (const metadata of [
    "",
    entry("ENABLED", "false"),
    entry("ENABLED", "false") +
      entry("EXPO_UPDATES_CHECK_ON_LAUNCH", "ALWAYS") +
      entry("EXPO_UPDATES_LAUNCH_WAIT_MS", "0"),
  ]) {
    const result = verify(metadata);
    assert.equal(result.status, 0, result.stderr);
  }
});
for (const metadata of [
  entry("ENABLED", "true"),
  entry("ENABLED", "@bool/enabled"),
  entry("ENABLED", "false") + entry("EXPO_UPDATE_URL", "https://example.invalid/updates"),
  entry("EXPO_RUNTIME_VERSION", "old-runtime"),
  entry("UPDATES_CONFIGURATION_REQUEST_HEADERS_KEY", "production"),
  entry("ENABLED", "true") + entry("ENABLED", "false"),
]) {
  test(`古い更新設定を含む生成物を拒否する: ${metadata}`, () => {
    const result = verify(metadata);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /更新設定/u);
  });
}

test("ビルドは廃止したUpdatesタスクを呼ばず、JSバンドルを明示的に再生成する", () => {
  for (const name of ["../build-android-apk.sh", "./build_validation.py"]) {
    const source = readFileSync(new URL(name, import.meta.url), "utf8");
    assert.doesNotMatch(source, /createReleaseUpdatesResources|EXPO_UPDATES_WORKFLOW_OVERRIDE/u);
    assert.match(source, /createBundleReleaseJsAndAssets[\s\S]*?--rerun/u);
  }
});
