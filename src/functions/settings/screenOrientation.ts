/** テーマ設定とビューアーの一時的な自動回転を同じキューで適用する。 */
import * as ScreenOrientation from "expo-screen-orientation";
import { Platform } from "react-native";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import type { ScreenOrientationMode } from "./themeSettings";

const enqueueOrientation = createSerialTaskQueue();
let themeMode: ScreenOrientationMode = "automatic";
let viewerCount = 0;
let appliedMode: ScreenOrientationMode | null = null;

/** 未対応の向きは、ビューアーによる一時解除中でも保存前に検出する。 */
async function supportedLock(mode: ScreenOrientationMode) {
  const lock =
    mode === "portrait"
      ? ScreenOrientation.OrientationLock.PORTRAIT_UP
      : mode === "landscape"
        ? ScreenOrientation.OrientationLock.LANDSCAPE
        : ScreenOrientation.OrientationLock.DEFAULT;
  if (!(await ScreenOrientation.supportsOrientationLockAsync(lock))) {
    throw new Error("この端末では選択した画面の向きを利用できません");
  }
  return lock;
}

/** キュー内でのみ呼び、OSが受け付けた向きだけを記録する。 */
async function applyLock(mode: ScreenOrientationMode) {
  if (appliedMode === mode) return;
  await ScreenOrientation.lockAsync(await supportedLock(mode));
  appliedMode = mode;
}

/** 適用に失敗した設定は閉じる際の復元先にしない。Webでは向きを制限しない。 */
export function applyScreenOrientation(mode: ScreenOrientationMode): Promise<void> {
  if (Platform.OS === "web") return Promise.resolve();
  return enqueueOrientation(async () => {
    if (viewerCount > 0) await supportedLock(mode);
    else await applyLock(mode);
    themeMode = mode;
  });
}

/** ビューアーを重ねても最後の画面を閉じたときだけ、適用済みのテーマ設定を復元する。 */
export function temporarilyAllowViewerRotation() {
  if (Platform.OS === "web") return () => {};
  void enqueueOrientation(async () => {
    viewerCount++;
    await applyLock("automatic");
  }).catch(() => undefined);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    void enqueueOrientation(async () => {
      viewerCount--;
      if (!viewerCount) await applyLock(themeMode);
    }).catch(() => undefined);
  };
}
