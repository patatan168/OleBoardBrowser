import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as policy from "./boardUpdateSoundPolicy.ts";

test("非同期コピーが完了してからサイズを検証し、永続ファイルのIDを返す", async () => {
  let finishCopy;
  const pending = new Promise((resolve) => {
    finishCopy = resolve;
  });
  let destination;
  class File {
    constructor(parent, name) {
      this.uri = name ? `${parent.uri}/${name}` : parent;
      this.exists = !name;
      this.size = name ? 0 : 8;
      if (name) destination = this;
    }
    async copy(target) {
      await pending;
      target.exists = true;
      target.size = 8;
    }
    delete() {
      this.exists = false;
    }
  }
  class Directory {
    constructor() {
      this.uri = "file://document/board-sounds";
    }
    create() {}
  }
  const exports = {};
  const code = ts.transpileModule(readFileSync(new URL("./boardSoundFile.native.ts", import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code, {
    exports,
    require: (name) =>
      name === "expo-file-system" ? { Directory, File, Paths: { document: "file://document" } } : policy,
  });
  let settled = false;
  const task = exports.importBoardSound({ uri: "file://cache/picked.wav", name: "test.wav" });
  void task.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false);
  finishCopy();
  const id = await task;
  assert.ok(policy.isBoardSoundId(id));
  assert.equal(destination.size, 8);
  assert.equal(destination.exists, true);
});
