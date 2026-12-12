/** 実際のテスト起動スクリプトを隔離したプロジェクトで実行し、収集漏れと失敗の隠蔽を防ぐ。 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

/** 3つの探索ルートを持つ空の作業場を作り、テスト終了時に片付ける。 */
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "ole test runner "));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const dir of ["plugins", "scripts", "src/nested/deep"]) await mkdir(join(root, dir), { recursive: true });
  await copyFile(new URL("./run-tests.mjs", import.meta.url), join(root, "scripts/run-tests.mjs"));
  // 親のnode:test内部フラグを子プロセスの独立したCLI実行へ持ち込まない。
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  return {
    write: (file, source) => writeFile(join(root, file), source),
    run: (...args) =>
      spawnSync(process.execPath, [join(root, "scripts/run-tests.mjs"), ...args], {
        env,
        cwd: tmpdir(),
        encoding: "utf8",
        timeout: 20_000,
      }),
  };
}
test("テスト起動は実行場所に依存せず3ルートの深い階層を収集する", async (t) => {
  const f = await fixture(t);
  for (const [file, label] of [
    ["plugins/plugin.test.mjs", "plugin"],
    ["scripts/script.test.mjs", "script"],
    ["src/nested/deep/source.test.mjs", "source"],
  ]) {
    await f.write(file, `import test from 'node:test'; test('${label}', () => {});`);
  }
  await f.write("src/nested/deep/ignored.mjs", "throw new Error('not a test');");
  const r = f.run("--test-reporter=tap");
  assert.ifError(r.error);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  for (const label of ["plugin", "script", "source"]) assert.match(r.stdout, new RegExp(`ok \\d+ - ${label}`));
  assert.match(r.stdout, /# tests 3\b/);
});
test("収集したテストの失敗を終了コードへ伝える", async (t) => {
  const f = await fixture(t);
  await f.write(
    "src/nested/deep/fail.test.mjs",
    "import test from 'node:test'; test('expected failure', () => { throw Error('sentinel failure'); });",
  );
  const r = f.run("--test-reporter=tap");
  assert.ifError(r.error);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /sentinel failure/);
});
test("テスト0件を成功扱いにしない", async (t) => {
  const f = await fixture(t);
  const r = f.run();
  assert.ifError(r.error);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /実行対象のテストが見つかりませんでした/);
});
