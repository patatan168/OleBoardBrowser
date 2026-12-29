/** DATを管理し、短い閲覧開始では行内スピナーの生成を省く。 */
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { confirmDeletion } from "@/components/common/confirmDeletion";
import { DeferredActivityIndicator } from "@/components/common/DeferredActivityIndicator";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { TransientErrorBadge } from "@/components/common/TransientErrorBadge";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useHistoryCollection } from "@/components/history/useHistoryCollection";
import { useHistoryOperationScope } from "@/components/history/useHistoryOperationScope";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { LINK_COLORS } from "@/constants/theme";
import {
  deleteArchiveEntry,
  exportThreadArchive,
  exportThreadArchives,
  importThreadArchive,
  loadArchiveContent,
  loadArchiveEntries,
  renameArchiveEntry,
  type ThreadArchiveContent,
  type ThreadArchiveEntry,
} from "@/functions/archive/threadArchive";

type Props = {
  visible: boolean;
  restoring: boolean;
  onClose: () => void;
  onOpenThread: (content: ThreadArchiveContent) => void;
};

/** バイト数をアーカイブ一覧向けの短い表記へ変換する。 */
function formatByteLength(byteLength: number) {
  if (byteLength < 1024) return `${byteLength} B`;
  if (byteLength < 1024 * 1024) return `${(byteLength / 1024).toFixed(1)} KB`;
  return `${(byteLength / 1024 / 1024).toFixed(1)} MB`;
}

/** 索引を読み込めなかった理由を一覧画面へ返す。 */
function archiveLoadError(reason: unknown) {
  return reason instanceof Error ? reason.message : "アーカイブ一覧を読み込めませんでした";
}

