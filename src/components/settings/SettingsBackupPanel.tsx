/** バックアップの書き出し、復元前確認、適用を画面の表示期間に結び付ける。 */
import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useHistoryOperationScope } from "@/components/history/useHistoryOperationScope";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { captureSettingsBackup, type DisplayedBackupSettings } from "@/functions/settings/captureSettingsBackup";
import {
  exportSettingsBackup,
  importSettingsBackup,
  type SettingsBackupSnapshot,
} from "@/functions/settings/settingsBackup";

type Props = DisplayedBackupSettings & {
  visible: boolean;
  onImport: (snapshot: SettingsBackupSnapshot) => Promise<void>;
};

/** 設定一式の書き出しと、検証・確認を済ませたバックアップの復元を提供する。 */
export function SettingsBackupPanel({ visible, onImport, ...displayedSettings }: Props) {
  const { isDark } = useAppTheme();
  const [pendingImport, setPendingImport] = useState<SettingsBackupSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const scope = useHistoryOperationScope(visible);

  useEffect(() => {
    if (visible) return;
    setPendingImport(null);
    setBusy(false);
    setMessage(null);
  }, [visible]);

  /** OS選択・書き出し・復元を一件ずつ受け付け、古い表示期間の完了通知を無効にする。 */
  async function runBackupOperation(failureMessage: string, run: (isCurrent: () => boolean) => Promise<void>) {
    const operation = scope.begin("backup");
    if (!operation) return;
    setBusy(true);
    setMessage(null);
    try {
      await run(operation.isCurrent);
    } catch (reason) {
      if (operation.isCurrent()) setMessage(reason instanceof Error ? reason.message : failureMessage);
    } finally {
      if (operation.isCurrent()) setBusy(false);
      operation.finish();
    }
  }

  /** 設定値の準備後、画面が開いている間にだけ保存操作を開始する。 */
  const exportBackup = () =>
    runBackupOperation("設定を書き出せませんでした", async (isCurrent) => {
      const snapshot = await captureSettingsBackup(displayedSettings);
      if (!isCurrent()) return;
      const result = await exportSettingsBackup(snapshot);
      if (isCurrent() && result === "downloaded") setMessage("設定バックアップを書き出しました");
    });

  /** 選択ファイルを検証し、選択を開始した画面でだけ復元確認を表示する。 */
  const chooseBackup = () =>
    runBackupOperation("設定を読み込めませんでした", async (isCurrent) => {
      const snapshot = await importSettingsBackup();
      if (isCurrent() && snapshot) setPendingImport(snapshot);
    });

  /** 確認済みの復元を完了させ、同じ画面が開いていれば結果を通知する。 */
  const applyBackup = () => {
    if (!pendingImport) return;
    return runBackupOperation("設定をインポートできませんでした", async (isCurrent) => {
      await onImport(pendingImport);
      if (!isCurrent()) return;
      setPendingImport(null);
      setMessage("設定をインポートしました");
    });
  };

  return (
    <ScrollView
      contentContainerStyle={settingsPanelStyles.content}
      style={[styles.scroller, isDark && styles.scrollerDark]}
    >
      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.headingTitle, isDark && settingsPanelStyles.headingTextDark]}>
          設定のバックアップ
        </Text>
        <Text style={[settingsPanelStyles.headingDescription, isDark && settingsPanelStyles.secondaryTextDark]}>
          板、お気に入り、表示、操作、通知、NG、キーワードマーカー、投稿名・検索、ワッチョイ・IDの名前付け、バックグラウンドDAT取得、メモ帳、アップロード履歴をJSONファイルへ保存します。
        </Text>
        <Text style={[settingsPanelStyles.notice, isDark && settingsPanelStyles.noticeDark]}>
          トリップキーを含み得る「#」「＃」付きの投稿名、投稿時のメール・認証情報、APIキー・アクセストークン、画像の保存先フォルダ、テーマの背景画像本体、閲覧履歴、キャッシュ、アップロードした画像・動画本体は含まれません。アップロード履歴には削除用キーが含まれます。
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void exportBackup()}
          style={({ pressed }) => [styles.primaryButton, (pressed || busy) && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>{busy ? "処理中…" : "バックアップを書き出す"}</Text>
        </Pressable>
      </View>

      <View style={[settingsPanelStyles.card, isDark && settingsPanelStyles.cardDark]}>
        <Text style={[settingsPanelStyles.headingTitle, isDark && settingsPanelStyles.headingTextDark]}>
          設定のインポート
        </Text>
        <Text style={[settingsPanelStyles.headingDescription, isDark && settingsPanelStyles.secondaryTextDark]}>
          バックアップを検証してから現在の設定を置き換えます。メモ帳・アップロード履歴も収録されていれば置き換えます。古いバックアップにない項目は維持します。端末に保存したテーマの背景画像はそのまま維持します。
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void chooseBackup()}
          style={({ pressed }) => [
            styles.secondaryButton,
            isDark && styles.secondaryButtonDark,
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.secondaryButtonText, isDark && settingsPanelStyles.headingTextDark]}>
            ファイルを選択
          </Text>
        </Pressable>
        {pendingImport ? (
          <View style={[styles.confirmation, isDark && styles.confirmationDark]}>
            <Text style={[styles.confirmationTitle, isDark && settingsPanelStyles.headingTextDark]}>
              現在の設定を置き換えますか？
            </Text>
            <Text style={[settingsPanelStyles.headingDescription, isDark && settingsPanelStyles.secondaryTextDark]}>
              登録板 {pendingImport.sources.length}件・お気に入り {pendingImport.favoriteBoards.length}件・NGルール{" "}
              {pendingImport.ngRules.length}件
              {pendingImport.wordMarkers !== undefined
                ? `・キーワードマーカー ${pendingImport.wordMarkers.length}板`
                : "・キーワードマーカーは変更しません"}
              {pendingImport.responseMemos !== undefined
                ? `・メモ帳 ${pendingImport.responseMemos.length}件`
                : "・メモ帳は維持"}
              {pendingImport.uploadHistory !== undefined
                ? `・アップロード履歴 ${pendingImport.uploadHistory.length}件（期限切れを除く）`
                : "・アップロード履歴は維持"}
            </Text>
            {pendingImport.preservePostIdentityMails ? (
              <Text style={[settingsPanelStyles.headingDescription, isDark && settingsPanelStyles.secondaryTextDark]}>
                この端末の投稿用メール・認証情報は維持されます。
              </Text>
            ) : null}
            <Text style={[settingsPanelStyles.headingDescription, isDark && settingsPanelStyles.secondaryTextDark]}>
              フルスクリーン：{pendingImport.themeSettings.fullscreenEnabled ? "オン" : "オフ"}
            </Text>
            <View style={styles.actions}>
              <Pressable
                disabled={busy}
                onPress={() => setPendingImport(null)}
                style={[styles.secondaryButton, isDark && styles.secondaryButtonDark]}
              >
                <Text style={[styles.secondaryButtonText, isDark && settingsPanelStyles.headingTextDark]}>
                  キャンセル
                </Text>
              </Pressable>
              <Pressable disabled={busy} onPress={() => void applyBackup()} style={styles.importButton}>
                <Text style={styles.primaryButtonText}>置き換える</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>
      {message ? <Text style={[styles.message, isDark && settingsPanelStyles.headingTextDark]}>{message}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroller: { flex: 1, backgroundColor: "#f8fafc" },
  scrollerDark: { backgroundColor: "#0b0f16" },
  primaryButton: {
    minHeight: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    backgroundColor: "#2563eb",
  },
  importButton: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#dc2626",
  },
  primaryButtonText: { color: "#fff", fontWeight: "700" },
  secondaryButton: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  secondaryButtonDark: { backgroundColor: "#303846" },
  secondaryButtonText: { color: "#1e293b", fontWeight: "700" },
  pressed: { opacity: 0.65 },
  confirmation: { gap: 10, padding: 12, borderRadius: 12, backgroundColor: "#fff7ed" },
  confirmationDark: { backgroundColor: "#3a2417" },
  confirmationTitle: { color: "#9a3412", fontWeight: "700" },
  actions: { flexDirection: "row", gap: 10 },
  message: { color: "#334155", textAlign: "center" },
});
