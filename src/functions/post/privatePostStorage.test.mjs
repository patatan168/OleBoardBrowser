/** 旧平文の置き換え順、暗号化エラー、破損の扱いを検証する。 */
import assert from "node:assert/strict";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

/** 保存領域と障害を差し替え、暗号化の境界では実際のAES-GCMを使う。 */
function fixture(entry = "./privatePostStorage.ts") {
  const storage = new Map();
  const data = { failEncryption: false, failWrite: false };
  const key = randomBytes(32);
  const restart = () =>
    loadProjectModule(new URL(entry, import.meta.url), {
      "@react-native-async-storage/async-storage": {
        getAllKeys: async () => [...storage.keys()],
        getItem: async (name) => storage.get(name) ?? null,
        setItem: async (name, value) => {
          if (data.failWrite) throw new Error("保存失敗");
          storage.set(name, value);
        },
        removeItem: async (name) => storage.delete(name),
      },
      "./postStorageEncryption": {
        encryptPostValue: async (name, value) => {
          if (data.failEncryption) throw new Error("暗号化失敗");
          const nonce = randomBytes(12);
          const cipher = createCipheriv("aes-256-gcm", key, nonce).setAAD(Buffer.from(name));
          return Buffer.concat([nonce, cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]).toString(
            "base64",
          );
        },
        decryptPostValue: async (name, value) => {
          const sealed = Buffer.from(value, "base64");
          const decipher = createDecipheriv("aes-256-gcm", key, sealed.subarray(0, 12))
            .setAAD(Buffer.from(name))
            .setAuthTag(sealed.subarray(-16));
          return Buffer.concat([decipher.update(sealed.subarray(12, -16)), decipher.final()]).toString("utf8");
        },
      },
    });
  return { ...restart(), restart, data, storage };
}

test("Webのアップロード認証情報は旧平文を移行し、更新・消去も同じキーへ反映する", async () => {
  const f = fixture("../upload/uploadCredentialStorage.ts");
  const key = "upload-service-credentials-v1";
  f.storage.set(key, "legacy");
  f.data.failWrite = true;
  await assert.rejects(f.loadUploadCredentialsValue());
  assert.equal(f.storage.get(key), "legacy");
  f.data.failWrite = false;
  assert.equal(await f.loadUploadCredentialsValue(), "legacy");
  assert.match(f.storage.get(key), /^aes-gcm-v1:/u);
  await f.saveUploadCredentialsValue("updated");
  assert.match(f.storage.get(key), /^aes-gcm-v1:/u);
  assert.equal(await f.loadUploadCredentialsValue(), "updated");
  await f.saveUploadCredentialsValue("");
  assert.equal(f.storage.has(key), false);
  assert.equal(await f.loadUploadCredentialsValue(), "");
});

test("起動時に3種類の旧値を暗号化し、元の内容を読み戻せる", async () => {
  const f = fixture();
  const keys = [f.POST_IDENTITIES_KEY, f.KAKIKOMI_LOG_KEY, `${f.OWN_POST_CANDIDATES_PREFIX}thread`];
  const legacy = "非公開メール値@example.invalid";
  for (const key of [...keys, "unrelated"]) f.storage.set(key, legacy);
  await f.migratePrivatePostValues();
  for (const key of keys) {
    assert.match(f.storage.get(key), /^aes-gcm-v1:/);
    assert.equal(f.storage.get(key).includes(legacy), false);
    assert.equal(await f.loadPrivatePostValue(key), legacy);
  }
  assert.equal(f.storage.get("unrelated"), legacy);
});

test("暗号化と保存の失敗で旧値を維持し、成功後は書き換え先と削除が反映される", async () => {
  const f = fixture();
  const key = f.POST_IDENTITIES_KEY;
  f.storage.set(key, "old");
  f.data.failEncryption = true;
  await assert.rejects(f.loadPrivatePostValue(key), /暗号化失敗/);
  assert.equal(f.storage.get(key), "old");
  f.data.failEncryption = false;
  f.data.failWrite = true;
  await assert.rejects(f.loadPrivatePostValue(key), /保存失敗/);
  assert.equal(f.storage.get(key), "old");
  f.data.failWrite = false;
  const [oldValue] = await Promise.all([f.loadPrivatePostValue(key), f.savePrivatePostValue(key, "new")]);
  assert.equal(oldValue, "old");
  assert.equal(await f.loadPrivatePostValue(key), "new");
  await f.deletePrivatePostValue(key);
  assert.equal(await f.loadPrivatePostValue(key), null);
});

test("別キーへの暗号文転用を拒否して保存値を保持する", async () => {
  const f = fixture();
  await f.savePrivatePostValue(f.POST_IDENTITIES_KEY, "secret");
  const sealed = f.storage.get(f.POST_IDENTITIES_KEY);
  f.storage.set(f.KAKIKOMI_LOG_KEY, sealed);
  await assert.rejects(f.loadPrivatePostValue(f.KAKIKOMI_LOG_KEY));
  assert.equal(f.storage.get(f.KAKIKOMI_LOG_KEY), sealed);
});

