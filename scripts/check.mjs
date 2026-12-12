/** Nodeテスト・型・静的検査を同じ入口から実行し、失敗時はそこで停止する。 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
for (const script of ["test", "typecheck", "architecture:check", "lint", "licenses:check"]) {
  const result = spawnSync("npm", ["run", script], { cwd: root, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
