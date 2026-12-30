/** ホームのタイトル高をAndroidの実文字計測で準備し、非対応APKでは既存の推定を使う。 */
import { requireOptionalNativeModule } from "expo";
import { Platform, StyleSheet } from "react-native";

type NativeMeasurements = {
  supportsHomeRowMeasurements?: boolean;
  measureHomeRows: (titles: string[], width: number, separator: number) => Promise<number[]>;
};
const native =
  Platform.OS === "android" ? requireOptionalNativeModule<NativeMeasurements>("AndroidScrollPlaceholder") : null;

/**
 * 表示順の題名だけをUIスレッド外で計測し、キーごとの高さへ変換する。
 * @param items 画面に表示するキーと題名。保存や外部通信は行わない。
 * @param width スクロールバーを除いた行幅。
 * @returns 有効な行高。非対応・無効な結果はnull。nativeの計測失敗はPromiseを拒否する。
 */
export async function prepareNativeThreadHeights(items: readonly { key: string; title: string }[], width: number) {
  if (!native?.supportsHomeRowMeasurements || !Number.isFinite(width) || width <= 0 || items.length === 0) return null;
  const heights = await native.measureHomeRows(
    items.map((item) => item.title),
    width,
    StyleSheet.hairlineWidth,
  );
  if (heights.length !== items.length) return null;
  const byKey = new Map<string, number>();
  for (let i = 0; i < items.length; i++) {
    const height = heights[i];
    if (!Number.isFinite(height) || height <= 0) return null;
    byKey.set(items[i].key, height);
  }
  return byKey;
}
