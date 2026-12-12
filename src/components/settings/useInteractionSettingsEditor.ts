/** 操作設定画面の即時プレビューと保存結果の表示を共有する。 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";

type SettingsPatch = Partial<InteractionSettings>;

/**
 * 操作設定の連続編集を即時反映し、最新の編集に対応する保存失敗を表示する。
 * @param settings 保存側から反映された設定。復元や保存失敗で差し替わる。
 * @param onSave 編集結果を保存する処理。
 * @returns プレビュー値、保存エラー、最新値へ差分を適用する更新操作。
 */
export function useInteractionSettingsEditor(
  settings: InteractionSettings,
  onSave: (value: InteractionSettings) => Promise<void>,
) {
  const [displaySettings, setDisplaySettings] = useState(settings);
  const [error, setError] = useState<string | null>(null);
  const latestSettings = useRef(settings);
  const editRevision = useRef(0);

  useEffect(() => {
    latestSettings.current = settings;
    setDisplaySettings(settings);
  }, [settings]);

  /** 同じ描画中に続く入力でも、直前の編集結果を使って差分を作る。 */
  const update = useCallback(
    async (patch: SettingsPatch | ((current: InteractionSettings) => SettingsPatch)) => {
      const current = latestSettings.current;
      const next = { ...current, ...(typeof patch === "function" ? patch(current) : patch) };
      const revision = ++editRevision.current;
      latestSettings.current = next;
      setDisplaySettings(next);
      setError(null);
      try {
        await onSave(next);
      } catch (reason) {
        if (editRevision.current === revision) {
          setError(reason instanceof Error ? reason.message : "設定を保存できませんでした");
        }
      }
    },
    [onSave],
  );
  return { displaySettings, error, update };
}
