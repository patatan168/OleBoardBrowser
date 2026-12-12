/** メモ帳の検索・表示と、固有の保存操作を構成する。 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { confirmDeletion } from "@/components/common/confirmDeletion";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { TransientErrorBadge } from "@/components/common/TransientErrorBadge";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { useHistoryCollection } from "@/components/history/useHistoryCollection";
import { useHistoryNotice } from "@/components/history/useHistoryNotice";
import { useHistoryOperationScope } from "@/components/history/useHistoryOperationScope";
import { useHistorySelection } from "@/components/history/useHistorySelection";
import { ResponseMemoActionMenu } from "@/components/memo/ResponseMemoActionMenu";
import { UploadHistoryDateRangeFields } from "@/components/post/UploadHistoryDateRangeFields";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { copyTextToClipboard } from "@/functions/common/copyTextToClipboard";
import {
  filterResponseMemos,
  filterResponseMemosByDateRange,
  formatResponseMemoSavedDate,
  formatResponseMemoWithMetadata,
  getResponseMemoDisplayTitle,
  hasResponseMemoMetadata,
  loadResponseMemos,
  type ResponseMemoEntry,
  removeResponseMemos,
  saveManualResponseMemo,
  updateResponseMemo,
} from "@/functions/memo/responseMemo";

type Props = {
  visible: boolean;
  onClose: () => void;
  /** 投稿画面から開いたとき、選択したメモの本文を渡す。 */
  onSelectBody?: (body: string) => void;
};
type MemoEditor = { entry: ResponseMemoEntry | null; title: string; body: string; error?: string };
type MemoAction = { entry: ResponseMemoEntry };

