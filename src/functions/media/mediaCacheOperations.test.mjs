/** キャッシュ削除の一部失敗を成功と混同せず、他の削除は最後まで行う契約を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const { runCacheClearOperations, clearCacheDirectory } = loadTypeScriptModule(
  new URL("./mediaCacheOperations.ts", import.meta.url),
);

test("例外とSDKのfalseを集約し、失敗した種類を利用者へ返す", async () => {
  const calls = [];
  await assert.rejects(
    runCacheClearOperations([
      {
        label: "画像",
        run: async () => {
          calls.push("image");
          return false;
        },
      },
      {
        label: "原本",
        run: () => {
          calls.push("original");
          throw new Error("disk failure");
        },
      },
      {
        label: "サムネイル",
        run: async () => {
          calls.push("thumbnail");
        },
      },
    ]),
    (error) => {
      assert.match(error.message, /画像.*原本/);
      assert.equal(error.failures.length, 2);
      return true;
    },
  );
  assert.deepEqual(calls, ["image", "original", "thumbnail"]);
});

test("全削除に成功した場合だけ正常完了する", async () => {
  await runCacheClearOperations([
    { label: "画像", run: async () => true },
    { label: "原本", run: async () => {} },
  ]);
});

test("削除APIが例外を返さなくても、残存しているディレクトリを成功扱いにしない", () => {
  assert.throws(() => clearCacheDirectory({ exists: true, delete() {} }, "原本"), /原本.*削除できません/);
  clearCacheDirectory(
    {
      exists: false,
      delete() {
        throw new Error("must not run");
      },
    },
    "原本",
  );
});
