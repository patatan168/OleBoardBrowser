/** 書き込み履歴の保存設定を、未保存と破損を区別して読み書きする。 */
import { createStoredObjectSettings } from "../common/storedObjectSettings.ts";

export type KakikomiSettings = {
  saveHistory: boolean;
};

export const DEFAULT_KAKIKOMI_SETTINGS: KakikomiSettings = {
  saveHistory: false,
};

/** 保存値を安全な書き込み履歴設定へ変換し、未設定時は保存を無効にする。 */
export function normalizeKakikomiSettings(value: unknown): KakikomiSettings {
  if (!value || typeof value !== "object") return DEFAULT_KAKIKOMI_SETTINGS;
  return { saveHistory: (value as Partial<KakikomiSettings>).saveHistory === true };
}

/** 書き込み履歴設定を読み込み、編集元を照合して保存する。 */
export const { load: loadKakikomiSettings, save: saveKakikomiSettings } = createStoredObjectSettings({
  key: "kakikomi-settings-v1",
  label: "書き込み履歴設定",
  normalize: normalizeKakikomiSettings,
});
