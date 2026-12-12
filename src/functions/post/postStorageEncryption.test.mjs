/** Androidの入力境界と、既存のAES-GCM暗号文との互換性を検証する。 */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";
import { createPostStorageKeyReader } from "./postStorageKeyReader.ts";

test("Expo SDK57向けの型で日本語を暗号化・復号し、従来の暗号文も読み込む", async () => {
  const key = randomBytes(32);
  const encoder = (value, additionalData) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(additionalData);
    const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
    return Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString("base64");
  };
  const api = loadProjectModule(
    new URL("./postStorageEncryption.native.ts", import.meta.url),
    {
      buffer: { Buffer },
      "expo-secure-store": { getItemAsync: async () => key.toString("hex") },
      "expo-crypto": {
        AESEncryptionKey: { import: async (value, encoding) => Buffer.from(value, encoding) },
        AESSealedData: {
          fromCombined: (combined) => {
            assert.equal(combined.constructor, Uint8Array);
            return Buffer.from(combined);
          },
        },
        aesEncryptAsync: async (plaintext, importedKey, { additionalData }) => {
          assert.equal(typeof plaintext, "string");
          assert.equal(typeof additionalData, "string");
          assert.deepEqual(importedKey, key);
          return { combined: () => encoder(Buffer.from(plaintext, "base64"), Buffer.from(additionalData, "base64")) };
        },
        aesDecryptAsync: async (combined, importedKey, { output, additionalData }) => {
          assert.equal(output, "base64");
          assert.equal(typeof additionalData, "string");
          const decipher = createDecipheriv("aes-256-gcm", importedKey, combined.subarray(0, 12));
          decipher.setAAD(Buffer.from(additionalData, "base64"));
          decipher.setAuthTag(combined.subarray(-16));
          return Buffer.concat([decipher.update(combined.subarray(12, -16)), decipher.final()]).toString(output);
        },
      },
    },
    { Uint8Array },
  );
  const record = "board-post-identities-v1";
  const value = '{"検索":"日本語🍠","メール":"sage"}';
  const oldCiphertext = encoder(Buffer.from(value, "utf8"), Buffer.from(record, "utf8"));
  assert.equal(await api.decryptPostValue(record, oldCiphertext), value);
  const ciphertext = await api.encryptPostValue(record, value);
  assert.equal(await api.decryptPostValue(record, ciphertext), value);
  await assert.rejects(api.decryptPostValue("different-record", ciphertext));
});

test("同時の読み書きは鍵の取得を共有し、失敗した読み込みの後は書き込みで再取得できる", async () => {
  const calls = [];
  const first = Promise.withResolvers();
  const key = {};
  const getKey = createPostStorageKeyReader((create) => {
    calls.push(create);
    return calls.length === 1 ? first.promise : Promise.resolve(key);
  });

  const reading = getKey(false);
  const writing = getKey(true);
  assert.deepEqual(calls, [false]);
  first.reject(new Error("鍵なし"));
  await Promise.all([assert.rejects(reading, /鍵なし/), assert.rejects(writing, /鍵なし/)]);
  assert.equal(await getKey(true), key);
  assert.equal(await getKey(false), key);
  assert.deepEqual(calls, [false, true]);
});
