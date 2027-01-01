import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..");
const modulePath = join(root, "modules/image-safety");
const libraries = JSON.parse(readFileSync(join(root, "plugins/androidLibraries.json"), "utf8"));
const version = libraries.onnxRuntime.split(":")[2];
const archive = join(modulePath, "runtime", `onnxruntime-image-${version}.aar`);

/** 配布する AAR の中身を読み、版の更新漏れや一部 ABI の欠落を検出する。 */
function entry(name, file = archive) {
  return execFileSync("unzip", ["-p", file, name], { maxBuffer: 64 * 1024 * 1024 });
}

/** EAS の準備前に入力を確認し、APK・AAB 作成後はモデルと全 ABI のライブラリを照合する。 */
export function verifyImageRuntime(artifact, targetAbi) {
  const abis = { "arm64-v8a": 183, "armeabi-v7a": 40, x86: 3, x86_64: 62 };
  if (targetAbi) assert.ok(Object.hasOwn(abis, targetAbi), "不明な ABI です");
  const prefix = artifact?.endsWith(".aab") ? "base/" : "";
  assert.ok(
    existsSync(archive),
    `専用 AAR がありません。リポジトリから復元するか npm run image-safety:runtime を実行してください。
${archive}`,
  );
  const manifest = JSON.parse(entry("META-INF/image-runtime.json"));
  const model = readFileSync(join(modulePath, "android/src/main/assets/image-safety-xs.ort"));
  assert.equal(model.toString("ascii", 4, 8), "ORTM", "画像判定モデルが ORT 形式ではありません");
  assert.ok(
    !existsSync(join(modulePath, "android/src/main/assets/image-safety-xs.onnx")),
    "変換前のモデルが残っています",
  );
  assert.equal(manifest.version, version);
  if (artifact) {
    const path = `${prefix}assets/image-safety-xs.ort`;
    assert.ok(model.equals(entry(path, artifact)), "配布用モデルが異なります");
    // AAB 自体の圧縮方式は、配信時に生成される APK の圧縮方式とは独立する。
    if (artifact.endsWith(".apk")) {
      const info = execFileSync("unzip", ["-lv", artifact, path], { encoding: "utf8" });
      assert.match(info, /^\s*\d+\s+Stored\s/m, "画像判定モデルが圧縮されているため直接読み込めません");
    }
  }
  assert.equal(
    manifest.modelSha256,
    createHash("sha256").update(model).digest("hex"),
    "モデル変更後は npm run image-safety:runtime を実行してください",
  );
  assert.match(manifest.sourceSha256, /^[a-f0-9]{64}$/);
  const notices = entry("META-INF/NOTICE.txt").toString();
  assert.match(notices, /Eigen source code \(MPL 2\.0/);
  assert.ok(notices.includes(`onnxruntime/v${version}/cmake/patches/eigen/`));
  assert.match(notices, /MIT License[\s\S]+THIRD PARTY SOFTWARE NOTICES/);
  assert.ok(manifest.operators.includes("com.microsoft.nchwc;1;Conv,ReorderInput,ReorderOutput"));
  assert.deepEqual(
    entry("META-INF/NOTICE.txt"),
    readFileSync(join(root, `assets/licenses/onnxruntime-android-${version}.txt`)),
  );
  assert.ok(entry("classes.jar").length > 0);

  for (const [abi, machine] of Object.entries(abis)) {
    if (targetAbi && targetAbi !== abi) continue;
    const names = ["libonnxruntime.so", "libonnxruntime4j_jni.so"];
    if (artifact) names.push("libimage_safety_heap.so");
    for (const name of names) {
      // 解放用ライブラリはアプリのビルド時に生成する。専用 AAR には含めない。
      const packaged = artifact && entry(`${prefix}lib/${abi}/${name}`, artifact);
      const elf = name === "libimage_safety_heap.so" ? packaged : entry(`jni/${abi}/${name}`);
      if (packaged && name !== "libimage_safety_heap.so")
        assert.ok(elf.equals(packaged), `配布用の ${abi}/${name} が専用 AAR と異なります`);
      assert.equal(elf.readUInt32BE(0), 0x7f454c46);
      assert.equal(elf.readUInt16LE(18), machine);
      if (!abi.includes("64")) continue;
      assert.equal(elf[4], 2);
      const start = Number(elf.readBigUInt64LE(32));
      const size = elf.readUInt16LE(54);
      const count = elf.readUInt16LE(56);
      let loads = 0;
      for (let i = 0; i < count; i++) {
        const offset = start + i * size;
        if (elf.readUInt32LE(offset) !== 1) continue;
        loads++;
        assert.ok(elf.readBigUInt64LE(offset + 48) >= 16384n, `${abi}/${name}`);
      }
      assert.ok(loads > 0);
    }
  }
}

if (import.meta.main) {
  verifyImageRuntime(process.argv[2], process.argv[3]);
  console.log(`画像判定用 ONNX Runtime ${version} のモデル・告知・${process.argv[3] ?? "4 ABI"} を確認しました。`);
}
