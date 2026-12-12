/** サイズ超過・読込失敗・成功・キャンセルを実行し、一時ファイルの寿命も確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

for (const platform of ["native", "web"]) {
  for (const kind of ["dat", "json"]) {
    const maximum = (kind === "dat" ? 25 : 8) * 1024 * 1024;
    function fixture({
      size = 2,
      actualSize = size,
      bytes = kind === "dat" ? new Uint8Array([65, 66]) : new TextEncoder().encode("{}"),
      fail = false,
      canceled = false,
    } = {}) {
      const calls = [];
      const file = {
        size: actualSize,
        exists: true,
        async bytes() {
          calls.push("read");
          if (fail) throw Error("read failure");
          return bytes;
        },
        slice(start, end) {
          assert.equal(start, 0);
          assert.equal(end, maximum + 1);
          return {
            arrayBuffer: async () => {
              calls.push("read");
              if (fail) throw Error("read failure");
              return new Blob([bytes]).slice(start, end).arrayBuffer();
            },
          };
        },
        open(mode) {
          assert.equal(mode, "r");
          calls.push("open");
          let offset = 0;
          return {
            readBytes(count) {
              assert.ok(offset + count <= maximum + 1);
              if (fail) throw Error("read failure");
              const chunk = bytes.subarray(offset, offset + count);
              offset += chunk.length;
              return chunk;
            },
            close() {
              calls.push("close");
            },
          };
        },
        delete() {
          calls.push("delete");
          this.exists = false;
        },
      };
      let options;
      const entry = kind === "dat" ? "../archive/datFileTransfer.ts" : "./jsonFileTransfer.ts";
      const picker = loadProjectModule(new URL(`./pickImportDocument.${platform}.ts`, import.meta.url), {
        "expo-document-picker": {
          getDocumentAsync: async (value) => {
            options = value;
            return { canceled, assets: [{ uri: "file:///synthetic", name: "test.dat", size, file }] };
          },
        },
        "expo-file-system": {
          FileMode: { ReadOnly: "r" },
          File: class {
            constructor() {
              Object.assign(this, file);
            }
          },
        },
      });
      const module = loadProjectModule(new URL(entry, import.meta.url), {
        "react-native": { Platform: { OS: platform === "web" ? "web" : "android" } },
        "@/functions/common/pickImportDocument": picker,
        "./pickImportDocument": picker,
        "@/functions/common/generatedFileDownload": {},
        "./generatedFileDownload": {},
      });
      return { calls, file, options: () => options, run: module[kind === "dat" ? "pickDatFile" : "importJsonFile"] };
    }
    test(`${platform}/${kind}: 上限超過は全体を読む前に拒否する`, async () => {
      const f = fixture({ size: maximum + 1 });
      await assert.rejects(f.run(), /超える/);
      assert.deepEqual(f.calls, platform === "native" ? ["delete"] : []);
      if (platform === "web") assert.equal(f.options().base64, false);
      else assert.equal(f.options().copyToCacheDirectory, true);
    });
    test(`${platform}/${kind}: 申告より実ファイルが大きいときも本文を開く前に拒否する`, async () => {
      const f = fixture({ size: 1, actualSize: maximum + 1 });
      await assert.rejects(f.run(), /超える/);
      assert.deepEqual(f.calls, platform === "native" ? ["delete"] : []);
    });
    test(`${platform}/${kind}: 上限ちょうどを許可し、実データを返す`, async () => {
      const bytes = new Uint8Array(maximum).fill(32);
      bytes.set([123, 125]);
      const f = fixture({ size: maximum, bytes });
      const result = await f.run();
      if (kind === "json") {
        assert.equal(result.length, maximum);
        assert.equal(result.trim(), "{}");
      } else {
        assert.equal(result.name, "test.dat");
        assert.deepEqual(result.bytes, bytes);
      }
      assert.deepEqual(f.calls, platform === "native" ? ["read", "delete"] : ["read"]);
    });
    test(`${platform}/${kind}: 読込エラーでも一時ファイルを後始末する`, async () => {
      const f = fixture({ fail: true });
      await assert.rejects(f.run(), /read failure/);
      assert.deepEqual(f.calls, platform === "native" ? ["read", "delete"] : ["read"]);
    });
    test(`${platform}/${kind}: サイズ不明でも上限を1バイト超えた時点で停止する`, async () => {
      const f = fixture({ size: null, bytes: new Uint8Array(maximum + 2) });
      await assert.rejects(f.run(), /超える/);
      assert.deepEqual(f.calls, platform === "native" ? ["open", "close", "delete"] : ["read"]);
    });
    test(`${platform}/${kind}: サイズ不明でも上限内の内容は最後まで読み取る`, async () => {
      const f = fixture({ size: 0, actualSize: 0 });
      const result = await f.run();
      if (kind === "json") assert.equal(result, "{}");
      else assert.deepEqual(result.bytes, new Uint8Array([65, 66]));
      assert.deepEqual(f.calls, platform === "native" ? ["open", "close", "delete"] : ["read"]);
    });
    test(`${platform}/${kind}: キャンセルは読込も削除もしない`, async () => {
      const f = fixture({ canceled: true });
      assert.equal(await f.run(), null);
      assert.deepEqual(f.calls, []);
    });
  }
}
