/** 端末と設定に応じたスレッド一覧のスクロール減速率を解決する。 */
import { Platform } from "react-native";

const THREAD_SCROLL_DECELERATION_RATES = {
  android: [0.985, 0.97, 0.95, 0.925, 0.9],
  ios: [0.998, 0.996, 0.994, 0.992, 0.99],
} as const;

/**
 * フリック後の停止の強さを、端末別のスクロール減速率へ変換する。
 * @param strength 0から4の設定段階。端数と範囲外の値は利用可能な段階へ丸める。
 * @returns ネイティブへ渡す減速率。数値指定のない環境では標準設定を返す。
 */
export function getThreadScrollDecelerationRate(strength: number): number | "normal" {
  const index = Math.max(0, Math.min(4, Math.round(strength)));
  if (Platform.OS === "android") return THREAD_SCROLL_DECELERATION_RATES.android[index] ?? "normal";
  if (Platform.OS === "ios") return THREAD_SCROLL_DECELERATION_RATES.ios[index] ?? "normal";
  return "normal";
}
