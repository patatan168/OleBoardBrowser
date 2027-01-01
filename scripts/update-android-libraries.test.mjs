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
    onnxRuntime: libraries.onnxRuntime,
    expo: { animationVersion: libraries.expo.animationVersion },
  });
  await writeFile(file, before);
  const metadata = new Map([
    [
      "https://repo.maven.apache.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/maven-metadata.xml",
      libraries.onnxRuntime.split(":")[2],
    ],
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

test("画像判定の依存と許諾文を一緒に更新し、告知が不完全なら旧版を保持する", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ole safety libraries "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await symlink(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  await mkdir(join(dir, "plugins"));
  const licenses = join(dir, "assets/licenses");
  await mkdir(licenses, { recursive: true });
  const file = join(dir, "plugins/androidLibraries.json");
  const config = {
    cronet: libraries.cronet,
    onnxRuntime: "com.microsoft.onnxruntime:onnxruntime-android:1.0.0",
    expo: { animationVersion: "3.0.0" },
  };
  await writeFile(file, JSON.stringify(config));
  const old = join(licenses, "onnxruntime-android-1.0.0.txt");
  await writeFile(old, "old");
  const runtime = join(dir, "modules/image-safety/runtime");
  await mkdir(runtime, { recursive: true });
  const oldArchive = join(runtime, "onnxruntime-image-1.0.0.aar");
  const nextArchive = join(runtime, "onnxruntime-image-1.1.0.aar");
  await writeFile(oldArchive, "old AAR");
  let complete = false;
  const get = async (url) => {
    if (url.endsWith("maven-metadata.xml")) {
      const version = url.includes("cronet") ? libraries.cronet.split(":")[2] : "1.1.0";
      return new Response(`<metadata><version>${version}</version></metadata>`);
    }
    if (url.endsWith(".pom"))
      return new Response(
        "<groupId>org.aomedia.avif.android</groupId><artifactId>avif</artifactId><version>1.1.1.1234abcd</version>",
      );
    if (url.endsWith("/libavif/1234abcd/LICENSE")) return new Response("Redistribution and use ".repeat(100));
    if (url.includes("APNG4Android")) {
      assert.ok(url.endsWith(`/v${libraries.expo.animationVersion}/LICENSE`));
      return new Response("Apache License ".repeat(100));
    }
    assert.ok(url.includes("/microsoft/onnxruntime/v1.1.0/"));
    if (url.endsWith("LICENSE")) return new Response("MIT License ".repeat(100));
    return new Response(complete ? "THIRD PARTY SOFTWARE NOTICES ".repeat(100) : "missing");
  };
  await assert.rejects(updateAndroidLibraries(dir, get), /ライセンス/);
  assert.equal(await readFile(old, "utf8"), "old");
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), config);
  complete = true;
  await assert.rejects(
    updateAndroidLibraries(dir, get, async () => {
      await writeFile(nextArchive, "partial");
      throw new Error("native build failed");
    }),
    /native build failed/,
  );
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")), config);
  assert.equal(await readFile(oldArchive, "utf8"), "old AAR");
  await assert.rejects(readFile(nextArchive), { code: "ENOENT" });
  await assert.rejects(readFile(join(licenses, "onnxruntime-android-1.1.0.txt")), { code: "ENOENT" });
  await updateAndroidLibraries(dir, get, async (project, version) => {
    assert.equal(project, dir);
    assert.equal(version, "1.1.0");
    await writeFile(nextArchive, "new AAR");
  });
  assert.equal(await readFile(nextArchive, "utf8"), "new AAR");
  await assert.rejects(readFile(oldArchive), { code: "ENOENT" });
  assert.equal(
    JSON.parse(await readFile(file, "utf8")).onnxRuntime,
    "com.microsoft.onnxruntime:onnxruntime-android:1.1.0",
  );
  assert.match(await readFile(join(licenses, "onnxruntime-android-1.1.0.txt"), "utf8"), /MIT License.*\n\nTHIRD PARTY/);
  assert.match(
    await readFile(join(licenses, `apng4android-${libraries.expo.animationVersion}.txt`), "utf8"),
    /Apache License[\s\S]+libavif Android 1\.1\.1\.1234abcd/,
  );
  await assert.rejects(readFile(old), { code: "ENOENT" });
});