/** メモの検索・管理画面。呼び出し元に応じて本文をコピーまたは投稿へ挿入する。 */
export function ResponseMemoModal({ visible, onClose, onSelectBody }: Props) {
  const { isDark } = useAppTheme();
  const popupLayout = usePopupLayout();
  const scope = useHistoryOperationScope(visible);
  const { notice, showNotice, dismissNotice } = useHistoryNotice(visible);
  const {
    entries,
    loading,
    commitEntries: setEntries,
  } = useHistoryCollection(visible, loadResponseMemos, "メモを読み込めませんでした", showNotice);
  const [query, setQuery] = useState("");
  const [action, setAction] = useState<MemoAction | null>(null);
  const [failedCopy, setFailedCopy] = useState<MemoAction | null>(null);
  const [editor, setEditor] = useState<MemoEditor | null>(null);
  const [savingMemo, setSavingMemo] = useState(false);
  const longPressRef = useRef<MemoAction | null>(null);
  const editorVisible = editor !== null;
  const editing = Boolean(editor?.entry);
  const canSaveMemo = editorVisible && (editor.body === editor.entry?.body || editor.body.trim().length > 0);

  const filteredEntries = useMemo(() => filterResponseMemos(entries, query), [entries, query]);
  const historyKeys = useMemo(() => entries.map((entry) => entry.id), [entries]);
  const filteredKeys = useMemo(() => filteredEntries.map((entry) => entry.id), [filteredEntries]);
  const {
    selectionMode,
    setSelectionMode,
    selectedKeys: selectedIds,
    setSelectedKeys: setSelectedIds,
    periodVisible,
    setPeriodVisible,
    periodFrom,
    setPeriodFrom,
    periodTo,
    setPeriodTo,
    allFilteredSelected,
    toggleSelection,
    toggleSelectAllFiltered,
  } = useHistorySelection(visible, historyKeys, filteredKeys);
  useEffect(() => {
    if (!visible) {
      longPressRef.current = null;
      setQuery("");
      setAction(null);
      setFailedCopy(null);
      setEditor(null);
      setSavingMemo(false);
    }
  }, [visible]);

  /** 同じメモを開き直した場合も、指定された操作メニューだけを閉じる。 */
  const closeAction = useCallback((target: MemoAction) => {
    if (longPressRef.current === target) longPressRef.current = null;
    setAction((current) => (current === target ? null : current));
    setFailedCopy((current) => (current === target ? null : current));
  }, []);

  /** 長押しごとに別の操作対象を作り、Webでは離指までメニュー表示を待つ。 */
  const handleLongPress = useCallback((entry: ResponseMemoEntry) => {
    const target = { entry };
    longPressRef.current = target;
    if (Platform.OS !== "web") setAction(target);
  }, []);

  /** Webでは指を離したクリックがメニューに届かないよう、イベントの処理後に開く。 */
  const openWebActionMenuAfterRelease = useCallback((entry: ResponseMemoEntry) => {
    const target = longPressRef.current;
    if (target?.entry.id !== entry.id) return;
    requestAnimationFrame(() => {
      if (longPressRef.current === target) setAction(target);
    });
  }, []);

  /** 通常タップでは本文を、操作メニューからは本文と保存元情報をコピーする。 */
  const copyMemo = useCallback(
    async (entry: ResponseMemoEntry, target?: MemoAction) => {
      if (target && !hasResponseMemoMetadata(entry)) return;
      const operation = scope.begin("copy");
      if (!operation) return;
      try {
        await copyTextToClipboard(target ? formatResponseMemoWithMetadata(entry) : entry.body);
        if (!operation.isCurrent()) return;
        if (target) closeAction(target);
        showNotice(target ? "投稿元の情報と本文をコピーしました" : "本文をコピーしました");
      } catch {
        if (!operation.isCurrent()) return;
        if (target && longPressRef.current === target) setFailedCopy(target);
        else showNotice(target ? "メモをコピーできませんでした" : "本文をコピーできませんでした", "error");
      } finally {
        operation.finish();
      }
    },
    [closeAction, showNotice, scope.begin],
  );

  /** 選んだ本文を投稿画面に渡してメモ帳を閉じる。 */
  const insertMemo = useCallback(
    (entry: ResponseMemoEntry) => {
      if (!onSelectBody) return;
      onSelectBody(entry.body);
      onClose();
    },
    [onClose, onSelectBody],
  );

  /** 一覧のタップを削除対象の選択、本文の挿入、またはコピーとして処理する。 */
  const handleMemoPress = useCallback(
    (entry: ResponseMemoEntry) => {
      if (selectionMode) {
        toggleSelection(entry.id);
        return;
      }
      if (longPressRef.current?.entry.id === entry.id) return;
      if (onSelectBody) insertMemo(entry);
      else void copyMemo(entry);
    },
    [copyMemo, insertMemo, onSelectBody, selectionMode, toggleSelection],
  );

  /** 下書きを追加または上書きし、失敗した場合は入力欄に残す。 */
  const saveMemo = useCallback(async () => {
    if (!editor || !canSaveMemo || savingMemo) return;
    const operation = scope.begin("save");
    if (!operation) return;
    const { entry, body, title } = editor;
    setSavingMemo(true);
    setEditor({ entry, body, title });
    try {
      const next = entry ? await updateResponseMemo(entry.id, body, title) : await saveManualResponseMemo(body, title);
      if (!operation.isCurrent()) return;
      setEntries(next);
      setEditor(null);
      if (entry && !next.some((item) => item.id === entry.id)) {
        showNotice("編集中のメモが見つかりませんでした", "error");
      } else {
        showNotice(entry ? "メモを保存しました" : "メモを追加しました");
      }
    } catch {
      if (operation.isCurrent()) {
        setEditor({ ...editor, error: entry ? "メモを保存できませんでした" : "メモを追加できませんでした" });
      }
    } finally {
      if (operation.isCurrent()) setSavingMemo(false);
      operation.finish();
    }
  }, [editor, canSaveMemo, savingMemo, showNotice, setEntries, scope.begin]);

  /** 保存中を除き、下書きを破棄して入力画面を閉じる。 */
  const closeEditor = useCallback(() => {
    if (!savingMemo) setEditor(null);
  }, [savingMemo]);

  /** 保存済みの本文とタイトルを下書きに読み込み、編集画面を開く。 */
  const openEditor = useCallback((entry: ResponseMemoEntry) => {
    longPressRef.current = null;
    setEditor({ entry, title: entry.title ?? "", body: entry.body });
    setAction(null);
    setFailedCopy(null);
  }, []);

  /** 確認を開始した画面が開いている間だけ削除し、保存後に一覧へ反映する。 */
  const deleteMemos = useCallback(
    async (ids: readonly string[], selected: boolean) => {
      const operation = scope.begin("delete");
      if (!operation) return;
      try {
        const confirmed = await confirmDeletion(
          selected ? "選択したメモを削除" : "メモを削除",
          selected ? `${ids.length}件のメモを削除しますか？` : "このメモを削除しますか？",
        );
        if (!confirmed || !operation.isCurrent()) return;
        const next = await removeResponseMemos(ids);
        if (!operation.isCurrent()) return;
        setEntries(next);
        if (selected) {
          setSelectedIds(new Set());
          setSelectionMode(false);
        }
        showNotice(selected ? `${ids.length}件のメモを削除しました` : "メモを削除しました", "warning");
      } catch {
        if (operation.isCurrent()) showNotice("メモを削除できませんでした", "error");
      } finally {
        operation.finish();
      }
    },
    [scope.begin, setEntries, setSelectedIds, setSelectionMode, showNotice],
  );

  /** 長押し対象を確認へ渡し、操作メニューを閉じる。 */
  const confirmDelete = useCallback(() => {
    if (!action) return;
    closeAction(action);
    void deleteMemos([action.entry.id], false);
  }, [action, closeAction, deleteMemos]);

  const selectedEntries = useMemo(
    () => (selectedIds.size === 0 ? [] : entries.filter((entry) => selectedIds.has(entry.id))),
    [entries, selectedIds],
  );

  /** 追加日が指定期間内のメモを削除対象として選択する。 */
  const selectDateRange = useCallback(() => {
    try {
      const targets = filterResponseMemosByDateRange(entries, periodFrom, periodTo);
      setSelectedIds(new Set(targets.map((entry) => entry.id)));
      setPeriodVisible(false);
      showNotice(targets.length === 0 ? "この期間のメモはありません" : `メモを${targets.length}件選択しました`);
    } catch (reason) {
      showNotice(reason instanceof Error ? reason.message : "期間を指定できませんでした", "error");
    }
  }, [entries, periodFrom, periodTo, showNotice, setPeriodVisible, setSelectedIds]);

  /** 選択したメモを確認後にまとめて削除する。 */
  const confirmSelectedDelete = useCallback(() => {
    if (selectedEntries.length === 0) return;
    void deleteMemos(
      selectedEntries.map((entry) => entry.id),
      true,
    );
  }, [deleteMemos, selectedEntries]);

  /** 入力画面や選択モードをメモ帳本体より先に閉じる。 */
  const closeMemo = useCallback(() => {
    if (periodVisible) {
      setPeriodVisible(false);
      return;
    }
    if (editorVisible) {
      closeEditor();
      return;
    }
    if (selectionMode) {
      setSelectionMode(false);
      setSelectedIds(new Set());
      return;
    }
    onClose();
  }, [
    closeEditor,
    editorVisible,
    onClose,
    periodVisible,
    selectionMode,
    setSelectionMode,
    setSelectedIds,
    setPeriodVisible,
  ]);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={closeMemo}>
      <OuterThemedSafeAreaView style={[styles.screen, isDark && styles.screenDark]}>
        <View style={[styles.header, isDark && styles.borderDark]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="メモ帳を閉じる"
            onPress={closeMemo}
            style={({ pressed }) => [styles.closeButton, pressed && styles.closeButtonPressed]}
          >
            <Text allowFontScaling={false} style={[styles.closeIcon, isDark && styles.linkDark]}>
              ‹
            </Text>
          </Pressable>
          <Text style={[styles.heading, isDark && styles.textDark]}>メモ帳</Text>
          <View style={styles.headerActions}>
            <Pressable
              accessibilityLabel="任意のメモを追加"
              accessibilityRole="button"
              onPress={() => setEditor({ entry: null, title: "", body: "" })}
              style={({ pressed }) => [styles.addButton, isDark && styles.addButtonDark, pressed && styles.cardPressed]}
            >
              <Text style={[styles.addButtonText, isDark && styles.linkDark]}>＋追加</Text>
            </Pressable>
            {entries.length > 0 ? (
              <Pressable
                accessibilityLabel={selectionMode ? "メモの選択削除を終了" : "削除するメモを選択"}
                accessibilityRole="button"
                onPress={() => {
                  setSelectionMode((current) => !current);
                  setSelectedIds(new Set());
                }}
                style={({ pressed }) => [
                  styles.selectButton,
                  isDark && styles.selectButtonDark,
                  pressed && styles.cardPressed,
                ]}
              >
                <Text style={[styles.selectButtonText, isDark && styles.deleteTextDark]}>
                  {selectionMode ? "完了" : "選択削除"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
        <View style={[styles.searchArea, isDark && styles.borderDark]}>
          <TextInput
            accessibilityLabel="メモ帳を検索"
            value={query}
            onChangeText={setQuery}
            placeholder="タイトル・本文・保存元を検索"
            placeholderTextColor={INPUT_PLACEHOLDER_COLOR}
            returnKeyType="search"
            style={[styles.searchInput, isDark && styles.searchInputDark, isDark && styles.textDark]}
          />
          <Text style={[styles.hint, isDark && styles.secondaryDark]}>
            {selectionMode
              ? "タップで削除対象を選択"
              : onSelectBody
                ? "タップで投稿本文に挿入・長押しでその他の操作"
                : "タップで本文コピー・長押しでその他の操作"}
          </Text>
        </View>
        {selectionMode ? (
          <View style={[styles.selectionToolbar, isDark && styles.selectionToolbarDark]}>
            <Text style={[styles.selectionCount, isDark && styles.textDark]}>{selectedIds.size}件選択</Text>
            <View style={styles.selectionActions}>
              <Pressable
                accessibilityRole="button"
                disabled={filteredEntries.length === 0}
                onPress={toggleSelectAllFiltered}
                style={styles.selectionAction}
              >
                <Text style={[styles.selectionActionText, isDark && styles.linkDark]}>
                  {allFilteredSelected ? "全選択解除" : "全選択"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setPeriodVisible(true)}
                style={styles.selectionAction}
              >
                <Text style={[styles.selectionActionText, isDark && styles.linkDark]}>期間指定</Text>
              </Pressable>
              <Pressable
                accessibilityLabel={`選択したメモ${selectedIds.size}件を削除`}
                accessibilityRole="button"
                disabled={selectedEntries.length === 0}
                onPress={confirmSelectedDelete}
                style={[styles.selectionDelete, selectedEntries.length === 0 && styles.disabled]}
              >
                <Text style={styles.selectionDeleteText}>削除 ({selectedIds.size})</Text>
              </Pressable>
            </View>
          </View>
        ) : null}
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator />
          </View>
        ) : (
          <FlatList
            data={filteredEntries}
            extraData={{ selectedIds, selectionMode }}
            keyExtractor={(entry) => entry.id}
            contentContainerStyle={filteredEntries.length === 0 ? styles.emptyContainer : styles.listContent}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const displayTitle = getResponseMemoDisplayTitle(item);
              const selected = selectedIds.has(item.id);
              return (
                <View style={[styles.card, isDark && styles.cardDark]}>
                  <Pressable
                    accessibilityRole={selectionMode ? "checkbox" : "button"}
                    accessibilityState={selectionMode ? { checked: selected } : undefined}
                    accessibilityLabel={
                      selectionMode
                        ? `${displayTitle || "メモ"}を削除対象として${selected ? "選択解除" : "選択"}`
                        : `${displayTitle || "メモ"}。タップで${onSelectBody ? "投稿本文に挿入" : "本文をコピー"}、長押しで操作メニュー`
                    }
                    onPress={() => handleMemoPress(item)}
                    onLongPress={() => {
                      if (!selectionMode) handleLongPress(item);
                    }}
                    onPressOut={Platform.OS === "web" ? () => openWebActionMenuAfterRelease(item) : undefined}
                    style={({ pressed }) => [
                      styles.cardContent,
                      selected && styles.cardSelected,
                      pressed && styles.cardPressed,
                      isDark && pressed && styles.cardPressedDark,
                    ]}
                  >
                    {displayTitle ? (
                      <Text numberOfLines={1} style={[styles.cardTitle, isDark && styles.textDark]}>
                        {displayTitle}
                      </Text>
                    ) : null}
                    {item.threadTitle ? (
                      <Text numberOfLines={1} style={[styles.threadTitle, isDark && styles.secondaryDark]}>
                        {item.threadTitle}
                      </Text>
                    ) : null}
                    <Text numberOfLines={5} style={[styles.body, isDark && styles.textDark]}>
                      {item.body}
                    </Text>
                    <Text numberOfLines={1} style={[styles.headerText, isDark && styles.secondaryDark]}>
                      {formatResponseMemoSavedDate(item.savedAt)}
                    </Text>
                    {selectionMode ? (
                      <View pointerEvents="none" style={[styles.cardCheckbox, selected && styles.cardCheckboxSelected]}>
                        {selected ? <Text style={styles.cardCheckmark}>✓</Text> : null}
                      </View>
                    ) : null}
                  </Pressable>
                  {selectionMode ? null : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`${displayTitle || "メモ"}を編集`}
                      onPress={() => openEditor(item)}
                      style={({ pressed }) => [styles.editButton, pressed && styles.closeButtonPressed]}
                    >
                      <Text style={[styles.addButtonText, isDark && styles.linkDark]}>編集</Text>
                    </Pressable>
                  )}
                </View>
              );
            }}
            ListEmptyComponent={
              <View style={styles.center}>
                <Text style={[styles.emptyTitle, isDark && styles.textDark]}>
                  {entries.length === 0 ? "保存したメモはまだありません" : "検索に一致するメモはありません"}
                </Text>
                {entries.length === 0 ? (
                  <Text style={[styles.emptyDescription, isDark && styles.secondaryDark]}>
                    「＋追加」で入力するか、レス長押しの「その他」から保存できます
                  </Text>
                ) : null}
              </View>
            }
          />
        )}
        <Modal visible={editorVisible} transparent animationType="fade" onRequestClose={closeEditor}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            enabled={Platform.OS !== "web"}
            style={[styles.dialogBackdrop, popupLayout.overlayStyle]}
          >
            {editor ? (
              <View accessibilityViewIsModal style={[styles.dialog, styles.editorDialog, isDark && styles.dialogDark]}>
                <ScrollView keyboardShouldPersistTaps="handled">
                  <Text style={[styles.dialogTitle, isDark && styles.textDark]}>
                    {editing ? "メモを編集" : "メモを追加"}
                  </Text>
                  <Text style={[styles.dialogDescription, isDark && styles.secondaryDark]}>
                    タイトルを空欄にすると、本文の先頭20文字を一覧に表示します。
                  </Text>
                  <TextInput
                    accessibilityLabel={editing ? "メモの検索用タイトル" : "追加するメモの検索用タイトル"}
                    editable={!savingMemo}
                    maxLength={120}
                    value={editor.title}
                    onChangeText={(title) => setEditor((current) => current && { ...current, title })}
                    placeholder="検索用タイトル（任意）"
                    placeholderTextColor={INPUT_PLACEHOLDER_COLOR}
                    style={[styles.titleInput, isDark && styles.searchInputDark, isDark && styles.textDark]}
                  />
                  <TextInput
                    accessibilityLabel={editing ? "メモの本文" : "追加するメモの本文"}
                    autoFocus
                    editable={!savingMemo}
                    multiline
                    value={editor.body}
                    onChangeText={(body) => setEditor((current) => current && { ...current, body })}
                    placeholder="メモ本文（必須）"
                    placeholderTextColor={INPUT_PLACEHOLDER_COLOR}
                    style={[styles.bodyInput, isDark && styles.searchInputDark, isDark && styles.textDark]}
                    textAlignVertical="top"
                  />
                  {editor.error ? (
                    <Text accessibilityRole="alert" style={[styles.editorError, isDark && styles.deleteTextDark]}>
                      {editor.error}
                    </Text>
                  ) : null}
                </ScrollView>
                <View style={styles.dialogActions}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={savingMemo}
                    onPress={closeEditor}
                    style={styles.dialogButton}
                  >
                    <Text style={[styles.dialogButtonText, isDark && styles.linkDark]}>キャンセル</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={savingMemo || !canSaveMemo}
                    onPress={() => void saveMemo()}
                    style={[styles.dialogButton, (savingMemo || !canSaveMemo) && styles.disabled]}
                  >
                    <Text style={[styles.dialogButtonText, isDark && styles.linkDark]}>
                      {savingMemo ? "保存中" : editing ? "保存" : "追加"}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </KeyboardAvoidingView>
        </Modal>
        <Modal visible={periodVisible} transparent animationType="fade" onRequestClose={() => setPeriodVisible(false)}>
          <View style={[styles.dialogBackdrop, popupLayout.overlayStyle]}>
            <View accessibilityViewIsModal style={[styles.dialog, isDark && styles.dialogDark]}>
              <Text style={[styles.dialogTitle, isDark && styles.textDark]}>追加期間を指定して選択</Text>
              <Text style={[styles.dialogDescription, isDark && styles.secondaryDark]}>
                メモへ追加した日が範囲内の項目を選択します。開始日または終了日の片方だけでも指定できます。
              </Text>
              <UploadHistoryDateRangeFields
                from={periodFrom}
                isDark={isDark}
                onFromChange={setPeriodFrom}
                onToChange={setPeriodTo}
                to={periodTo}
              />
              <View style={styles.dialogActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setPeriodVisible(false)}
                  style={styles.dialogButton}
                >
                  <Text style={[styles.dialogButtonText, isDark && styles.linkDark]}>キャンセル</Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={selectDateRange} style={styles.dialogButton}>
                  <Text style={[styles.dialogButtonText, isDark && styles.linkDark]}>選択</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
        <ResponseMemoActionMenu
          entry={action?.entry ?? null}
          copyError={action && failedCopy === action ? "メモをコピーできませんでした" : undefined}
          onClose={() => action && closeAction(action)}
          onCopyWithMetadata={() => action && void copyMemo(action.entry, action)}
          onDelete={confirmDelete}
          onEdit={() => action && openEditor(action.entry)}
          onInsert={onSelectBody && action ? () => insertMemo(action.entry) : undefined}
        />
        {notice ? (
          <TransientErrorBadge
            key={notice.id}
            durationMs={2_500}
            message={notice.message}
            onDismiss={() => dismissNotice()}
            tone={notice.tone}
          />
        ) : null}
      </OuterThemedSafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  screenDark: { backgroundColor: "#0f141d" },
  header: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  closeButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  closeButtonPressed: { opacity: 0.55 },
  closeIcon: { color: LINK_COLORS.light, fontSize: 34, lineHeight: 38 },
  linkDark: { color: LINK_COLORS.dark },
  heading: { flex: 1, color: "#0f172a", fontSize: 18, fontWeight: "700", textAlign: "center" },
  headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
  addButton: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: "#bfdbfe",
    borderRadius: 999,
    backgroundColor: "#eff6ff",
  },
  addButtonDark: { borderColor: "#1e40af", backgroundColor: "#172554" },
  addButtonText: { color: LINK_COLORS.light, fontSize: 12, fontWeight: "800" },
  selectButton: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 9,
    borderWidth: 1,
    borderColor: "#fecaca",
    borderRadius: 999,
    backgroundColor: "#fff7f7",
  },
  selectButtonDark: { borderColor: "#7f1d1d", backgroundColor: "#35171b" },
  selectButtonText: { color: "#dc2626", fontSize: 12, fontWeight: "800" },
  deleteTextDark: { color: "#fca5a5" },
  searchArea: { padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#cbd5e1" },
  searchInput: {
    height: 44,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    backgroundColor: "#fff",
    color: "#0f172a",
    fontSize: 15,
  },
  searchInputDark: { borderColor: "#3b4555", backgroundColor: "#171c26" },
  hint: { marginTop: 7, color: "#64748b", fontSize: 12 },
  selectionToolbar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#dbe3ee",
    backgroundColor: "#eff6ff",
  },
  selectionToolbarDark: { borderBottomColor: "#303846", backgroundColor: "#172554" },
  selectionCount: { flexShrink: 1, color: "#0f172a", fontSize: 12, fontWeight: "800" },
  selectionActions: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 5,
  },
  selectionAction: { minHeight: 36, justifyContent: "center", paddingHorizontal: 7 },
  selectionActionText: { color: LINK_COLORS.light, fontSize: 11, fontWeight: "800" },
  selectionDelete: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: "#dc2626",
  },
  selectionDeleteText: { color: "#fff", fontSize: 11, fontWeight: "800" },
  listContent: { padding: 12, gap: 10, paddingBottom: 28 },
  emptyContainer: { flexGrow: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  card: { borderRadius: 12, backgroundColor: "#fff", elevation: 1 },
  cardContent: { padding: 14, borderRadius: 12 },
  editButton: {
    position: "absolute",
    bottom: 2,
    right: 6,
    minWidth: 56,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  cardDark: { backgroundColor: "#171c26" },
  cardSelected: { borderWidth: 3, borderColor: "#2563eb", padding: 11 },
  cardPressed: { backgroundColor: "#eff6ff" },
  cardPressedDark: { backgroundColor: "#252c38" },
  cardTitle: { color: "#0f172a", fontSize: 15, fontWeight: "700" },
  threadTitle: { marginTop: 3, color: "#64748b", fontSize: 12 },
  body: { marginTop: 10, color: "#1e293b", fontSize: 14, lineHeight: 21 },
  headerText: { marginTop: 9, color: "#64748b", fontSize: 11 },
  cardCheckbox: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#94a3b8",
    borderRadius: 14,
    backgroundColor: "#fff",
  },
  cardCheckboxSelected: { borderColor: "#2563eb", backgroundColor: "#2563eb" },
  cardCheckmark: { color: "#fff", fontSize: 16, fontWeight: "900" },
  textDark: { color: "#f1f5f9" },
  secondaryDark: { color: "#a8b3c4" },
  borderDark: { borderColor: "#303846" },
  emptyTitle: { color: "#334155", fontSize: 16, fontWeight: "700", textAlign: "center" },
  emptyDescription: { marginTop: 8, color: "#64748b", fontSize: 13, lineHeight: 19, textAlign: "center" },
  dialogBackdrop: { flex: 1, justifyContent: "center", padding: 24, backgroundColor: "rgba(15, 23, 42, 0.48)" },
  dialog: { width: "100%", maxWidth: 480, alignSelf: "center", padding: 18, borderRadius: 16, backgroundColor: "#fff" },
  editorDialog: { maxHeight: "100%" },
  dialogDark: { backgroundColor: "#171c26" },
  dialogTitle: { color: "#0f172a", fontSize: 18, fontWeight: "700" },
  dialogDescription: { marginTop: 7, color: "#64748b", fontSize: 13, lineHeight: 19 },
  titleInput: {
    height: 46,
    marginTop: 14,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  bodyInput: {
    minHeight: 180,
    maxHeight: 360,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 10,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  editorError: { marginTop: 8, color: "#b91c1c", fontSize: 13 },
  dialogActions: { flexDirection: "row", justifyContent: "flex-end", marginTop: 12 },
  dialogButton: { minWidth: 88, minHeight: 44, alignItems: "center", justifyContent: "center" },
  dialogButtonText: { color: LINK_COLORS.light, fontSize: 15, fontWeight: "700" },
  disabled: { opacity: 0.5 },
});
