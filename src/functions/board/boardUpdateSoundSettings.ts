import AsyncStorage from "@react-native-async-storage/async-storage";
import { type BoardUpdateSoundSettings, normalizeBoardUpdateSoundSettings } from "./boardUpdateSoundPolicy";

const STORAGE_KEY = "board-update-sound-v1";

/** 板更新音の有効状態と、端末内に取り込んだ音源の参照を読み込む。 */
export async function loadBoardUpdateSoundSettings(): Promise<BoardUpdateSoundSettings> {
  const stored = await AsyncStorage.getItem(STORAGE_KEY);
  try {
    return normalizeBoardUpdateSoundSettings(stored ? JSON.parse(stored) : null);
  } catch {
    return normalizeBoardUpdateSoundSettings(null);
  }
}

/** 正規化した設定を保存し、保存成功後の値を返す。 */
export async function saveBoardUpdateSoundSettings(settings: BoardUpdateSoundSettings) {
  const normalized = normalizeBoardUpdateSoundSettings(settings);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}
