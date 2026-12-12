/** ホームの自動取得対象表示へ、起動時の設定と保存・復元後の確定値を反映する。 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type BackgroundDatSettings,
  DEFAULT_BACKGROUND_DAT_SETTINGS,
  loadBackgroundDatSettings,
} from "@/functions/backgroundDat/backgroundDatSettings";

/** 保存・復元後に古い初期読込が完了しても、新しい設定の表示を維持する。 */
export function useHomeBackgroundDatSettings(reportError: (summary: string, detail: string) => void) {
  const [backgroundDatSettings, setBackgroundDatSettings] = useState(DEFAULT_BACKGROUND_DAT_SETTINGS);
  const revision = useRef(0);

  /** 保存または復元で確定した設定を採用し、それ以前の読込を無効化する。 */
  const applyBackgroundDatSettings = useCallback((settings: BackgroundDatSettings) => {
    revision.current += 1;
    setBackgroundDatSettings(settings);
  }, []);

  useEffect(() => {
    let active = true;
    const request = revision.current;
    void loadBackgroundDatSettings()
      .then((settings) => {
        if (active && revision.current === request) setBackgroundDatSettings(settings);
      })
      .catch(() => {
        if (!active || revision.current !== request) return;
        reportError(
          "バックグラウンド取得設定を読み込めませんでした",
          "一覧の自動取得対象表示に設定を反映できませんでした。設定を開いて保存し直すと再反映します。保存済み設定は変更していません。",
        );
      });
    return () => {
      active = false;
    };
  }, [reportError]);

  return { backgroundDatSettings, applyBackgroundDatSettings };
}
