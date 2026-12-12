/** 同じ保存先へ同時にダウンロードしても後続の画像には別名を確保する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("同名のメディアは並行取得し、先行するコピー確定後に名前を決める", async () => {
  const writes = new Map([["画像.png", "既存の画像"]]);
  const downloads = [];
  const copies = [];
  let finishFirstCopy;
  class Directory {
    constructor(uri) {
      this.uri = uri;
      this.exists = true;
    }
    list() {
      return [...writes.keys()].map((name) => ({ name }));
    }
    create() {}
    delete() {
      this.exists = false;
    }
  }
  class File {
    constructor(_directory, name) {
      this.name = name;
    }
    rename(name) {
      this.name = name;
    }
    async copy() {
      copies.push(this.name);
      if (copies.length === 1)
        await new Promise((resolve) => {
          finishFirstCopy = resolve;
        });
      if (writes.has(this.name)) throw Error("同名のファイルが存在する");
      writes.set(this.name, this.media);
    }
  }
  const { saveMedia } = loadProjectModule(new URL("./saveMedia.native.ts", import.meta.url), {
    "expo-file-system": { Directory, File, Paths: { cache: "file:///cache" } },
    "expo-media-library": {},
    "react-native": { Platform: { OS: "android" } },
    "@/functions/media/mediaFileName": { getMediaFileName: () => "画像.png" },
    "@/functions/media/mediaRequestUrl": { getMediaRequestUrl: (url) => url, getMediaRequestHeaders: () => ({}) },
    "@/functions/media/downloadMediaFile": {
      downloadMediaFile: async (url, file) => {
        downloads.push(url);
        file.media = url;
        return file;
      },
    },
  });
  const options = { saveImmediately: true, directoryUri: "content://fixture/downloads" };
  const first = saveMedia({ previewUrl: "first-image" }, options);
  const second = saveMedia({ previewUrl: "second-image" }, options);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(downloads, ["first-image", "second-image"]);
  assert.deepEqual(copies, ["画像 (2).png"]);
  finishFirstCopy();
  assert.deepEqual(await Promise.all([first, second]), ["saved", "saved"]);
  assert.deepEqual(
    [...writes],
    [
      ["画像.png", "既存の画像"],
      ["画像 (2).png", "first-image"],
      ["画像 (3).png", "second-image"],
    ],
  );
});
