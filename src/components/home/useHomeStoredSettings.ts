/** 保存完了後に反映するアップロード・NG・名前付け設定の読込と保存を管理する。 */
import { useCallback, useEffect, useState } from "react";
import { createConfirmedSettingsQueue } from "@/functions/common/confirmedSettingsQueue";
import { createSnapshotSettingsQueue } from "@/functions/common/snapshotSettingsQueue";
import { loadNgRules, saveNgRules } from "@/functions/ng/ngRuleStorage";
import type { NgRule } from "@/functions/ng/ngRules";
import {
  type BoardResponseAlias,
  loadResponseAliases,
  saveResponseAliases,
} from "@/functions/thread/responseAliasStorage";
import { DEFAULT_UPLOAD_SETTINGS, loadUploadSettings, saveUploadSettings } from "@/functions/upload/uploadSettings";

type ReportError = (summary: string, detail: string) => void;

/** 読込失敗を利用者へ通知し、保存キューの確定値だけを画面へ反映する。 */
function useStoredSetting<T, Queue extends { reload(): Promise<void> }>(
  label: string,
  initial: T,
  createQueue: (publish: (value: T) => void) => Queue,
  onError: ReportError,
) {
  const [value, setValue] = useState(initial);
  const [queue] = useState(() => createQueue(setValue));
  useEffect(() => {
    let active = true;
    void queue.reload().catch(() => {
      if (active)
        onError(
          `${label}を読み込めませんでした`,
          "保存済みの設定を読み込めるまで変更を保存しません。設定を開き直して再試行してください。",
        );
    });
    return () => {
      active = false;
    };
  }, [label, onError, queue]);
  return { value, queue };
}

/** 3種類の保存管理をまとめ、バックアップ復元用の待機・読込保証・同期も提供する。 */
export function useHomeStoredSettings(onError: ReportError) {
  const upload = useStoredSetting(
    "アップロード設定",
    DEFAULT_UPLOAD_SETTINGS,
    (publish) => createConfirmedSettingsQueue(DEFAULT_UPLOAD_SETTINGS, loadUploadSettings, saveUploadSettings, publish),
    onError,
  );
  const ng = useStoredSetting(
    "NG設定",
    [] as NgRule[],
    (publish) => createSnapshotSettingsQueue([], loadNgRules, saveNgRules, publish),
    onError,
  );
  const aliases = useStoredSetting(
    "名前付け設定",
    [] as BoardResponseAlias[],
    (publish) => createSnapshotSettingsQueue([], loadResponseAliases, saveResponseAliases, publish),
    onError,
  );
  const updateNgRules = useCallback(
    (next: NgRule[], expected: readonly NgRule[]) => ng.queue.update(next, [...expected]),
    [ng.queue.update],
  );
  const updateResponseAliases = useCallback(
    (next: BoardResponseAlias[], expected: readonly BoardResponseAlias[]) => aliases.queue.update(next, [...expected]),
    [aliases.queue.update],
  );
  return {
    uploadSettings: upload.value,
    uploadSettingsQueue: upload.queue,
    updateUploadSettings: upload.queue.update,
    ngRules: ng.value,
    ngRulesQueue: ng.queue,
    updateNgRules,
    responseAliases: aliases.value,
    responseAliasesQueue: aliases.queue,
    updateResponseAliases,
  };
}