/** DATのインポート、オフライン閲覧、名前変更、出力、削除をまとめて管理する。 */
export function ArchiveManagerModal({ visible, restoring, onClose, onOpenThread }: Props) {
  const { isDark } = useAppTheme();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null);
  const [renamingEntry, setRenamingEntry] = useState<ThreadArchiveEntry | null>(null);

  const scope = useHistoryOperationScope(visible);
  const showLoadError = useCallback((message: string) => setError(message), []);
  const { entries, loading, commitEntries } = useHistoryCollection(
    visible,
    loadArchiveEntries,
    archiveLoadError,
    showLoadError,
  );

  useEffect(() => {
    if (visible) return;
    setBusyId(null);
    setError(null);
    setNotice(null);
    setRenamingEntry(null);
    setSelectedIds(null);
  }, [visible]);

  if (!visible) return null;

  /** 同時操作を抑え、画面を閉じた後の通知や画面遷移を無効にする。 */
  async function runArchiveAction(
    key: string,
    failureMessage: string,
    action: (isCurrent: () => boolean) => Promise<void>,
  ) {
    const operation = scope.begin("archive-action");
    if (!operation) return;
    setBusyId(key);
    setError(null);
    try {
      await action(operation.isCurrent);
    } catch (reason) {
      if (operation.isCurrent()) setError(reason instanceof Error ? reason.message : failureMessage);
    } finally {
      if (operation.isCurrent()) setBusyId(null);
      operation.finish();
    }
  }

  /** ファイル選択を開き、保存が確定したDATを一覧へ追加する。 */
  const handleImport = () =>
    runArchiveAction("import", "DATをインポートできませんでした", async (isCurrent) => {
      const entry = await importThreadArchive();
      if (entry && isCurrent()) commitEntries((current) => [entry, ...current.filter((item) => item.id !== entry.id)]);
    });

  /** 本文の読込が終わった時点で、開いたままのアーカイブ画面から閲覧へ進む。 */
  const handleOpen = (entry: ThreadArchiveEntry) =>
    runArchiveAction(entry.id, "アーカイブを開けませんでした", async (isCurrent) => {
      const content = await loadArchiveContent(entry);
      if (isCurrent()) onOpenThread(content);
    });

  /** 選択したアーカイブを元の文字コードでDATファイルへ書き出す。 */
  const handleExport = (entry: ThreadArchiveEntry) =>
    runArchiveAction(`export:${entry.id}`, "DATを書き出せませんでした", async () => {
      await exportThreadArchive(entry);
    });

  /** 一覧全件または利用者が選択した複数アーカイブを同じ保存操作で書き出す。 */
  const handleBatchExport = () =>
    runArchiveAction(
      selectedIds ? "export:selected" : "export:all",
      "DATを一括で書き出せませんでした",
      async (isCurrent) => {
        const targets = selectedIds ? entries.filter((entry) => selectedIds.has(entry.id)) : entries;
        if (!targets.length) {
          setSelectedIds(null);
          return;
        }
        setNotice(null);
        const result = await exportThreadArchives(targets);
        if (isCurrent() && result === "downloaded") {
          setNotice(`${targets.length}件のDATを書き出しました`);
          setSelectedIds(null);
        }
      },
    );

  /** 選択出力の対象へアーカイブを追加または除外する。 */
  const toggleSelection = (id: string) => {
    setSelectedIds((current) => {
      if (!current) return current;
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** 入力中の表示名を保存して一覧へ反映する。 */
  const handleRename = async (renameTitle: string) => {
    if (!renamingEntry) return;
    const title = renameTitle.trim();
    if (!title) {
      setError("表示名を入力してください");
      return;
    }
    await runArchiveAction(`rename:${renamingEntry.id}`, "表示名を変更できませんでした", async (isCurrent) => {
      const next = await renameArchiveEntry(renamingEntry.id, title);
      if (!isCurrent()) return;
      commitEntries(next);
      setRenamingEntry(null);
    });
  };

  /** 確認を開始した画面で同意を受け取った場合だけ、本文と索引を削除する。 */
  const requestDelete = (entry: ThreadArchiveEntry) =>
    runArchiveAction(`delete:${entry.id}`, "アーカイブを削除できませんでした", async (isCurrent) => {
      const confirmed = await confirmDeletion(
        "アーカイブを削除",
        `「${entry.title}」を端末から削除しますか？ 元に戻せません。`,
      );
      if (!confirmed || !isCurrent()) return;
      const next = await deleteArchiveEntry(entry.id);
      if (isCurrent()) commitEntries(next);
    });

  /** 閉じる操作を受け取った時点で、読込完了や確認結果からの後続操作を取り消す。 */
  const closeArchive = () => {
    scope.setVisible(false);
    onClose();
  };

  return (
    <Modal visible={visible} animationType={restoring ? "none" : "slide"} onRequestClose={closeArchive}>
      <OuterThemedSafeAreaView style={[styles.screen, isDark && styles.screenDark]}>
        <View style={[styles.header, isDark && styles.borderDark]}>
          <Pressable
            accessibilityLabel="DATアーカイブを閉じる"
            accessibilityRole="button"
            hitSlop={8}
            onPress={closeArchive}
            style={styles.closeButton}
          >
            <Text allowFontScaling={false} style={[styles.closeIcon, isDark && styles.actionTextDark]}>
              ‹
            </Text>
          </Pressable>
          <Text style={[styles.heading, isDark && styles.textDark]}>DATアーカイブ</Text>
          <View style={styles.headerSpacer} />
        </View>
        <View style={styles.toolbar}>
          <Pressable
            accessibilityRole="button"
            disabled={busyId !== null}
            onPress={() => void handleImport()}
            style={({ pressed }) => [styles.importButton, pressed && styles.pressed, busyId && styles.disabled]}
          >
            {busyId === "import" ? <ActivityIndicator color="#fff" size="small" /> : null}
            <Text style={styles.importText}>DATをインポート</Text>
          </Pressable>
          <Text style={[styles.help, isDark && styles.secondaryTextDark]}>
            端末内へ保存し、通信なしで本文を読めます
          </Text>
          {entries.length > 0 ? (
            selectedIds ? (
              <View style={[styles.selectionToolbar, isDark && styles.selectionToolbarDark]}>
                <Text style={[styles.selectionCount, isDark && styles.textDark]}>{selectedIds.size}件選択</Text>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId !== null}
                  onPress={() => setSelectedIds(null)}
                  style={styles.selectionAction}
                >
                  <Text style={[styles.actionText, isDark && styles.actionTextDark]}>キャンセル</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId !== null || selectedIds.size === 0}
                  onPress={() => void handleBatchExport()}
                  style={[styles.selectedExportButton, (busyId !== null || selectedIds.size === 0) && styles.disabled]}
                >
                  {busyId === "export:selected" ? <ActivityIndicator color="#fff" size="small" /> : null}
                  <Text style={styles.selectedExportText}>選択分を出力</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.exportActions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId !== null}
                  onPress={() => void handleBatchExport()}
                  style={[styles.exportButton, busyId !== null && styles.disabled]}
                >
                  {busyId === "export:all" ? <ActivityIndicator size="small" /> : null}
                  <Text style={[styles.actionText, isDark && styles.actionTextDark]}>すべてDAT出力</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busyId !== null || loading}
                  onPress={() => {
                    setSelectedIds(new Set());
                    setNotice(null);
                  }}
                  style={[styles.exportButton, busyId !== null && styles.disabled]}
                >
                  <Text style={[styles.actionText, isDark && styles.actionTextDark]}>選択してDAT出力</Text>
                </Pressable>
              </View>
            )
          ) : null}
          {notice ? <Text style={[styles.notice, isDark && styles.noticeDark]}>{notice}</Text> : null}
        </View>
        {loading && entries.length === 0 ? <ActivityIndicator style={styles.loading} size="large" /> : null}
        {!loading && entries.length === 0 ? (
          <View style={styles.empty}>
            <Text style={[styles.emptyTitle, isDark && styles.textDark]}>アーカイブはまだありません</Text>
            <Text style={[styles.emptyText, isDark && styles.secondaryTextDark]}>
              標準DATとしたらばのrawmode DATに対応しています
            </Text>
          </View>
        ) : null}
        <FlatList
          data={entries}
          keyExtractor={(entry) => entry.id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <View style={[styles.card, isDark && styles.cardDark]}>
              <Pressable
                accessibilityRole={selectedIds ? "checkbox" : "button"}
                accessibilityState={selectedIds ? { checked: selectedIds.has(item.id) } : undefined}
                disabled={busyId !== null}
                onPress={() => (selectedIds ? toggleSelection(item.id) : void handleOpen(item))}
                style={({ pressed }) => [styles.cardMain, pressed && styles.cardPressed]}
              >
                <View style={styles.titleRow}>
                  {selectedIds ? (
                    <View
                      style={[
                        styles.checkbox,
                        isDark && styles.checkboxDark,
                        selectedIds.has(item.id) && styles.checkboxSelected,
                      ]}
                    >
                      {selectedIds.has(item.id) ? <Text style={styles.checkmark}>✓</Text> : null}
                    </View>
                  ) : null}
                  <Text numberOfLines={2} style={[styles.title, isDark && styles.textDark]}>
                    {item.title}
                  </Text>
                  {busyId === item.id ? (
                    <DeferredActivityIndicator size="small" />
                  ) : busyId?.endsWith(item.id) ? (
                    <ActivityIndicator size="small" />
                  ) : null}
                </View>
                <Text style={[styles.meta, isDark && styles.secondaryTextDark]}>
                  {item.responseCount}レス ・ {formatByteLength(item.byteLength)} ・ {item.encoding}
                </Text>
                <Text style={[styles.meta, isDark && styles.secondaryTextDark]}>
                  {new Date(item.importedAt).toLocaleString()}
                </Text>
              </Pressable>
              {!selectedIds ? (
                <View style={[styles.actions, isDark && styles.borderDark]}>
                  <Pressable
                    accessibilityLabel={`${item.title}をDATで出力`}
                    accessibilityRole="button"
                    disabled={busyId !== null}
                    onPress={() => void handleExport(item)}
                    style={styles.action}
                  >
                    <Text style={[styles.actionText, isDark && styles.actionTextDark]}>DAT出力</Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel={`${item.title}の表示名を変更`}
                    accessibilityRole="button"
                    disabled={busyId !== null}
                    onPress={() => setRenamingEntry(item)}
                    style={styles.action}
                  >
                    <Text style={[styles.actionText, isDark && styles.actionTextDark]}>名前変更</Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel={`${item.title}を削除`}
                    accessibilityRole="button"
                    disabled={busyId !== null}
                    onPress={() => void requestDelete(item)}
                    style={styles.action}
                  >
                    <Text style={[styles.deleteText, isDark && styles.deleteTextDark]}>削除</Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          )}
        />
        {renamingEntry ? (
          <ArchiveRenameDialog entry={renamingEntry} onClose={() => setRenamingEntry(null)} onSave={handleRename} />
        ) : null}
        {error ? <TransientErrorBadge message={error} onDismiss={() => setError(null)} /> : null}
      </OuterThemedSafeAreaView>
    </Modal>
  );
}

