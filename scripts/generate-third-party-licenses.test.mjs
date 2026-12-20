/** Git管理下・空白入りパス・別cwdでライセンス生成と非破壊の整合性検査を実行する。 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

test("リポジトリ外に一時ファイルを渡さず設定に沿って生成し、checkは不一致でも書き換えない", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ole license generator "));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of [
    "scripts",
    "plugins",
    "src/constants",
    "assets/licenses",
    "node_modules/@biomejs",
    "node_modules/synthetic",
  ]) {
    await mkdir(join(root, dir), { recursive: true });
  }
  await writeFile(join(root, "LICENSE"), "アプリ本体の本文\n");
  const init = spawnSync("git", ["init", "--quiet", root], { encoding: "utf8" });
  assert.ifError(init.error);
  assert.equal(init.status, 0, init.stderr);
  await writeFile(join(root, ".gitignore"), "node_modules/\n");
  await writeFile(
    join(root, "biome.json"),
    JSON.stringify({
      vcs: { enabled: true, clientKind: "git", useIgnoreFile: true },
      formatter: { indentStyle: "space", indentWidth: 4, lineWidth: 100 },
    }),
  );
  await copyFile(
    new URL("./generate-third-party-licenses.mjs", import.meta.url),
    join(root, "scripts/generate-third-party-licenses.mjs"),
  );
  await symlink(
    fileURLToPath(new URL("../node_modules/@biomejs/biome", import.meta.url)),
    join(root, "node_modules/@biomejs/biome"),
    "dir",
  );
  await writeFile(
    join(root, "package-lock.json"),
    JSON.stringify({
      packages: {
        "": {},
        "node_modules/synthetic": { version: "1.2.3", license: "MIT" },
      },
    }),
  );
  await writeFile(
    join(root, "node_modules/synthetic/package.json"),
    JSON.stringify({ name: "synthetic", version: "1.2.3" }),
  );
  await writeFile(join(root, "node_modules/synthetic/LICENSE"), "自作のライセンス検証文字列\n日本語の保持を確認\n");
  await writeFile(
    join(root, "plugins/androidLibraries.json"),
    JSON.stringify({
      emoji2: "androidx.emoji2:emoji2-bundled:1.99.0",
      cronet: "org.chromium.net:cronet-bundled:500.9.0",
    }),
  );
  for (const file of [
    "androidx-emoji2-bundled-template.txt",
    "cronet-bundled-500.9.0.txt",
    "textar-light-IPA-font-license-1.0.txt",
  ]) {
    await writeFile(join(root, "assets/licenses", file), "検証専用の手動ライセンス文字列\n");
  }
  const run = (...args) =>
    spawnSync(process.execPath, [join(root, "scripts/generate-third-party-licenses.mjs"), ...args], {
      cwd: tmpdir(),
      encoding: "utf8",
      timeout: 20000,
    });
  const generated = run();
  assert.ifError(generated.error);
  assert.equal(generated.status, 0, generated.stdout + generated.stderr);
  const output = pathToFileURL(join(root, "src/constants/thirdPartyLicenses.ts"));
  const source = await readFile(output, "utf8");
  const catalog = loadTypeScriptModule(output, {});
  assert.equal(catalog.APP_LICENSE_TEXT, "アプリ本体の本文\n");
  const entry = catalog.THIRD_PARTY_LICENSES.find((item) => item.name === "synthetic");
  assert.equal(catalog.THIRD_PARTY_LICENSES.find((item) => item.name.startsWith("AndroidX Emoji2")).version, "1.99.0");
  assert.equal(catalog.THIRD_PARTY_LICENSES.find((item) => item.name === "Cronet Bundled").version, "500.9.0");
  assert.equal(entry.version, "1.2.3");
  assert.equal(
    catalog.THIRD_PARTY_LICENSE_TEXTS[entry.licenseTextKey],
    "自作のライセンス検証文字列\n日本語の保持を確認",
  );
  assert.match(source, /^ {4}name: string;/m);
  const checked = run("--check");
  assert.ifError(checked.error);
  assert.equal(checked.status, 0, checked.stdout + checked.stderr);
  await writeFile(output, "// stale catalog\n");
  const stale = run("--check");
  assert.ifError(stale.error);
  assert.equal(stale.status, 1);
  assert.match(stale.stderr, /依存関係と一致しません/);
  assert.equal(await readFile(output, "utf8"), "// stale catalog\n");
});
