/** バックグラウンド取得と板別ルールの設定画面を表示する。 */
import { useMemo, useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BoardPicker } from "@/components/common/BoardPicker";
import { SearchRegexModeToggle } from "@/components/common/ResponseSearchControls";
import { usePopupLayout } from "@/components/common/usePopupLayout";
import { NotificationSettingsPanel } from "@/components/settings/NotificationSettingsPanel";
import { settingsPanelStyles } from "@/components/settings/settingsPanelStyles";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import {
  BACKGROUND_DAT_INTERVAL_OPTIONS,
  type BackgroundDatSettings,
  type BackgroundDatTitleRule,
  loadBackgroundDatSettings,
  saveBackgroundDatSettings,
} from "@/functions/backgroundDat/backgroundDatSettings";
import { syncBackgroundDatTaskRegistration } from "@/functions/backgroundDat/backgroundDatTask";
import { getBoardUrlKey, mergeBoardOptions } from "@/functions/board/boardDisplay";
import type { Board } from "@/functions/board/fetchBoards";
import { getSearchRegexError } from "@/functions/common/searchQuery";
import { SettingsLoadState } from "./SettingsLoadState";
import { SettingsToggleRow } from "./SettingsToggleRow";
import { useSettingsPanel } from "./useSettingsPanel";

type Props = {
  boards: readonly Board[];
  favoriteBoards: readonly Board[];
  visible: boolean;
  onSettingsChange?: (settings: BackgroundDatSettings) => void;
};

const INTERVAL_LABELS = new Map<number, string>([
  [15, "15分"],
  [30, "30分"],
  [60, "1時間"],
  [120, "2時間"],
  [180, "3時間"],
  [240, "4時間"],
  [360, "6時間"],
  [720, "12時間"],
  [1_440, "24時間"],
]);

