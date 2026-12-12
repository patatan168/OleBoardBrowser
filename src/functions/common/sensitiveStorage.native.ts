/** ネイティブの認証情報の移行・更新・削除を受付順に確定する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { getSecureStorageKey } from "@/functions/common/sensitiveStorageKey";
import { createSerialTaskQueue } from "./serialTaskQueue";

const enqueue = createSerialTaskQueue();

type PreloadedSensitiveValue = {
  promise: Promise<string | null>;
};

const preloadedValues = new Map<string, PreloadedSensitiveValue>();

/** 暗号化領域を読み、旧平文値が残っていれば安全に移行する。 */
async function readSensitiveValue(key: string) {
  const secureKey = getSecureStorageKey(key);
  const stored = await SecureStore.getItemAsync(secureKey);
  if (stored !== null) {
    // 前回の移行がSecureStoreへの保存直後に中断していても平文を残さない。
    await AsyncStorage.removeItem(key);
    return stored;
  }

  const legacyValue = await AsyncStorage.getItem(key);
  if (legacyValue === null) return null;
  await SecureStore.setItemAsync(secureKey, legacyValue, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });
  await AsyncStorage.removeItem(key);
  return legacyValue;
}

/**
 * 暗号化領域から機密値を読み込み、旧AsyncStorage値があれば失敗時に消失させず移行する。
 */
export async function loadSensitiveValue(key: string) {
  const entry = preloadedValues.get(key);
  return enqueue(() => entry?.promise ?? readSensitiveValue(key));
}

/**
 * 機密値を利用前に先読みし、呼び出し元の利用終了時に復号済み値を解放する。
 * @param key 保存キー。
 * @returns この先読みだけが保持する値を解放する関数。
 */
export function preloadSensitiveValue(key: string) {
  let entry = preloadedValues.get(key);
  if (!entry) {
    entry = { promise: enqueue(() => readSensitiveValue(key)) };
    preloadedValues.set(key, entry);
  }
  void entry.promise.catch(() => undefined);
  return () => {
    if (preloadedValues.get(key) === entry) preloadedValues.delete(key);
  };
}

/** 暗号化領域へ機密値を保存し、同じキーの旧平文値を削除する。 */
export async function saveSensitiveValue(key: string, value: string) {
  const preloaded = preloadedValues.get(key);
  return enqueue(async () => {
    await SecureStore.setItemAsync(getSecureStorageKey(key), value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    });
    if (preloaded) preloaded.promise = Promise.resolve(value);
    await AsyncStorage.removeItem(key);
  });
}

/** 暗号化領域と旧平文領域の両方から機密値を削除する。 */
export async function deleteSensitiveValue(key: string) {
  preloadedValues.delete(key);
  return enqueue(async () => {
    await AsyncStorage.removeItem(key);
    await SecureStore.deleteItemAsync(getSecureStorageKey(key));
  });
}
