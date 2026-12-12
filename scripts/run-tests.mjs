/** 管理対象ディレクトリの実行テストを自動収集し、登録漏れを防ぐ。 */
import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const projectRoot = new URL("../", import.meta.url);
const roots = ["plugins", "scripts", "src"];
const files = (
  await Promise.all(
    roots.map(async (root) =>
      (
        await readdir(new URL(`${root}/`, projectRoot), { recursive: true })
      )
        .filter((path) => path.endsWith(".test.mjs"))
        .map((path) => `${root}/${path}`),
    ),
  )
)
  .flat()
  .sort();
if (files.length === 0) throw new Error("実行対象のテストが見つかりませんでした");

const result = spawnSync(
  process.execPath,
  ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--test", ...process.argv.slice(2), ...files],
  { cwd: fileURLToPath(projectRoot), stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
