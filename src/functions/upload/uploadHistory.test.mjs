/** 履歴の期限・保存・インポートを実際の入出力で検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as urlPolicy from "../common/externalUrlPolicy.ts";
import * as storedJson from "../common/parseStoredSettingsJson.ts";
import * as queue from "../common/serialTaskQueue.ts";
import * as imports from "./uploadHistoryImport.ts";
import * as titles from "./uploadHistoryTitle.ts";

const NOW = 1_800_000_000_000;
const HOUR = 60 * 60 * 1000;
function entry(id, overrides = {}) {
  return {
    id,
    url: `https://example.com/${id}.png`,
    serviceId: "catbox",
    fileName: `${id}.png`,
    uploadedAt: NOW,
    mediaKind: "image",
    ...overrides,
  };
}
function fixture(initial = [], failFirstSave = false) {
  let stored = JSON.stringify(initial);
  const writes = [];
  const globals = {
    Date: class extends Date {
      static now() {
        return NOW;
      }
    },
  };
  const normalization = loadTypeScriptModule(
    new URL("./uploadHistoryNormalization.ts", import.meta.url),
    {
      "./uploadHistoryTitle.ts": titles,
      "@/functions/common/externalUrlPolicy": urlPolicy,
    },
    globals,
  );
  const api = loadTypeScriptModule(
    new URL("./uploadHistory.ts", import.meta.url),
    {
      "../common/parseStoredSettingsJson.ts": storedJson,
      "../common/serialTaskQueue.ts": queue,
      "@react-native-async-storage/async-storage": {
        getItem: async () => stored,
        setItem: async (key, value) => {
          if (failFirstSave) {
            failFirstSave = false;
            throw new Error("storage unavailable");
          }
          stored = value;
          writes.push({ key, value });
        },
        removeItem: async () => {
          stored = null;
        },
      },
      "@/functions/upload/uploadHistoryImport": imports,
      "@/functions/upload/uploadHistoryTitle": titles,
      "./uploadHistoryNormalization": normalization,
    },
    globals,
  );
  return { ...api, writes, stored: () => JSON.parse(stored) };
}
const plain = (value) => JSON.parse(JSON.stringify(value));

test("期限の1ms前は残し、期限到達時は除外する", () => {
  const { normalizeUploadHistory } = fixture();
  for (const [serviceId, hours] of [
    ["litterbox", 72],
    ["uguu", 3],
  ]) {
    const items = [
      entry("before", { serviceId, uploadedAt: NOW - hours * HOUR + 1 }),
      entry("at", { serviceId, uploadedAt: NOW - hours * HOUR }),
      entry("after", { serviceId, uploadedAt: NOW - hours * HOUR - 1 }),
    ];
    assert.deepEqual(
      plain(normalizeUploadHistory(items)).map((item) => item.id),
      ["before"],
    );
    assert.equal(normalizeUploadHistory(items, true).length, 3);
  }
});

test("期限不明の外部履歴と期限のないサービスは古くても残す", () => {
  const { normalizeUploadHistory } = fixture();
  for (const serviceId of ["catbox", "gyazo", "imgbb", "unknown", "litterbox", "uguu"]) {
    const item = entry(serviceId, { serviceId, uploadedAt: 0, retentionUnknown: true });
    assert.equal(normalizeUploadHistory([item]).length, 1);
    if (!["litterbox", "uguu"].includes(serviceId))
      assert.equal(normalizeUploadHistory([{ ...item, retentionUnknown: false }]).length, 1);
  }
});

test("不正な必須値を除外し、任意値を正規化する", () => {
  const { normalizeUploadHistory } = fixture();
  for (const value of [null, {}, "[]"]) assert.equal(normalizeUploadHistory(value).length, 0);
  const invalid = [
    null,
    1,
    {},
    entry("bad", { url: "http://example.com/a.png" }),
    entry("bad", { serviceId: "invalid" }),
    entry("bad", { uploadedAt: NaN }),
    entry("bad", { uploadedAt: Infinity }),
    entry("bad", { id: 1 }),
  ];
  assert.equal(normalizeUploadHistory(invalid).length, 0);
  const [normalized] = normalizeUploadHistory([
    entry("valid", { title: "  夏\nの画像  ", mediaKind: "invalid", fileName: null, remoteDeleteKey: 4 }),
  ]);
  assert.equal(normalized.title, "夏 の画像");
  assert.equal(normalized.mediaKind, "image");
  assert.equal(normalized.fileName, "");
  assert.equal(normalized.remoteDeleteKey, undefined);
});

test("新しい順に並べ、履歴上限100件を守る", () => {
  const { normalizeUploadHistory } = fixture();
  const result = normalizeUploadHistory(
    Array.from({ length: 105 }, (_, i) => entry(String(i), { uploadedAt: NOW + i })),
  );
  assert.equal(result.length, 100);
  assert.equal(result[0].id, "104");
  assert.equal(result.at(-1).id, "5");
});

test("外部URLを期限不明で保存し、同じURLの再追加は元の履歴を維持する", async () => {
  const api = fixture();
  await api.importUploadHistoryUrl("https://litter.catbox.moe/example.png", "タイトル");
  const saved = api.stored();
  assert.equal(saved[0].retentionUnknown, true);
  assert.equal(saved[0].title, "タイトル");
  assert.equal(saved[0].uploadedAt, NOW);
  await api.importUploadHistoryUrl(saved[0].url, "上書きしない");
  assert.deepEqual(api.stored(), saved);
  assert.equal(api.writes.length, 1);
});

test("一括保存は同一URLを置換し、他の履歴は保持する", async () => {
  const api = fixture([entry("old"), entry("keep")]);
  await api.recordUploads([entry("replacement", { url: entry("old").url, mediaKind: "video" })]);
  assert.deepEqual(
    api.stored().map((item) => item.id),
    ["replacement", "keep"],
  );
  assert.equal(api.stored()[0].mediaKind, "video");
});

test("復元では期限切れだけ除外し、期限不明の履歴は保存する", async () => {
  const api = fixture();
  await api.replaceUploadHistory([
    entry("expired", { serviceId: "uguu", uploadedAt: 0 }),
    entry("imported", { serviceId: "uguu", uploadedAt: 0, retentionUnknown: true }),
  ]);
  assert.deepEqual(
    api.stored().map((item) => item.id),
    ["imported"],
  );
  assert.deepEqual(plain(await api.loadUploadHistory()), api.stored());
});

test("外部から追加した画像はリモート削除の対象にしない", () => {
  const { canDeleteUploadedImage } = loadTypeScriptModule(
    new URL("./deleteUploadedImage.ts", import.meta.url),
    {
      "react-native": { Platform: { OS: "android" } },
    },
    { URL },
  );
  const settings = { deleteRemoteOnHistoryDelete: true, gyazoAccessToken: "test-token" };
  const own = entry("abcdef", { serviceId: "gyazo", url: "https://i.gyazo.com/abcdef.png" });
  assert.equal(canDeleteUploadedImage(own, settings), true);
  assert.equal(canDeleteUploadedImage({ ...own, retentionUnknown: true }, settings), false);
});

test("タイトル編集後も他の項目を保ち、指定URLだけを削除する", async () => {
  const api = fixture([entry("edit"), entry("keep")]);
  await api.updateUploadHistoryTitle(entry("edit").url, "  編集\nタイトル ");
  assert.equal(api.stored()[0].title, "編集 タイトル");
  assert.equal(api.stored()[1].id, "keep");
  await api.updateUploadHistoryTitle(entry("edit").url, " ");
  assert.equal(api.stored()[0].title, undefined);
  await api.removeUploadHistoryEntries([entry("edit").url]);
  assert.deepEqual(
    api.stored().map((item) => item.id),
    ["keep"],
  );
  await api.removeUploadHistoryEntry(entry("keep").url);
  assert.equal(api.stored(), null);
  assert.equal((await api.loadUploadHistory()).length, 0);
});

test("同時保存でも両方の履歴が残る", async () => {
  const api = fixture();
  await Promise.all([api.recordUpload(entry("a")), api.recordUpload(entry("b"))]);
  assert.deepEqual(
    api
      .stored()
      .map((item) => item.id)
      .sort(),
    ["a", "b"],
  );
});

test("削除と別件編集を重ねても削除した履歴が復活しない", async () => {
  const api = fixture([entry("a"), entry("b")]);
  await Promise.all([
    api.removeUploadHistoryEntry(entry("a").url),
    api.updateUploadHistoryTitle(entry("b").url, "edited"),
  ]);
  assert.deepEqual(
    api.stored().map((item) => item.id),
    ["b"],
  );
  assert.equal(api.stored()[0].title, "edited");
});

test("復元後に受け付けた追加を古い一覧で上書きしない", async () => {
  const api = fixture([entry("old")]);
  await Promise.all([api.replaceUploadHistory([entry("restored")]), api.recordUpload(entry("new"))]);
  assert.deepEqual(
    api
      .stored()
      .map((item) => item.id)
      .sort(),
    ["new", "restored"],
  );
});

test("先行保存に失敗しても次の履歴保存を実行する", async () => {
  const api = fixture([], true);
  const first = api.recordUpload(entry("failed"));
  const second = api.recordUpload(entry("saved"));
  await assert.rejects(first, /storage unavailable/);
  await second;
  assert.deepEqual(
    api.stored().map((item) => item.id),
    ["saved"],
  );
});
