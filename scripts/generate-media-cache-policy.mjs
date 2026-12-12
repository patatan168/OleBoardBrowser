/** 共有キャッシュポリシーに対応する、追跡可能なKotlin規則を生成・検査する。 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createNativeMediaCachePolicy } = require("../plugins/mediaCachePolicy.js");
const target = new URL(
  "../modules/android-animated-image/android/src/main/java/expo/modules/androidanimatedimage/MediaCachePolicy.generated.kt",
  import.meta.url,
);
const generated = createNativeMediaCachePolicy();
if (process.argv.includes("--check")) {
  if ((await readFile(target, "utf8")) !== generated)
    throw new Error("キャッシュ規則が未生成です。npm run cache-policy:generate を実行してください。");
} else {
  await writeFile(target, generated, "utf8");
}