/** 入力中の文字と画面回転への追従をダイアログ内に限定する。 */
function ArchiveRenameDialog({
  entry,
  onClose,
  onSave,
}: {
  entry: ThreadArchiveEntry;
  onClose: () => void;
  onSave: (title: string) => Promise<void>;
}) {
  const { isDark } = useAppTheme();
  const popupLayout = usePopupLayout();
  const [renameTitle, setRenameTitle] = useState(entry.title);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.dialogOverlay, popupLayout.overlayStyle]}>
        <View style={[styles.dialog, isDark && styles.cardDark]}>
          <Text style={[styles.dialogTitle, isDark && styles.textDark]}>表示名を変更</Text>
          <TextInput
            autoFocus
            value={renameTitle}
            onChangeText={setRenameTitle}
            onSubmitEditing={() => void onSave(renameTitle)}
            style={[styles.input, isDark && styles.inputDark]}
          />
          <View style={styles.dialogActions}>
            <Pressable onPress={onClose} style={styles.dialogAction}>
              <Text style={[styles.actionText, isDark && styles.actionTextDark]}>キャンセル</Text>
            </Pressable>
            <Pressable onPress={() => void onSave(renameTitle)} style={styles.dialogAction}>
              <Text style={[styles.actionText, isDark && styles.actionTextDark]}>保存</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  screenDark: { backgroundColor: "#0b0f16" },
  header: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  closeButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  closeIcon: { color: "#2563eb", fontSize: 34, lineHeight: 38 },
  heading: { flex: 1, color: "#0f172a", fontSize: 19, fontWeight: "700", textAlign: "center" },
  headerSpacer: { width: 64 },
  toolbar: { padding: 16, gap: 8 },
  importButton: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  importText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  help: { color: "#64748b", fontSize: 12, textAlign: "center" },
  exportActions: { flexDirection: "row", gap: 8 },
  exportButton: {
    flex: 1,
    minHeight: 42,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: "#93c5fd",
    borderRadius: 9,
  },
  selectionToolbar: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    padding: 6,
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  selectionToolbarDark: { backgroundColor: "#171c26" },
  selectionCount: { flex: 1, paddingLeft: 6, color: "#0f172a", fontWeight: "700" },
  selectionAction: { minHeight: 38, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
  selectedExportButton: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: "#2563eb",
  },
  selectedExportText: { color: "#fff", fontWeight: "700" },
  notice: { color: "#166534", fontSize: 12, textAlign: "center" },
  noticeDark: { color: FEEDBACK_COLORS.dark.success },
  loading: { marginTop: 40 },
  empty: { alignItems: "center", paddingHorizontal: 24, paddingVertical: 48, gap: 8 },
  emptyTitle: { color: "#0f172a", fontSize: 17, fontWeight: "700" },
  emptyText: { color: "#64748b", textAlign: "center" },
  list: { paddingHorizontal: 12, paddingBottom: 24, gap: 10 },
  card: { overflow: "hidden", borderRadius: 12, backgroundColor: "#fff", elevation: 2 },
  cardDark: { backgroundColor: "#171c26" },
  cardMain: { padding: 14 },
  cardPressed: { opacity: 0.68 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  checkbox: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#94a3b8",
    borderRadius: 12,
  },
  checkboxDark: { borderColor: "#64748b" },
  checkboxSelected: { borderColor: "#2563eb", backgroundColor: "#2563eb" },
  checkmark: { color: "#fff", fontSize: 15, fontWeight: "800" },
  title: { flex: 1, color: "#0f172a", fontSize: 16, fontWeight: "700" },
  meta: { marginTop: 5, color: "#64748b", fontSize: 12 },
  actions: {
    minHeight: 42,
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#e2e8f0",
  },
  action: { flex: 1, alignItems: "center", justifyContent: "center" },
  actionText: { color: "#2563eb", fontSize: 14, fontWeight: "700" },
  actionTextDark: { color: LINK_COLORS.dark },
  deleteText: { color: "#dc2626", fontSize: 14, fontWeight: "700" },
  deleteTextDark: { color: FEEDBACK_COLORS.dark.danger },
  dialogOverlay: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  dialog: { width: "100%", maxWidth: 480, padding: 18, borderRadius: 14, backgroundColor: "#fff" },
  dialogTitle: { marginBottom: 12, color: "#0f172a", fontSize: 18, fontWeight: "700" },
  input: {
    minHeight: 46,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 8,
    color: "#0f172a",
  },
  inputDark: { borderColor: "#64748b", color: "#f1f5f9", backgroundColor: "#0f141d" },
  dialogActions: { flexDirection: "row", justifyContent: "flex-end", marginTop: 12, gap: 8 },
  dialogAction: { minWidth: 88, minHeight: 42, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.55 },
  borderDark: { borderColor: "#303846" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
});
