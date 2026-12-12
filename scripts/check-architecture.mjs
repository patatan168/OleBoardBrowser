/** 製品ソースの責務の向きと循環を検査し、違反があれば通常の検証を失敗させる。 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeSourceArchitecture } from "./architecture/sourceGraph.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const paths = (await readdir(path.join(root, "src"), { recursive: true })).filter(
  (file) => /\.tsx?$/u.test(file) && !file.includes(".test.") && !file.endsWith(".d.ts"),
);
const sources = await Promise.all(
  paths.map(async (file) => [
    `src/${file.replaceAll("\\", "/")}`,
    await readFile(path.join(root, "src", file), "utf8"),
  ]),
);
const results = analyzeSourceArchitecture(new Map(sources));
for (const result of results) {
  console.log(
    `${result.platform}: ${result.files}ファイル、循環${result.cycles.length}件、逆依存${result.layerViolations.length}件`,
  );
  if (result.cycles.length || result.layerViolations.length) {
    console.error(JSON.stringify(result, null, 2));
    process.exitCode = 1;
  }
}
