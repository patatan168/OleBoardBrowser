/** メディア・操作設定の読み込みと、即時反映を伴う保存をホーム画面から分離する。 */
import { startTransition, useEffect, useState } from "react";
import { Platform } from "react-native";
import { createLoadedSettingsQueue } from "@/functions/common/loadedSettingsQueue";
import { registerRuntimeMemoryCleanup } from "@/functions/common/runtimeMemoryCleanup";
import { releaseImageSafety } from "@/functions/media/imageSafetyNative";
import {
  DEFAULT_MEDIA_DISPLAY_SETTINGS,
  loadMediaDisplaySettings,
  saveMediaDisplaySettings,
} from "@/functions/media/mediaSettings";
import {
  DEFAULT_INTERACTION_SETTINGS,
  loadInteractionSettings,
  saveInteractionSettings,
} from "@/functions/settings/interactionSettings";

/** 保存関数と初期値はマウント中に変わらない設定を対象とする。 */
function useDisplaySetting<T>(
  initialValue: T,
  load: () => Promise<T>,
  save: (value: T) => Promise<unknown>,
  onError: (summary: string, detail: string) => void,
) {
  const [value, setValue] = useState(initialValue);
  const [queue] = useState(() =>
    createLoadedSettingsQueue(initialValue, load, save, (next) => startTransition(() => setValue(next))),
  );
  useEffect(() => {
    let active = true;
    void queue.reload().catch(() => {
      if (active)
        onError(
          "表示設定を読み込めませんでした",
          "保存済みの設定を読み込めるまで変更を保存しません。設定を開き直して再試行してください。",
        );
    });
    return () => {
      active = false;
    };
  }, [onError, queue]);
  return { value, queue };
}

const pendingMediaSettings = { ...DEFAULT_MEDIA_DISPLAY_SETTINGS, previewSettingsPending: true };

/** 設定の連続保存と失敗時の復元を管理し、バックアップ用に保存待機と値の採用も提供する。 */
export function useHomeDisplaySettings(onError: (summary: string, detail: string) => void) {
  const media = useDisplaySetting(pendingMediaSettings, loadMediaDisplaySettings, saveMediaDisplaySettings, onError);
  // モデル準備は最初の判定対象のサムネイルに任せ、ここでは解放の契機だけ登録する。
  const filterEnabled = !media.value.previewSettingsPending && (media.value.hideGore || media.value.hideAdult);
  useEffect(() => {
    if (Platform.OS !== "android" || !filterEnabled) return;
    const unregister = registerRuntimeMemoryCleanup("imageSafety", releaseImageSafety);
    return () => {
      unregister();
      releaseImageSafety();
    };
  }, [filterEnabled]);
  const interaction = useDisplaySetting(
    DEFAULT_INTERACTION_SETTINGS,
    loadInteractionSettings,
    saveInteractionSettings,
    onError,
  );
  return {
    mediaSettings: media.value,
    mediaSettingsQueue: media.queue,
    updateMediaSettings: media.queue.update,
    interactionSettings: interaction.value,
    interactionSettingsQueue: interaction.queue,
    updateInteractionSettings: interaction.queue.update,
  };
}
