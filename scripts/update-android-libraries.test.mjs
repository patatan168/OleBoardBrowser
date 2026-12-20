import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { expoLibraries, selectVersion, updateAndroidLibraries } from "./update-android-libraries.mjs";

const root = join(import.meta.dirname, "..");
const libraries = JSON.parse(await readFile(join(root, "plugins/androidLibraries.json"), "utf8"));

test("同一メジャーの安定版を数値順で選び、先行版・次のメジャー・降格を避ける", () => {
  const xml =
    "<metadata><version>1.10.0</version><version>1.9.1</version><version>2.0.0</version><version>1.11.0-rc01</version></metadata>";
  assert.equal(selectVersion("1.7.0", xml), "1.10.0");
  assert.equal(selectVersion("1.10.1", xml), "1.10.1");
  assert.throws(() => selectVersion("1.7.0", "<metadata><version>1.9.0</version>"), /安定版一覧/);
});

test("アプリとAndroidテストが共有する版は導入済みのExpo・Expo Imageと一致する", async () => {
  assert.deepEqual(await expoLibraries(root), libraries.expo);
});

test("Emoji2更新とExpoの同期を再実行しても結果が変わらず、取得失敗時は元の定義を保つ", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ole android libraries "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await symlink(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  await mkdir(join(dir, "plugins"));
  const file = join(dir, "plugins/androidLibraries.json");
  const before = JSON.stringify({
    emoji2: "androidx.emoji2:emoji2-bundled:1.6.0",
    junit: "junit:junit:4.13.1",
    cronet: "org.chromium.net:cronet-bundled:500.1.0",
    expo: {},
  });
  await writeFile(file, before);
  const metadata = new Map([
    ["https://dl.google.com/dl/android/maven2/androidx/emoji2/emoji2-bundled/maven-metadata.xml", "1.7.0"],
    ["https://repo.maven.apache.org/maven2/junit/junit/maven-metadata.xml", "4.13.2"],
    ["https://dl.google.com/dl/android/maven2/org/chromium/net/cronet-bundled/maven-metadata.xml", "500.1.1"],
  ]);
  const get = async (url) => {
    if (url.endsWith(".aar") || url.endsWith(".sha256")) return new Response("broken");
    assert.ok(metadata.has(url), url);
    return new Response(`<metadata><version>${metadata.get(url)}</version></metadata>`);
  };
  await assert.rejects(updateAndroidLibraries(dir, get), /SHA-256/);
  assert.equal(await readFile(file, "utf8"), before);
  metadata.set("https://dl.google.com/dl/android/maven2/org/chromium/net/cronet-bundled/maven-metadata.xml", "500.1.0");
  await updateAndroidLibraries(dir, get);
  const first = await readFile(file, "utf8");
  const updated = JSON.parse(first);
  assert.equal(updated.emoji2, "androidx.emoji2:emoji2-bundled:1.7.0");
  assert.equal(updated.junit, "junit:junit:4.13.2");
  assert.deepEqual(updated.expo, libraries.expo);
  await updateAndroidLibraries(dir, get);
  assert.equal(await readFile(file, "utf8"), first);
});
