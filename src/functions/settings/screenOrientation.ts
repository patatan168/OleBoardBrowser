/** 画面の向きの変更を直列化し、連続操作でも最後に選んだ向きを維持する。 */
import * as ScreenOrientation from "expo-screen-orientation";
import { Platform } from "react-native";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import type { ScreenOrientationMode } from "./themeSettings";

const enqueueOrientation = createSerialTaskQueue();
let appliedMode: ScreenOrientationMode | null = null;

/** 指定した向きをOSへ適用する。未対応端末や適用失敗時は保存前に例外を返す。Webでは向きを制限しない。 */
export function applyScreenOrientation(mode: ScreenOrientationMode): Promise<void> {
  if (Platform.OS === "web") return Promise.resolve();
  return enqueueOrientation(async () => {
    if (appliedMode === mode) return;
    const lock =
      mode === "portrait"
        ? ScreenOrientation.OrientationLock.PORTRAIT_UP
        : mode === "landscape"
          ? ScreenOrientation.OrientationLock.LANDSCAPE
          : ScreenOrientation.OrientationLock.DEFAULT;
    if (!(await ScreenOrientation.supportsOrientationLockAsync(lock))) {
      throw new Error("この端末では選択した画面の向きを利用できません");
    }
    await ScreenOrientation.lockAsync(lock);
    appliedMode = mode;
  });
}
