/** 端末にJSONオブジェクトとして保存する設定の読み込みと更新を順序付ける。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseStoredSettingsJson } from "./parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "./serialTaskQueue.ts";

/**
 * ひとつの保存キーの読み書きを直列化する。同じキーに対して一度だけ生成する。
 * @param options 保存キー、画面に出す設定名、未保存時の初期値も返す正規化関数。
 */
export function createStoredObjectSettings<T extends object>(options: {
  key: string;
  label: string;
  normalize: (value: unknown) => T;
}) {
  const { key, label, normalize } = options;
  const enqueue = createSerialTaskQueue();

  /** 保存なしと破損を区別し、旧形式を現在の設定へ正規化する。 */
  async function read(): Promise<T> {
    const raw = await AsyncStorage.getItem(key);
    return normalize(raw === null ? undefined : parseStoredSettingsJson(raw, "object", label));
  }

  return {
    /** 先行する保存の後に確定値を読み込む。保存値の破損や読込失敗は呼出元へ返す。 */
    load: () => enqueue(read),
    /**
     * 編集元を照合して保存し、正規化した確定値を返す。
     * @param value 保存する設定。
     * @param expected 編集元として表示していた設定。明示的なバックアップ復元では省略する。
     * @throws 編集元の変更、保存値の読込失敗、書込失敗があった場合。
     */
    save(value: T, expected?: T): Promise<T> {
      return enqueue(async () => {
        if (expected !== undefined && JSON.stringify(await read()) !== JSON.stringify(expected)) {
          throw new Error(`${label}が変更されています。表示内容を確認して、もう一度操作してください。`);
        }
        const normalized = normalize(value);
        await AsyncStorage.setItem(key, JSON.stringify(normalized));
        return normalized;
      });
    },
  };
}