/** バックグラウンドDAT取得の共通設定と板別スレタイ条件を管理する。 */
export function BackgroundDatSettingsPanel({ boards, favoriteBoards, visible, onSettingsChange }: Props) {
  const { isDark } = useAppTheme();
  const popupLayout = usePopupLayout();
  const { settings, saving, message, setMessage, retry, persist } = useSettingsPanel(
    visible,
    "バックグラウンド取得設定",
    loadBackgroundDatSettings,
    async (next, previous) => {
      const saved = await saveBackgroundDatSettings(next, previous);
      onSettingsChange?.(saved);
      await syncBackgroundDatTaskRegistration();
      return saved;
    },
  );
  const [selectedBoardUrl, setSelectedBoardUrl] = useState<string | null>(null);
  const [addingBoard, setAddingBoard] = useState(false);
  const [draft, setDraft] = useState("");
  const [regexMode, setRegexMode] = useState(false);
  const [intervalSelectOpen, setIntervalSelectOpen] = useState(false);
  const boardOptions = useMemo(
    () =>
      mergeBoardOptions(
        boards,
        (settings?.boards ?? []).map((board) => ({ name: board.boardName, url: board.boardUrl })),
      ),
    [boards, settings?.boards],
  );
  const selectedBoard = selectedBoardUrl
    ? (boardOptions.find((board) => getBoardUrlKey(board.url) === getBoardUrlKey(selectedBoardUrl)) ?? null)
    : null;
  const selectedSetting = selectedBoard
    ? (settings?.boards.find((board) => getBoardUrlKey(board.boardUrl) === getBoardUrlKey(selectedBoard.url)) ?? null)
    : null;
  const configuredBoardKeys = new Set((settings?.boards ?? []).map((board) => getBoardUrlKey(board.boardUrl)));
  const addableBoards = boardOptions.filter((board) => !configuredBoardKeys.has(getBoardUrlKey(board.url)));
  const favoriteBoardKeys = new Set(favoriteBoards.map((board) => getBoardUrlKey(board.url)));
  const sortedBoardSettings = [...(settings?.boards ?? [])].sort(
    (left, right) =>
      Number(favoriteBoardKeys.has(getBoardUrlKey(right.boardUrl))) -
      Number(favoriteBoardKeys.has(getBoardUrlKey(left.boardUrl))),
  );

  /** 指定した板の条件を入れ替え、最後の条件が消えた板は取得対象から外す。 */
  const updateBoardSetting = async (board: Board, titleRules: BackgroundDatTitleRule[]) => {
    if (!settings) return false;
    const boardKey = getBoardUrlKey(board.url);
    const nextBoards = settings.boards.filter((item) => getBoardUrlKey(item.boardUrl) !== boardKey);
    if (titleRules.length > 0) {
      nextBoards.push({ boardUrl: board.url, boardName: board.name, titleRules });
    }
    return persist({ ...settings, boards: nextBoards });
  };

  /** 条件を検証して保存し、競合した場合は再操作できるよう入力内容を保持する。 */
  const addTitleRule = async () => {
    if (!selectedBoard || !settings || saving) return;
    const pattern = draft.trim();
    if (!pattern) return;
    if (regexMode && getSearchRegexError(pattern)) {
      setMessage("正規表現の形式が正しくありません");
      return;
    }
    const currentRules = selectedSetting?.titleRules ?? [];
    if (currentRules.some((rule) => rule.pattern === pattern && rule.regex === regexMode)) {
      setMessage("同じ条件がすでに登録されています");
      return;
    }
    if (await updateBoardSetting(selectedBoard, [...currentRules, { pattern, regex: regexMode }])) {
      setDraft((current) => (current === draft ? "" : current));
    }
  };

  const showOverview = () => {
    setSelectedBoardUrl(null);
    setAddingBoard(false);
    setDraft("");
    setRegexMode(false);
    setMessage(null);
  };

  if (!settings) {
    return <SettingsLoadState message={message} retry={retry} />;
  }

  if (addingBoard) {
    return (
      <View style={[settingsPanelStyles.screen, isDark && settingsPanelStyles.screenDark]}>
        <Pressable accessibilityRole="button" onPress={showOverview} style={styles.backButton}>
          <Text style={[styles.backText, isDark && styles.linkTextDark]}>‹ 戻る</Text>
        </Pressable>
        <BoardPicker
          boards={addableBoards}
          emptyMessage="追加できる板がありません。"
          onSelect={(board) => {
            setSelectedBoardUrl(board.url);
            setAddingBoard(false);
          }}
        />
      </View>
    );
  }

  if (selectedBoard) {
    const rules = selectedSetting?.titleRules ?? [];
    return (
      <ScrollView
        contentContainerStyle={settingsPanelStyles.content}
        style={[settingsPanelStyles.screen, isDark && settingsPanelStyles.screenDark]}
      >
        <Pressable
          accessibilityRole="button"
          onPress={showOverview}
          style={[styles.boardHeader, isDark && settingsPanelStyles.cardDark]}
        >
          <View style={settingsPanelStyles.flex}>
            <Text style={[styles.caption, isDark && settingsPanelStyles.secondaryTextDark]}>設定中の板</Text>
            <Text style={[styles.boardName, isDark && settingsPanelStyles.textDark]}>{selectedBoard.name}</Text>
          </View>
          <Text style={[styles.backText, isDark && styles.linkTextDark]}>一覧へ戻る</Text>
        </Pressable>
        <View style={[settingsPanelStyles.compactCard, isDark && settingsPanelStyles.cardDark]}>
          <Text style={[settingsPanelStyles.compactTitle, isDark && settingsPanelStyles.textDark]}>
            取得するスレタイ
          </Text>
          <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
            いずれかの条件へ一致したスレッドのDATを取得します。
          </Text>
          <View style={styles.addRow}>
            <TextInput
              accessibilityLabel="取得するスレタイ条件"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!saving}
              onChangeText={setDraft}
              onSubmitEditing={() => void addTitleRule()}
              placeholder={regexMode ? "正規表現を入力" : "含まれるワードを入力"}
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              style={[styles.input, isDark && styles.inputDark]}
              value={draft}
            />
            <Pressable
              accessibilityRole="button"
              disabled={saving || !draft.trim() || Boolean(regexMode && getSearchRegexError(draft))}
              onPress={() => void addTitleRule()}
              style={[styles.addButton, (saving || !draft.trim()) && styles.disabled]}
            >
              <Text style={styles.addButtonText}>追加</Text>
            </Pressable>
          </View>
          <SearchRegexModeToggle enabled={regexMode} disabled={saving} onChange={setRegexMode} />
          {rules.length > 0 ? (
            rules.map((rule, index) => (
              <View key={`${rule.regex}:${rule.pattern}`} style={styles.ruleRow}>
                <Text style={[styles.ruleText, isDark && settingsPanelStyles.textDark]}>
                  {rule.regex ? `正規表現: ${rule.pattern}` : rule.pattern}
                </Text>
                <Pressable
                  accessibilityLabel={`条件「${rule.pattern}」を削除`}
                  disabled={saving}
                  onPress={() =>
                    void updateBoardSetting(
                      selectedBoard,
                      rules.filter((_, ruleIndex) => ruleIndex !== index),
                    )
                  }
                >
                  <Text style={[styles.deleteText, isDark && styles.dangerTextDark]}>削除</Text>
                </Pressable>
              </View>
            ))
          ) : (
            <Text style={[styles.empty, isDark && settingsPanelStyles.secondaryTextDark]}>登録なし</Text>
          )}
        </View>
        {message ? <Text style={[styles.message, isDark && styles.dangerTextDark]}>{message}</Text> : null}
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={settingsPanelStyles.content}
      style={[settingsPanelStyles.screen, isDark && settingsPanelStyles.screenDark]}
    >
      <View style={[settingsPanelStyles.compactCard, isDark && settingsPanelStyles.cardDark]}>
        <SettingsToggleRow
          title="バックグラウンドDAT取得"
          description="板別設定の条件に一致するスレッドを取得し、未閲覧のものも閲覧履歴へ追加します。"
          accessibilityLabel="バックグラウンドDAT取得を一括で切り替え"
          disabled={saving}
          onValueChange={(enabled) => {
            if (!enabled) setIntervalSelectOpen(false);
            void persist({ ...settings, enabled });
          }}
          value={settings.enabled}
        />
        <Text style={[settingsPanelStyles.compactNotice, isDark && settingsPanelStyles.secondaryTextDark]}>
          {Platform.OS === "web"
            ? "Webでは定期実行されません。設定は保存できます。"
            : "実行時刻はOSが決めるため、設定した間隔より遅れる場合があります。"}
        </Text>
      </View>
      {settings.enabled ? (
        <>
          <NotificationSettingsPanel embedded visible={visible} />
          <View style={[settingsPanelStyles.compactCard, isDark && settingsPanelStyles.cardDark]}>
            <Text style={[settingsPanelStyles.compactTitle, isDark && settingsPanelStyles.textDark]}>
              共通の取得間隔
            </Text>
            <Pressable
              accessibilityLabel="取得間隔を選択"
              accessibilityRole="button"
              accessibilityState={{ expanded: intervalSelectOpen }}
              disabled={saving}
              onPress={() => setIntervalSelectOpen(true)}
              style={({ pressed }) => [
                styles.intervalSelect,
                isDark && styles.intervalSelectDark,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.intervalSelectText, isDark && settingsPanelStyles.textDark]}>
                {INTERVAL_LABELS.get(settings.intervalMinutes)}
              </Text>
              <Text style={[styles.intervalSelectChevron, isDark && settingsPanelStyles.secondaryTextDark]}>⌄</Text>
            </Pressable>
            <Modal
              animationType="fade"
              onRequestClose={() => setIntervalSelectOpen(false)}
              transparent
              visible={intervalSelectOpen}
            >
              <View style={[styles.intervalModalRoot, popupLayout.overlayStyle]}>
                <Pressable
                  accessibilityLabel="取得間隔の選択を閉じる"
                  accessibilityRole="button"
                  onPress={() => setIntervalSelectOpen(false)}
                  style={StyleSheet.absoluteFill}
                />
                <View style={[styles.intervalDialog, isDark && styles.intervalDialogDark]}>
                  <Text style={[styles.intervalDialogTitle, isDark && settingsPanelStyles.textDark]}>取得間隔</Text>
                  {BACKGROUND_DAT_INTERVAL_OPTIONS.map((interval) => {
                    const selected = settings.intervalMinutes === interval;
                    return (
                      <Pressable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        disabled={saving}
                        key={interval}
                        onPress={() => {
                          setIntervalSelectOpen(false);
                          void persist({ ...settings, intervalMinutes: interval });
                        }}
                        style={({ pressed }) => [
                          styles.intervalMenuRow,
                          selected && styles.intervalMenuRowSelected,
                          isDark && selected && styles.intervalMenuRowSelectedDark,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Text style={[styles.intervalMenuText, isDark && settingsPanelStyles.textDark]}>
                          {INTERVAL_LABELS.get(interval)}
                        </Text>
                        {selected ? <Text style={styles.intervalCheck}>✓</Text> : null}
                      </Pressable>
                    );
                  })}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setIntervalSelectOpen(false)}
                    style={({ pressed }) => [styles.intervalCancelButton, pressed && styles.pressed]}
                  >
                    <Text style={styles.intervalCancelText}>キャンセル</Text>
                  </Pressable>
                </View>
              </View>
            </Modal>
          </View>
        </>
      ) : null}
      <View style={styles.boardListHeader}>
        <Text style={[settingsPanelStyles.compactTitle, isDark && settingsPanelStyles.textDark]}>板別設定</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setAddingBoard(true)}
          style={({ pressed }) => [styles.addBoardButton, pressed && styles.pressed]}
        >
          <Text style={styles.addButtonText}>＋ 板を追加</Text>
        </Pressable>
      </View>
      <Text style={[settingsPanelStyles.description, isDark && settingsPanelStyles.secondaryTextDark]}>
        バックグラウンドDAT取得がOFFの間も、板とスレタイ条件を編集できます。
      </Text>
      {sortedBoardSettings.length > 0 ? (
        sortedBoardSettings.map((board) => (
          <Pressable
            accessibilityRole="button"
            key={board.boardUrl}
            onPress={() => setSelectedBoardUrl(board.boardUrl)}
            style={({ pressed }) => [
              styles.boardRow,
              isDark && settingsPanelStyles.cardDark,
              pressed && styles.pressed,
            ]}
          >
            <View style={settingsPanelStyles.flex}>
              <Text style={[styles.boardName, isDark && settingsPanelStyles.textDark]}>{board.boardName}</Text>
              <Text style={[styles.caption, isDark && settingsPanelStyles.secondaryTextDark]}>
                {board.titleRules.length}条件
              </Text>
            </View>
            <Text style={styles.chevron}>›</Text>
          </Pressable>
        ))
      ) : (
        <Text
          style={[
            styles.emptyCard,
            isDark && settingsPanelStyles.cardDark,
            isDark && settingsPanelStyles.secondaryTextDark,
          ]}
        >
          板とスレタイ条件を追加してください。
        </Text>
      )}
      {message ? <Text style={[styles.message, isDark && styles.dangerTextDark]}>{message}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  intervalSelect: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 9,
    backgroundColor: "#fff",
  },
  intervalSelectDark: { borderColor: "#475569", backgroundColor: "#202631" },
  intervalSelectText: { color: "#0f172a", fontSize: 14, fontWeight: "700" },
  intervalSelectChevron: { color: "#64748b", fontSize: 18 },
  intervalModalRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: "rgba(15, 23, 42, 0.5)",
  },
  intervalDialog: {
    width: "100%",
    maxWidth: 360,
    overflow: "hidden",
    paddingTop: 8,
    borderRadius: 14,
    backgroundColor: "#fff",
  },
  intervalDialogDark: { borderWidth: 1, borderColor: "#475569", backgroundColor: "#202631" },
  intervalDialogTitle: {
    paddingHorizontal: 18,
    paddingVertical: 14,
    color: "#0f172a",
    fontSize: 17,
    fontWeight: "800",
  },
  intervalMenuRow: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 13,
  },
  intervalMenuRowSelected: { backgroundColor: "#eff6ff" },
  intervalMenuRowSelectedDark: { backgroundColor: "#1e3a5f" },
  intervalMenuText: { color: "#334155", fontSize: 14, fontWeight: "600" },
  intervalCheck: { color: "#2563eb", fontSize: 16, fontWeight: "900" },
  intervalCancelButton: { alignItems: "flex-end", paddingHorizontal: 18, paddingVertical: 14 },
  intervalCancelText: { color: "#2563eb", fontSize: 14, fontWeight: "800" },
  boardListHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  addBoardButton: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8, backgroundColor: "#2563eb" },
  addButtonText: { color: "#fff", fontWeight: "800" },
  boardRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    padding: 14,
    borderRadius: 12,
    backgroundColor: "#fff",
  },
  boardName: { color: "#0f172a", fontSize: 15, fontWeight: "700" },
  caption: { color: "#64748b", fontSize: 11 },
  chevron: { color: "#64748b", fontSize: 24 },
  emptyCard: { padding: 20, borderRadius: 12, color: "#64748b", backgroundColor: "#fff", textAlign: "center" },
  boardHeader: { flexDirection: "row", alignItems: "center", padding: 16, borderRadius: 14, backgroundColor: "#fff" },
  backButton: { padding: 16 },
  backText: { color: "#2563eb", fontWeight: "700" },
  linkTextDark: { color: LINK_COLORS.dark },
  addRow: { flexDirection: "row", gap: 8 },
  input: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: "#cbd5e1",
    borderRadius: 9,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  inputDark: { borderColor: "#475569", color: "#f1f5f9", backgroundColor: "#202631" },
  addButton: {
    minWidth: 62,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: "#2563eb",
  },
  ruleRow: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 10 },
  ruleText: { flex: 1, color: "#1e293b" },
  deleteText: { color: "#dc2626", fontWeight: "700" },
  dangerTextDark: { color: FEEDBACK_COLORS.dark.danger },
  message: { color: "#b91c1c", fontSize: 12 },
  empty: { paddingVertical: 8, color: "#64748b" },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.65 },
});
