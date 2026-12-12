import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";
import { yieldDatParseControl } from "@/functions/dat/datParseCancellation";

const nativeControl =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{ yieldDatControl?: () => Promise<void> }>("LegacyTextDecoder")
    : null;

/** Activity停止中のAndroidでもJSタイマーを待たず、中断・前面取得の通知へ制御を返す。 */
export function yieldDatNativeControl(): Promise<void> {
  return nativeControl?.yieldDatControl?.() ?? yieldDatParseControl();
}
