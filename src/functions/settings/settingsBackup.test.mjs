/** バックアップ追加項目の往復、旧形式、検証と永続化を確認する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const storage = new Map();
const boundaries = {
  "@react-native-async-storage/async-storage": {
    getItem: async (key) => storage.get(key) ?? null,
    setItem: async (key, value) => storage.set(key, value),
  },
  "@/functions/common/jsonFileTransfer": {},
};
const api = loadProjectModule(new URL("./settingsBackup.ts", import.meta.url), boundaries);
const memos = loadProjectModule(new URL("../memo/responseMemo.ts", import.meta.url), boundaries);
const uploads = loadProjectModule(new URL("../upload/uploadHistory.ts", import.meta.url), boundaries);
const plain = (value) => JSON.parse(JSON.stringify(value));
const memo = {
  id: "manual:1",
  body: "本文\n保存",
  title: "タイトル",
  sourceType: "manual",
  responseHeader: "",
  responseNumber: 0,
  responseUrl: "",
  threadTitle: "",
  threadUrl: "",
  boardName: "",
  savedAt: 100,
};
const upload = {
  id: "upload:1",
  url: "https://example.com/image.png",
  serviceId: "imgbb",
  fileName: "image.png",
  uploadedAt: 100,
  mediaKind: "image",
  title: "画像",
  remoteDeleteKey: "delete-key",
  retentionUnknown: false,
};
const settings = {
  sources: [],
  favoriteBoards: [],
  favoriteBoardsAsTop: false,
  themeSettings: {},
  mediaSettings: {},
  interactionSettings: {},
  uploadSettings: { service: "auto", deleteRemoteOnHistoryDelete: false },
  ngRules: [],
  postIdentities: [],
  responseAliases: [],
  responseMemos: [memo],
  uploadHistory: [upload],
};
const parse = (value) =>
  api.parseSettingsBackup(JSON.stringify({ format: "ole-board-browser-settings", version: 1, settings: value }));

test("書き込みフッターの旧既定にメモ帳を加え、解除と並び替えをバックアップで保持する", () => {
  const oldDefault = ["video", "image", "uploadHistory", "submit"];
  const oldCustom = ["submit", "uploadHistory", "image"];
  const restore = (composerFooterActions) => parse({ ...settings, interactionSettings: { composerFooterActions } });
  const migrated = restore(oldDefault);
  assert.deepEqual(plain(migrated.interactionSettings.composerFooterActions), [
    "video",
    "image",
    "uploadHistory",
    "memo",
    "submit",
  ]);
  assert.deepEqual(plain(restore(oldCustom).interactionSettings.composerFooterActions), oldCustom);
  migrated.interactionSettings.composerFooterActions = oldDefault;
  const reimported = api.parseSettingsBackup(api.serializeSettingsBackup(migrated));
  assert.deepEqual(plain(reimported.interactionSettings.composerFooterActions), oldDefault);
});

test("メモ帳と削除キー付きアップロード履歴を往復して永続化できる", async () => {
  const result = api.parseSettingsBackup(api.serializeSettingsBackup(parse(settings)));
  assert.deepEqual(plain(result.responseMemos), [memo]);
  assert.deepEqual(plain(result.uploadHistory), [upload]);
  await memos.replaceResponseMemos(result.responseMemos);
  await uploads.replaceUploadHistory(result.uploadHistory);
  assert.deepEqual(plain(await memos.loadResponseMemos()), [memo]);
  assert.deepEqual(plain(await uploads.loadUploadHistory()), [upload]);
});

test("HTTPのレスURLを含む旧バックアップを現形式で書き出して読み戻せる", () => {
  const threadUrl = "http://example.invalid/test/read.cgi/board/123/";
  const responseUrl = `${threadUrl}1`;
  const response = { ...memo, id: responseUrl, sourceType: undefined, threadUrl, responseUrl, responseNumber: 1 };
  const snapshot = parse({ ...settings, responseMemos: [response] });
  assert.deepEqual(plain(api.parseSettingsBackup(api.serializeSettingsBackup(snapshot)).responseMemos), [
    plain(response),
  ]);
});

test("旧形式の未収録と空配列による消去を区別する", async () => {
  const { responseMemos, uploadHistory, ...legacy } = settings;
  assert.equal(parse(legacy).responseMemos, undefined);
  assert.equal(parse(legacy).uploadHistory, undefined);
  const empty = parse({ ...settings, responseMemos: [], uploadHistory: [] });
  await memos.replaceResponseMemos(empty.responseMemos);
  await uploads.replaceUploadHistory(empty.uploadHistory);
  assert.deepEqual(plain(await memos.loadResponseMemos()), []);
  assert.deepEqual(plain(await uploads.loadUploadHistory()), []);
});

test("不正項目と件数超過を黙って欠落させず拒否する", () => {
  for (const field of ["responseMemos", "uploadHistory"]) {
    for (const invalid of [null, {}, [null], [{}]]) {
      assert.throws(() => parse({ ...settings, [field]: invalid }));
    }
  }
  assert.throws(() => parse({ ...settings, responseMemos: Array(501).fill(memo) }));
  assert.throws(() => parse({ ...settings, uploadHistory: Array(101).fill(upload) }));
});

test("バックアップ中の期限切れ履歴は読めるが復元後は期限規則に従う", async () => {
  const result = parse({ ...settings, uploadHistory: [{ ...upload, serviceId: "uguu" }] });
  assert.equal(result.uploadHistory.length, 1);
  await uploads.replaceUploadHistory(result.uploadHistory);
  assert.deepEqual(plain(await uploads.loadUploadHistory()), []);
});

test("読み戻せないサイズのバックアップを書き出さない", () => {
  assert.throws(
    () =>
      api.serializeSettingsBackup({
        ...parse(settings),
        responseMemos: [{ ...memo, body: "a".repeat(8 * 1024 * 1024) }],
      }),
    /大きすぎ/,
  );
});

test("UTF-8で8MBを超える日本語バックアップを書き出さない", () => {
  assert.throws(
    () =>
      api.serializeSettingsBackup({ ...parse(settings), responseMemos: [{ ...memo, body: "あ".repeat(3_000_000) }] }),
    /大きすぎ/,
  );
});

test("ASCII・日本語・絵文字を含む上限ちょうどのJSONを読み戻せる", () => {
  const maximum = 8 * 1024 * 1024;
  for (const character of ["a", "あ", "😀"]) {
    const snapshot = { ...parse(settings), responseMemos: [{ ...memo, body: "x" }] };
    const overhead = new TextEncoder().encode(api.serializeSettingsBackup(snapshot)).byteLength - 1;
    const width = new TextEncoder().encode(character).byteLength;
    const available = maximum - overhead;
    const body = character.repeat(Math.floor(available / width)) + "a".repeat(available % width);
    snapshot.responseMemos[0].body = body;
    const contents = api.serializeSettingsBackup(snapshot);
    assert.equal(new TextEncoder().encode(contents).byteLength, maximum);
    assert.equal(api.parseSettingsBackup(contents).responseMemos[0].body, body);
    assert.throws(
      () => api.serializeSettingsBackup({ ...snapshot, responseMemos: [{ ...memo, body: `${body}a` }] }),
      /大きすぎ/,
    );
  }
});

test("フルスクリーンをバックアップから復元し、旧形式ではオフにする", () => {
  assert.equal(
    parse({ ...settings, themeSettings: { fullscreenEnabled: true } }).themeSettings.fullscreenEnabled,
    true,
  );
  assert.equal(parse({ ...settings, themeSettings: {} }).themeSettings.fullscreenEnabled, false);
});

test("板別マーカーの往復、旧形式の保持、明示的な全消去、不正項目の拒否", () => {
  const wordMarkers = [{ boardUrl: "https://example.com/news/", words: ["地震", "a+b"], color: "red", enabled: false }];
  const snapshot = parse({ ...settings, wordMarkers });
  const restored = api.parseSettingsBackup(api.serializeSettingsBackup(snapshot));
  assert.deepEqual(plain(restored.wordMarkers), [{ ...wordMarkers[0], boardUrl: "https://example.com/news" }]);
  assert.equal(parse(settings).wordMarkers, undefined);
  assert.deepEqual(plain(parse({ ...settings, wordMarkers: [] }).wordMarkers), []);
  for (const invalid of [
    null,
    {},
    [null],
    [{ ...wordMarkers[0], color: "invalid" }],
    [{ ...wordMarkers[0], words: [""] }],
  ]) {
    assert.throws(() => parse({ ...settings, wordMarkers: invalid }));
  }
});

test("新形式のJSONからメール履歴と直近メールを除き、旧形式のメールを読み込める", () => {
  const legacy = parse({
    ...settings,
    postIdentities: [
      {
        boardUrl: "https://example.com/news/",
        boardName: "ニュース",
        names: ["名前"],
        lastName: "名前",
        mails: ["private@example.com"],
        lastMail: "private-authentication-token",
      },
    ],
  });
  assert.equal(legacy.postIdentities[0].lastMail, "private-authentication-token");
  assert.equal(legacy.preservePostIdentityMails, undefined);
  const contents = api.serializeSettingsBackup(legacy);
  const raw = JSON.parse(contents);
  assert.equal(raw.version, 3);
  assert.equal("mails" in raw.settings.postIdentities[0], false);
  assert.equal("lastMail" in raw.settings.postIdentities[0], false);
  assert.equal(contents.includes("private"), false);
  const restored = api.parseSettingsBackup(contents);
  assert.equal(restored.preservePostIdentityMails, true);
  assert.equal(restored.postIdentities[0].lastName, "名前");
});

test("認証情報付きURLを含む掲示板・お気に入り・アップロード履歴を復元前に拒否する", () => {
  const url = "https://user:pass@example.test/board/";
  const boardFields = [
    { sources: [{ id: "id", name: "板", menuUrl: url }] },
    { favoriteBoards: [{ name: "板", url }] },
  ];
  for (const field of boardFields) {
    assert.throws(() => api.serializeSettingsBackup({ ...parse(settings), ...field }), /不正/);
  }
  for (const field of [...boardFields, { uploadHistory: [{ ...upload, url }] }]) {
    assert.throws(() => parse({ ...settings, ...field }), /不正/);
  }
});

test("キー付きの投稿名は履歴・直近名とも新形式のJSONに含めず、旧形式を読み込める", () => {
  const identity = {
    boardUrl: "http://board.example/news/",
    names: ["通常名", "名前#private-trip", "名前＃private-trip"],
    lastName: "名前#private-trip",
  };
  const snapshot = parse({ ...settings, postIdentities: [identity] });
  const contents = api.serializeSettingsBackup(snapshot);
  assert.equal(contents.includes("private-trip"), false);
  const restored = api.parseSettingsBackup(contents);
  assert.deepEqual(plain(restored.postIdentities[0].names), ["通常名"]);
  assert.equal(restored.postIdentities[0].lastName, "");
  assert.equal(restored.preservePrivatePostNames, true);
  const previous = JSON.parse(contents);
  previous.version = 2;
  previous.settings.postIdentities = [identity];
  assert.equal(api.parseSettingsBackup(JSON.stringify(previous)).postIdentities[0].lastName, identity.lastName);
  previous.version = 3;
  assert.equal(api.parseSettingsBackup(JSON.stringify(previous)).postIdentities[0].lastName, "");
});

test("同じ板の投稿者情報が重複するバックアップは復元前に拒否する", () => {
  const boardUrl = "https://board.example/news";
  assert.throws(() => parse({ ...settings, postIdentities: [{ boardUrl }, { boardUrl: `${boardUrl}/` }] }), /不正/);
});

test("全回線のサムネイル取得保留は旧設定でオフ、携帯回線の選択と個別に保存される", () => {
  assert.equal(parse(settings).mediaSettings.alwaysDeferThumbnails, false);
  for (const deferThumbnailsOnCellular of [true, false]) {
    for (const alwaysDeferThumbnails of [false, true]) {
      const original = parse({ ...settings, mediaSettings: { alwaysDeferThumbnails, deferThumbnailsOnCellular } });
      const { mediaSettings } = api.parseSettingsBackup(api.serializeSettingsBackup(original));
      assert.equal(mediaSettings.alwaysDeferThumbnails, alwaysDeferThumbnails);
      assert.equal(mediaSettings.deferThumbnailsOnCellular, deferThumbnailsOnCellular);
    }
  }
});

test("メディア設定の復元では端末固有の保存先を引き継がない", () => {
  const { mediaSettings } = parse({
    ...settings,
    mediaSettings: { saveDirectoryUri: "content://local", saveDirectoryName: "local", alwaysDeferThumbnails: true },
  });
  assert.equal(mediaSettings.alwaysDeferThumbnails, true);
  assert.ok(!("saveDirectoryName" in mediaSettings));
  assert.ok(!("saveDirectoryUri" in mediaSettings));
});
