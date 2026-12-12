/** 板別マーカー設定を読込・保存し、未読込や古い一覧からの保存を防ぐ。 */
import { useEffect, useState } from "react";
import { createSnapshotSettingsQueue } from "@/functions/common/snapshotSettingsQueue";
import {
  type BoardWordMarkerSetting,
  loadBoardWordMarkers,
  saveBoardWordMarkers,
} from "@/functions/thread/boardWordMarkers";

/** 保存成功後の実値だけを画面に公開し、バックアップ復元時の待機・置換も提供する。 */
export function useHomeWordMarkers(reportError: (summary: string, detail: string) => void) {
  const [wordMarkerSettings, setSettings] = useState<BoardWordMarkerSetting[]>([]);
  const [wordMarkerQueue] = useState(() =>
    createSnapshotSettingsQueue<BoardWordMarkerSetting[]>([], loadBoardWordMarkers, saveBoardWordMarkers, setSettings),
  );
  useEffect(() => {
    let active = true;
    void wordMarkerQueue.reload().catch(() => {
      if (active)
        reportError(
          "キーワードマーカーを読み込めませんでした",
          "保存済み設定を読み込めるまで変更を保存しません。再試行してください。",
        );
    });
    return () => {
      active = false;
    };
  }, [reportError, wordMarkerQueue]);
  return { wordMarkerSettings, wordMarkerQueue, updateWordMarkerSettings: wordMarkerQueue.update };
}
