/** 同じ保存先への複数出力と、遅延読込・書込みの失敗から再試行できることを確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** SDKの選択フォルダを差し替え、実際に残るファイル名と内容を記録する。 */
function fixture({ failWrite = false } = {}) {
  const files = new Map([["output.dat", "既存の本文"]]);
  const directory = {
    uri: "content://fixture/output",
    list: () => [...files.keys()].map((name) => ({ name })),
    createFile(name) {
      if (files.has(name)) throw Error(`既に存在する: ${name}`);
      files.set(name, "");
      return {
        write(contents) {
          if (failWrite && contents === "失敗する本文") {
            files.set(name, "一部の本文");
            throw Error("書込みに失敗");
          }
          files.set(name, contents);
        },
        delete() {
          files.delete(name);
        },
      };
    },
  };
  const api = loadProjectModule(new URL("./generatedFileDownload.native.ts", import.meta.url), {
    "expo-file-system": { Directory: { pickDirectoryAsync: async () => directory } },
  });
  return { ...api, files };
}

test("同名の生成ファイルを同じフォルダへ同時出力しても、両方を別名で残す", async () => {
  const f = fixture();
  const mime = "application/octet-stream";
  const results = await Promise.all([
    f.downloadGeneratedFile("先行の本文", "output.dat", mime),
    f.downloadGeneratedFile("後続の本文", "output.dat", mime),
  ]);
  assert.deepEqual(results, ["downloaded", "downloaded"]);
  assert.deepEqual(
    [...f.files],
    [
      ["output.dat", "既存の本文"],
      ["output (2).dat", "先行の本文"],
      ["output (3).dat", "後続の本文"],
    ],
  );
});

test("一括出力の途中で本文を読み込めなくても、空ファイルを残さず完了済み分を維持する", async () => {
  const f = fixture();
  await assert.rejects(
    f.downloadGeneratedFiles([
      { fileName: "output.dat", mimeType: "application/octet-stream", loadContents: async () => "新しい本文" },
      {
        fileName: "missing.dat",
        mimeType: "application/octet-stream",
        loadContents: async () => {
          throw Error("読込に失敗");
        },
      },
    ]),
    /読込に失敗/u,
  );
  assert.deepEqual(
    [...f.files],
    [
      ["output.dat", "既存の本文"],
      ["output (2).dat", "新しい本文"],
    ],
  );
});

test("書込み失敗で生じた部分ファイルを削除し、次の試行で同じ名前を使える", async () => {
  const f = fixture({ failWrite: true });
  const mime = "application/octet-stream";
  await assert.rejects(f.downloadGeneratedFile("失敗する本文", "output.dat", mime), /書込みに失敗/u);
  await f.downloadGeneratedFile("再試行の本文", "output.dat", mime);
  assert.deepEqual(
    [...f.files],
    [
      ["output.dat", "既存の本文"],
      ["output (2).dat", "再試行の本文"],
    ],
  );
});