test("大きな暗号文と検索JSONは別形式のファイルに保存し、参照の保存失敗では以前の世代を維持する", async () => {
  const records = new Map();
  const files = new Map();
  let failCommit = false;
  let generation = 0;
  const api = loadProjectModule(new URL("./postValueStorage.native.ts", import.meta.url), {
    "@react-native-async-storage/async-storage": {
      getItem: async (key) => records.get(key) ?? null,
      setItem: async (key, value) => {
        if (failCommit) throw new Error("参照の保存失敗");
        records.set(key, value);
      },
      removeItem: async (key) => records.delete(key),
    },
    "expo-crypto": {
      randomUUID: () => `00000000-0000-4000-8000-${String(++generation).padStart(12, "0")}`,
    },
    "expo-file-system": {
      Paths: { document: "/test" },
      Directory: class {
        create() {}
      },
      File: class {
        constructor(_directory, name) {
          this.name = name;
        }
        get exists() {
          return files.has(this.name);
        }
        create() {
          files.set(this.name, "");
        }
        write(value) {
          files.set(this.name, value);
        }
        async text() {
          return files.get(this.name);
        }
        delete() {
          files.delete(this.name);
        }
      },
    },
  });
  const key = "kakikomi-log-v1";
  const value = `aes-gcm-v1:${"a".repeat(2 * 1024 * 1024)}`;
  await api.writePostCiphertext(key, value);
  const firstReference = records.get(key);
  assert.match(firstReference, /^file:/);
  assert.equal(await api.readPostCiphertext(firstReference), value);

  failCommit = true;
  await assert.rejects(api.writePostCiphertext(key, `${value}b`), /参照の保存失敗/);
  assert.equal(records.get(key), firstReference);
  assert.equal(files.size, 1);
  assert.equal(await api.readPostCiphertext(firstReference), value);

  failCommit = false;
  await api.writePostCiphertext(key, `${value}b`);
  assert.notEqual(records.get(key), firstReference);
  assert.equal(files.size, 1);
  await api.removePostCiphertext(key);
  assert.equal(records.has(key), false);
  assert.equal(files.size, 0);

  const favoritesKey = "board-favorite-response-searches-v2";
  const json = JSON.stringify({ phrase: "検索".repeat(200_000) });
  await api.saveFavoriteSearchJson(favoritesKey, json);
  const jsonReference = records.get(favoritesKey);
  assert.match(jsonReference, /^file:.*\.json$/u);
  assert.equal(await api.loadFavoriteSearchJson(favoritesKey), json);
  await assert.rejects(api.readPostCiphertext(jsonReference), /参照先/);

  failCommit = true;
  await assert.rejects(api.saveFavoriteSearchJson(favoritesKey, `${json}\n`), /参照の保存失敗/);
  assert.equal(records.get(favoritesKey), jsonReference);
  assert.equal(files.size, 1);
  failCommit = false;

  await api.saveFavoriteSearchJson(favoritesKey, "{}");
  assert.equal(records.get(favoritesKey), "{}");
  assert.equal(await api.loadFavoriteSearchJson(favoritesKey), "{}");
  assert.equal(files.size, 0);
});

test("未送信本文は全体で3件まで。同じ板の再編集は1件にまとめ、表示だけでは更新順を変えない", async () => {
  const f = fixture("./boardPostDraft.ts");
  const [a, b, c, d] = ["a", "b", "c", "d"].map((id) => `https://example.org/${id}/`);
  await Promise.all([a, b, c].map((board) => f.saveBoardPostDraft(board, board)));
  await f.saveBoardPostDraft("https://example.org/a?q=1", "書き直し\n😀");
  assert.equal(await f.loadBoardPostDraft(b), b);
  await f.saveBoardPostDraft(d, "最新");
  assert.deepEqual(await Promise.all([a, b, c, d].map(f.loadBoardPostDraft)), ["書き直し\n😀", "", c, "最新"]);
  assert.equal(f.storage.size, 1);
  assert.match([...f.storage.values()][0], /^aes-gcm-v1:/);
  const restarted = f.restart();
  assert.deepEqual(await Promise.all([a, b, c, d].map(restarted.loadBoardPostDraft)), ["", "", "", "最新"]);
});

test("最新の下書きを消したら次に新しい本文だけを保存し、すべて消したら端末からも削除する", async () => {
  const f = fixture("./boardPostDraft.ts");
  const a = "https://example.org/a/";
  const b = "https://example.org/b/";
  await f.saveBoardPostDraft(a, "前の本文");
  await f.saveBoardPostDraft(b, "最新");
  await f.saveBoardPostDraft(b, "");
  const restarted = f.restart();
  assert.equal(await restarted.loadBoardPostDraft(b), "");
  assert.equal(await restarted.loadBoardPostDraft(a), "前の本文");
  await restarted.saveBoardPostDraft(a, "");
  assert.equal(f.storage.size, 0);
});

test("暗号化できなくてもメモリに下書きを残し、平文は書き込まない", async () => {
  const f = fixture("./boardPostDraft.ts");
  const board = "https://example.org/a/";
  f.data.failEncryption = true;
  await assert.rejects(f.saveBoardPostDraft(board, "本文"));
  assert.equal(f.storage.size, 0);
  assert.equal(await f.loadBoardPostDraft(board), "本文");
});
