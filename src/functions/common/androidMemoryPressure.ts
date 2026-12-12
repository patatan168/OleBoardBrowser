/** Androidが報告する空きRAMを読み取り、メモリ逼迫を判定する。 */
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

export type AndroidMemoryInfo = Readonly<{
  availableBytes: number;
  thresholdBytes: number;
  lowMemory: boolean;
}>;

type AndroidMemoryPressureModule = {
  getMemoryInfo(): AndroidMemoryInfo;
};

const nativeModule =
  Platform.OS === "android" ? requireOptionalNativeModule<AndroidMemoryPressureModule>("AndroidMemoryPressure") : null;

/** OSの低メモリ判定を返す。ネイティブ機能がない旧ビルドではfalseを返す。 */
export function isAndroidMemoryPressure(): boolean {
  if (!nativeModule) return false;
  try {
    const info = nativeModule.getMemoryInfo();
    return info.lowMemory || info.availableBytes <= info.thresholdBytes;
  } catch {
    return false;
  }
}
