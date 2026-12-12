import { Buffer } from "buffer";

const SECURE_KEY_PREFIX = "ore-sensitive-v1.";

/**
 * 任意の旧保存キーをSecureStoreで使用できる固定形式へ変換する。
 * @param key 変換する旧保存キー。
 * @returns 既存形式と互換性があるURL安全な保存キー。
 */
export function getSecureStorageKey(key: string) {
  const encodedKey = Buffer.from(key, "utf8")
    .toString("base64")
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
  return `${SECURE_KEY_PREFIX}${encodedKey}`;
}
