/** 板別設定を読込済みの間だけ編集し、他の保存との競合を検出する。 */
import { useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BoardPicker } from "@/components/common/BoardPicker";
import { SearchRegexModeToggle } from "@/components/common/ResponseSearchControls";
import { SearchOrModeToggle } from "@/components/common/SearchOrMode";
import { SettingsLoadState } from "@/components/settings/SettingsLoadState";
import { useSettingsPanel } from "@/components/settings/useSettingsPanel";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { getBoardUrlKey, mergeBoardOptions } from "@/functions/board/boardDisplay";
import type { Board } from "@/functions/board/fetchBoards";
import {
  createFavoriteResponseSearch,
  formatFavoriteResponseSearch,
  getFavoriteResponseSearchKey,
} from "@/functions/common/favoriteSearch";
import { getSearchRegexError } from "@/functions/common/searchQuery";
import {
  type BoardSetting,
  formatBoardSettingSummary,
  groupBoardSettings,
  hasBoardSettings,
} from "@/functions/post/boardIdentitySettings";
import { type BoardPostIdentity, loadPostIdentities, savePostIdentities } from "@/functions/post/postIdentityStorage";

type ManagedField = "names" | "mails";

type Props = {
  visible: boolean;
  boards: readonly Board[];
  favoriteBoards: readonly Board[];
  initialBoardUrl?: string | null;
};

type ValueRowProps = {
  fieldLabel: string;
  value: string;
  index: number;
  count: number;
  disabled: boolean;
  onMove: (direction: -1 | 1) => void;
  onDelete: () => void;
};

type BoardSettingSectionProps = {
  title: string;
  settings: readonly BoardSetting[];
  favorite?: boolean;
  onSelect: (board: Board) => void;
};

const FIELD_OPTIONS: readonly { field: ManagedField; label: string; placeholder: string }[] = [
  { field: "names", label: "名前", placeholder: "名前を追加" },
  { field: "mails", label: "メール・認証情報", placeholder: "メール欄の値を追加" },
];

const EMPTY_DRAFTS: Record<ManagedField, string> = { names: "", mails: "" };

/** 同じ区分の設定済み板を、URLを見せない一覧として表示する。 */
function BoardSettingSection({ title, settings, favorite = false, onSelect }: BoardSettingSectionProps) {
  const { isDark } = useAppTheme();
  if (settings.length === 0) return null;
  return (
    <View style={styles.settingGroup}>
      <View style={styles.settingGroupHeader}>
        <Text style={[styles.settingGroupTitle, isDark && styles.textDark]}>
          {favorite ? "★ " : ""}
          {title}
        </Text>
        <Text style={[styles.settingGroupCount, isDark && styles.secondaryTextDark]}>{settings.length}件</Text>
      </View>
      <View style={[styles.settingList, isDark && styles.settingListDark]}>
        {settings.map(({ board, identity }, index) => (
          <Pressable
            accessibilityLabel={`${board.name}の設定を編集`}
            accessibilityRole="button"
            key={getBoardUrlKey(board.url)}
            onPress={() => onSelect(board)}
            style={({ pressed }) => [
              styles.settingRow,
              index < settings.length - 1 && styles.settingRowBorder,
              isDark && index < settings.length - 1 && styles.settingRowBorderDark,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.settingRowCopy}>
              <Text numberOfLines={1} style={[styles.settingBoardName, isDark && styles.textDark]}>
                {board.name}
              </Text>
              <Text numberOfLines={1} style={[styles.settingSummary, isDark && styles.secondaryTextDark]}>
                {formatBoardSettingSummary(identity)}
              </Text>
            </View>
            <Text style={styles.settingChevron}>›</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/** 保存済み項目の並べ替え・削除操作を表示する。 */
function ValueRow({ fieldLabel, value, index, count, disabled, onMove, onDelete }: ValueRowProps) {
  const { isDark } = useAppTheme();
  return (
    <View style={styles.valueRow}>
      <Text numberOfLines={1} style={[styles.valueText, isDark && styles.textDark]}>
        {value}
      </Text>
      <Pressable
        accessibilityLabel={`${fieldLabel}「${value}」を上へ移動`}
        accessibilityRole="button"
        disabled={disabled || index === 0}
        onPress={() => onMove(-1)}
        style={[styles.orderButton, isDark && styles.orderButtonDark, (disabled || index === 0) && styles.disabled]}
      >
        <Text style={[styles.orderButtonText, isDark && styles.textDark]}>↑</Text>
      </Pressable>
      <Pressable
        accessibilityLabel={`${fieldLabel}「${value}」を下へ移動`}
        accessibilityRole="button"
        disabled={disabled || index === count - 1}
        onPress={() => onMove(1)}
        style={[
          styles.orderButton,
          isDark && styles.orderButtonDark,
          (disabled || index === count - 1) && styles.disabled,
        ]}
      >
        <Text style={[styles.orderButtonText, isDark && styles.textDark]}>↓</Text>
      </Pressable>
      <Pressable
        accessibilityLabel={`${fieldLabel}「${value}」を削除`}
        accessibilityRole="button"
        disabled={disabled}
        onPress={onDelete}
        style={[styles.deleteButton, disabled && styles.disabled]}
      >
        <Text style={[styles.deleteText, isDark && styles.dangerTextDark]}>削除</Text>
      </Pressable>
    </View>
  );
}

/** 選択した板に保存済みの設定を返し、未保存なら空の設定を作る。 */
function getBoardIdentity(identities: readonly BoardPostIdentity[], board: Board): BoardPostIdentity {
  const boardKey = getBoardUrlKey(board.url);
  return (
    identities.find((identity) => getBoardUrlKey(identity.boardUrl) === boardKey) ?? {
      boardUrl: board.url,
      boardName: board.name,
      names: [],
      mails: [],
      favoriteSearches: [],
      lastName: "",
      lastMail: "",
    }
  );
}

/** 対象板の設定を一覧へ追加または置換し、全項目が空なら保存対象から外す。 */
function replaceBoardIdentity(
  identities: readonly BoardPostIdentity[],
  board: Board,
  nextIdentity: BoardPostIdentity,
): BoardPostIdentity[] {
  const boardKey = getBoardUrlKey(board.url);
  const withoutCurrent = identities.filter((identity) => getBoardUrlKey(identity.boardUrl) !== boardKey);
  return hasBoardSettings(nextIdentity)
    ? [...withoutCurrent, { ...nextIdentity, boardName: board.name, boardUrl: board.url }]
    : withoutCurrent;
}

const EMPTY_IDENTITIES: BoardPostIdentity[] = [];

/**
 * 設定済み板の一覧から、名前・メール欄・お気に入り検索を追加、並べ替え、削除する。
 * @returns 設定済み一覧、未設定板の追加選択、または選択中の板別設定画面。
 */
export function PostIdentityManager({ visible, boards, favoriteBoards, initialBoardUrl = null }: Props) {
  const { isDark } = useAppTheme();
  const {
    settings,
    saving,
    message: error,
    setMessage: setError,
    retry,
    persist,
  } = useSettingsPanel(visible, "板別設定", loadPostIdentities, savePostIdentities);
  const identities = settings ?? EMPTY_IDENTITIES;
  const [selectedBoardUrl, setSelectedBoardUrl] = useState<string | null>(null);
  const [addingBoard, setAddingBoard] = useState(false);
  const [drafts, setDrafts] = useState<Record<ManagedField, string>>(EMPTY_DRAFTS);
  const [favoriteDraft, setFavoriteDraft] = useState("");
  const [favoriteOrMode, setFavoriteOrMode] = useState(false);
  const [favoriteRegexMode, setFavoriteRegexMode] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSelectedBoardUrl(initialBoardUrl);
    setAddingBoard(false);
    setDrafts(EMPTY_DRAFTS);
    setFavoriteDraft("");
    setFavoriteOrMode(false);
    setFavoriteRegexMode(false);
  }, [initialBoardUrl, visible]);

  const boardOptions = useMemo(
    () =>
      mergeBoardOptions(
        boards,
        identities.map((identity) => ({
          name: identity.boardName,
          url: identity.boardUrl,
        })),
      ),
    [boards, identities],
  );
  const selectedBoard = selectedBoardUrl
    ? (boardOptions.find((board) => getBoardUrlKey(board.url) === getBoardUrlKey(selectedBoardUrl)) ?? null)
    : null;
  const selectedIdentity = selectedBoard ? getBoardIdentity(identities, selectedBoard) : null;
  const { favoriteSettings, otherSettings } = useMemo(
    () => groupBoardSettings(identities, boardOptions, favoriteBoards),
    [boardOptions, favoriteBoards, identities],
  );
  const configuredBoardKeys = useMemo(
    () => new Set([...favoriteSettings, ...otherSettings].map(({ board }) => getBoardUrlKey(board.url))),
    [favoriteSettings, otherSettings],
  );
  const addableBoards = useMemo(
    () => boardOptions.filter((board) => !configuredBoardKeys.has(getBoardUrlKey(board.url))),
    [boardOptions, configuredBoardKeys],
  );

  /** 編集・追加画面を閉じ、設定済み一覧へ戻す。 */
  const showSettingsOverview = () => {
    setSelectedBoardUrl(null);
    setAddingBoard(false);
    setDrafts(EMPTY_DRAFTS);
    setFavoriteDraft("");
    setFavoriteOrMode(false);
    setFavoriteRegexMode(false);
    setError(null);
  };

  /** 選択中の板へ入力値を追加し、同じ値の重複登録を防ぐ。 */
  const addValue = async (field: ManagedField) => {
    if (!selectedBoard || !selectedIdentity || saving) return;
    const value = drafts[field].trim();
    if (!value) return;
    if (selectedIdentity[field].includes(value)) {
      setError("同じ内容がすでに登録されています");
      return;
    }
    const nextIdentity = {
      ...selectedIdentity,
      [field]: [...selectedIdentity[field], value],
      lastName: field === "names" && !selectedIdentity.lastName ? value : selectedIdentity.lastName,
      lastMail: field === "mails" && !selectedIdentity.lastMail ? value : selectedIdentity.lastMail,
    };
    if (await persist(replaceBoardIdentity(identities, selectedBoard, nextIdentity))) {
      setDrafts((current) => ({ ...current, [field]: "" }));
    }
  };

  /** 指定項目を一つ前または一つ後ろへ移動する。 */
  const moveValue = (field: ManagedField, valueIndex: number, direction: -1 | 1) => {
    if (!selectedBoard || !selectedIdentity || saving) return;
    const nextIndex = valueIndex + direction;
    const values = [...selectedIdentity[field]];
    if (nextIndex < 0 || nextIndex >= values.length) return;
    [values[valueIndex], values[nextIndex]] = [values[nextIndex], values[valueIndex]];
    void persist(replaceBoardIdentity(identities, selectedBoard, { ...selectedIdentity, [field]: values }));
  };

  /** 指定項目を削除し、投稿初期値だった場合は空欄へ戻す。 */
  const deleteValue = (field: ManagedField, valueIndex: number) => {
    if (!selectedBoard || !selectedIdentity || saving) return;
    const removedValue = selectedIdentity[field][valueIndex];
    const values = selectedIdentity[field].filter((_, index) => index !== valueIndex);
    const nextIdentity = {
      ...selectedIdentity,
      [field]: values,
      lastName: field === "names" && selectedIdentity.lastName === removedValue ? "" : selectedIdentity.lastName,
      lastMail: field === "mails" && selectedIdentity.lastMail === removedValue ? "" : selectedIdentity.lastMail,
    };
    void persist(replaceBoardIdentity(identities, selectedBoard, nextIdentity));
  };

  /** 入力中の検索条件を、通常検索または正規表現としてお気に入りへ追加する。 */
  const addFavoriteSearch = async () => {
    if (!selectedBoard || !selectedIdentity || saving || !favoriteDraft.trim()) return;
    if (favoriteRegexMode && getSearchRegexError(favoriteDraft)) {
      setError("正規表現の形式が正しくありません");
      return;
    }
    const favorite = createFavoriteResponseSearch(favoriteDraft, favoriteOrMode, favoriteRegexMode);
    const favoriteKey = getFavoriteResponseSearchKey(favorite);
    if (selectedIdentity.favoriteSearches.some((item) => getFavoriteResponseSearchKey(item) === favoriteKey)) {
      setError("同じ検索条件がすでに登録されています");
      return;
    }
    const nextIdentity = {
      ...selectedIdentity,
      favoriteSearches: [...selectedIdentity.favoriteSearches, favorite],
    };
    if (await persist(replaceBoardIdentity(identities, selectedBoard, nextIdentity))) setFavoriteDraft("");
  };

  /** お気に入り検索を一つ前または一つ後ろへ移動する。 */
  const moveFavoriteSearch = (valueIndex: number, direction: -1 | 1) => {
    if (!selectedBoard || !selectedIdentity || saving) return;
    const nextIndex = valueIndex + direction;
    const favoriteSearches = [...selectedIdentity.favoriteSearches];
    if (nextIndex < 0 || nextIndex >= favoriteSearches.length) return;
    [favoriteSearches[valueIndex], favoriteSearches[nextIndex]] = [
      favoriteSearches[nextIndex],
      favoriteSearches[valueIndex],
    ];
    void persist(replaceBoardIdentity(identities, selectedBoard, { ...selectedIdentity, favoriteSearches }));
  };

  /** 指定したお気に入り検索を削除する。 */
  const deleteFavoriteSearch = (valueIndex: number) => {
    if (!selectedBoard || !selectedIdentity || saving) return;
    const favoriteSearches = selectedIdentity.favoriteSearches.filter((_, index) => index !== valueIndex);
    void persist(replaceBoardIdentity(identities, selectedBoard, { ...selectedIdentity, favoriteSearches }));
  };

  if (!settings) return <SettingsLoadState message={error} retry={retry} />;

  if (addingBoard) {
    return (
      <View style={[styles.screen, isDark && styles.screenDark]}>
        <View style={styles.addBoardHeader}>
          <Pressable
            accessibilityLabel="板別設定一覧へ戻る"
            accessibilityRole="button"
            onPress={showSettingsOverview}
            style={({ pressed }) => [styles.backButton, isDark && styles.backButtonDark, pressed && styles.pressed]}
          >
            <Text style={[styles.backButtonText, isDark && styles.textDark]}>‹ 戻る</Text>
          </Pressable>
          <View style={styles.addBoardHeaderCopy}>
            <Text style={[styles.addBoardTitle, isDark && styles.textDark]}>設定を追加</Text>
            <Text style={[styles.addBoardHint, isDark && styles.secondaryTextDark]}>未設定の板から選択</Text>
          </View>
        </View>
        {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
        <BoardPicker
          boards={addableBoards}
          emptyMessage={
            boardOptions.length > 0 && addableBoards.length === 0 ? "すべての板に設定が登録されています。" : undefined
          }
          onSelect={(board) => {
            setSelectedBoardUrl(board.url);
            setAddingBoard(false);
          }}
        />
      </View>
    );
  }

  if (!selectedBoard || !selectedIdentity) {
    return (
      <ScrollView
        contentContainerStyle={styles.overviewContainer}
        keyboardShouldPersistTaps="handled"
        style={[styles.screen, isDark && styles.screenDark]}
      >
        <View style={styles.overviewHeader}>
          <View style={styles.overviewHeaderCopy}>
            <Text style={[styles.overviewTitle, isDark && styles.textDark]}>板別設定</Text>
            <Text style={[styles.overviewDescription, isDark && styles.secondaryTextDark]}>
              設定が登録されている板だけを表示します。
            </Text>
          </View>
          <Pressable
            accessibilityLabel="板別設定を追加"
            accessibilityRole="button"
            onPress={() => {
              setAddingBoard(true);
              setError(null);
            }}
            style={({ pressed }) => [styles.newSettingButton, pressed && styles.pressed]}
          >
            <Text style={styles.newSettingButtonText}>＋ 設定を追加</Text>
          </Pressable>
        </View>
        {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
        {favoriteSettings.length === 0 && otherSettings.length === 0 ? (
          <View style={[styles.noSettings, isDark && styles.noSettingsDark]}>
            <Text style={[styles.noSettingsTitle, isDark && styles.textDark]}>板別設定はありません</Text>
            <Text style={[styles.noSettingsDescription, isDark && styles.secondaryTextDark]}>
              「設定を追加」から板を選び、名前・メール・お気に入り検索を登録できます。
            </Text>
          </View>
        ) : (
          <>
            <BoardSettingSection
              favorite
              settings={favoriteSettings}
              title="お気に入りの板"
              onSelect={(board) => setSelectedBoardUrl(board.url)}
            />
            <BoardSettingSection
              settings={otherSettings}
              title="その他の板"
              onSelect={(board) => setSelectedBoardUrl(board.url)}
            />
          </>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
      style={[styles.screen, isDark && styles.screenDark]}
    >
      <Pressable
        accessibilityLabel="板別設定一覧へ戻る"
        accessibilityRole="button"
        onPress={showSettingsOverview}
        style={[styles.boardSelector, isDark && styles.boardSelectorDark]}
      >
        <View style={styles.boardSelectorText}>
          <Text style={[styles.boardSelectorLabel, isDark && styles.secondaryTextDark]}>設定中の板</Text>
          <Text numberOfLines={1} style={[styles.boardTitle, isDark && styles.textDark]}>
            {selectedBoard.name}
          </Text>
        </View>
        <Text style={[styles.changeBoard, isDark && styles.linkTextDark]}>一覧へ戻る</Text>
      </Pressable>
      <Text style={[styles.description, isDark && styles.secondaryTextDark]}>
        矢印で並べ替えた順番が選択肢へ反映されます。
      </Text>
      {error ? <Text style={[styles.error, isDark && styles.errorDark]}>{error}</Text> : null}
      {FIELD_OPTIONS.map(({ field, label, placeholder }) => {
        const values = selectedIdentity[field];
        return (
          <View key={field} style={[styles.section, isDark && styles.sectionDark]}>
            <Text style={[styles.sectionTitle, isDark && styles.textDark]}>{label}</Text>
            <View style={styles.addRow}>
              <TextInput
                accessibilityLabel={`${label}を入力`}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!saving}
                onChangeText={(value) => setDrafts((current) => ({ ...current, [field]: value }))}
                onSubmitEditing={() => void addValue(field)}
                placeholder={placeholder}
                placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
                returnKeyType="done"
                style={[styles.input, isDark && styles.inputDark]}
                value={drafts[field]}
              />
              <Pressable
                accessibilityLabel={`${label}を追加`}
                accessibilityRole="button"
                disabled={saving || drafts[field].trim().length === 0}
                onPress={() => void addValue(field)}
                style={[styles.addButton, (saving || drafts[field].trim().length === 0) && styles.disabled]}
              >
                <Text style={styles.addButtonText}>追加</Text>
              </Pressable>
            </View>
            {values.length > 0 ? (
              values.map((value, valueIndex) => (
                <ValueRow
                  key={value}
                  fieldLabel={label}
                  value={value}
                  index={valueIndex}
                  count={values.length}
                  disabled={saving}
                  onMove={(direction) => moveValue(field, valueIndex, direction)}
                  onDelete={() => deleteValue(field, valueIndex)}
                />
              ))
            ) : (
              <Text style={[styles.empty, isDark && styles.secondaryTextDark]}>登録なし</Text>
            )}
          </View>
        );
      })}
      <View style={[styles.section, isDark && styles.sectionDark]}>
        <Text style={[styles.sectionTitle, isDark && styles.textDark]}>お気に入り検索</Text>
        <View style={styles.addRow}>
          <TextInput
            accessibilityLabel="お気に入り検索を入力"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!saving}
            onChangeText={setFavoriteDraft}
            onSubmitEditing={() => void addFavoriteSearch()}
            placeholder={favoriteRegexMode ? "正規表現を追加" : "検索語を追加"}
            placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
            returnKeyType="done"
            style={[styles.input, isDark && styles.inputDark]}
            value={favoriteDraft}
          />
          <Pressable
            accessibilityLabel="お気に入り検索を追加"
            accessibilityRole="button"
            disabled={
              saving ||
              favoriteDraft.trim().length === 0 ||
              (favoriteRegexMode && getSearchRegexError(favoriteDraft) !== null)
            }
            onPress={() => void addFavoriteSearch()}
            style={[
              styles.addButton,
              (saving ||
                favoriteDraft.trim().length === 0 ||
                (favoriteRegexMode && getSearchRegexError(favoriteDraft) !== null)) &&
                styles.disabled,
            ]}
          >
            <Text style={styles.addButtonText}>追加</Text>
          </Pressable>
        </View>
        <View style={styles.favoriteModes}>
          <SearchOrModeToggle
            enabled={favoriteOrMode}
            disabled={saving || favoriteRegexMode}
            onChange={setFavoriteOrMode}
          />
          <SearchRegexModeToggle
            enabled={favoriteRegexMode}
            disabled={saving}
            onChange={(enabled) => {
              setFavoriteRegexMode(enabled);
              if (enabled) setFavoriteOrMode(false);
            }}
          />
          <Text style={[styles.modeHint, isDark && styles.secondaryTextDark]}>
            {favoriteRegexMode ? "入力全体を正規表現として保存" : "半角スペース区切りで検索"}
          </Text>
        </View>
        {selectedIdentity.favoriteSearches.length > 0 ? (
          selectedIdentity.favoriteSearches.map((favorite, valueIndex) => (
            <ValueRow
              key={getFavoriteResponseSearchKey(favorite)}
              fieldLabel="お気に入り検索"
              value={formatFavoriteResponseSearch(favorite)}
              index={valueIndex}
              count={selectedIdentity.favoriteSearches.length}
              disabled={saving}
              onMove={(direction) => moveFavoriteSearch(valueIndex, direction)}
              onDelete={() => deleteFavoriteSearch(valueIndex)}
            />
          ))
        ) : (
          <Text style={[styles.empty, isDark && styles.secondaryTextDark]}>登録なし</Text>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f8fafc" },
  screenDark: { backgroundColor: "#0b0f16" },
  container: { padding: 16, gap: 14 },
  overviewContainer: { padding: 16, gap: 20 },
  overviewHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  overviewHeaderCopy: { flex: 1, minWidth: 0 },
  overviewTitle: { color: "#0f172a", fontSize: 20, fontWeight: "800" },
  overviewDescription: { marginTop: 4, color: "#64748b", fontSize: 12, lineHeight: 17 },
  newSettingButton: {
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: "#2563eb",
  },
  newSettingButtonText: { color: "#fff", fontSize: 13, fontWeight: "800" },
  settingGroup: { gap: 8 },
  settingGroupHeader: { flexDirection: "row", alignItems: "center", paddingHorizontal: 4 },
  settingGroupTitle: { flex: 1, color: "#334155", fontSize: 14, fontWeight: "800" },
  settingGroupCount: { color: "#64748b", fontSize: 12 },
  settingList: { overflow: "hidden", borderRadius: 14, backgroundColor: "#fff" },
  settingListDark: { borderWidth: 1, borderColor: "#303846", backgroundColor: "#171c26" },
  settingRow: { minHeight: 62, flexDirection: "row", alignItems: "center", paddingHorizontal: 16 },
  settingRowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#e2e8f0" },
  settingRowBorderDark: { borderBottomColor: "#303846" },
  settingRowCopy: { flex: 1, minWidth: 0 },
  settingBoardName: { color: "#0f172a", fontSize: 15, fontWeight: "700" },
  settingSummary: { marginTop: 4, color: "#64748b", fontSize: 11 },
  settingChevron: { marginLeft: 12, color: LIGHT_MODE_CONTRAST_COLORS.mutedIcon, fontSize: 24 },
  noSettings: { alignItems: "center", padding: 28, borderRadius: 16, backgroundColor: "#fff" },
  noSettingsDark: { borderWidth: 1, borderColor: "#303846", backgroundColor: "#171c26" },
  noSettingsTitle: { color: "#334155", fontSize: 15, fontWeight: "800" },
  noSettingsDescription: { marginTop: 7, color: "#64748b", fontSize: 12, lineHeight: 18, textAlign: "center" },
  addBoardHeader: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 14 },
  backButton: {
    minWidth: 72,
    minHeight: 42,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 10,
    backgroundColor: "#e2e8f0",
  },
  backButtonDark: { backgroundColor: "#303846" },
  backButtonText: { color: "#334155", fontSize: 14, fontWeight: "700" },
  addBoardHeaderCopy: { flex: 1, minWidth: 0 },
  addBoardTitle: { color: "#0f172a", fontSize: 18, fontWeight: "800" },
  addBoardHint: { marginTop: 2, color: "#64748b", fontSize: 11 },
  description: { paddingHorizontal: 16, paddingTop: 12, color: "#475569", fontSize: 13, lineHeight: 19 },
  message: { marginTop: 40, padding: 20, color: "#64748b", textAlign: "center" },
  error: { paddingHorizontal: 16, paddingTop: 8, color: "#b91c1c" },
  errorDark: { color: FEEDBACK_COLORS.dark.error },
  boardSelector: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    borderRadius: 16,
    backgroundColor: "#fff",
  },
  boardSelectorDark: { borderWidth: 1, borderColor: "#303846", backgroundColor: "#171c26" },
  boardSelectorText: { flex: 1, minWidth: 0 },
  boardSelectorLabel: { color: "#64748b", fontSize: 11 },
  boardTitle: { marginTop: 3, color: "#0f172a", fontSize: 16, fontWeight: "800" },
  changeBoard: { marginLeft: 12, color: "#2563eb", fontWeight: "700" },
  linkTextDark: { color: LINK_COLORS.dark },
  section: { padding: 14, gap: 8, borderRadius: 16, backgroundColor: "#fff" },
  sectionDark: { borderWidth: 1, borderColor: "#303846", backgroundColor: "#171c26" },
  sectionTitle: { color: "#334155", fontSize: 14, fontWeight: "800" },
  addRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  favoriteModes: { flexDirection: "row", alignItems: "center", gap: 8 },
  modeHint: { flex: 1, color: "#64748b", fontSize: 11 },
  input: {
    minHeight: 44,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 9,
    color: "#0f172a",
    backgroundColor: "#fff",
  },
  inputDark: { borderColor: "#475569", color: "#f1f5f9", backgroundColor: "#202631" },
  addButton: {
    minWidth: 62,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: "#2563eb",
  },
  addButtonText: { color: "#fff", fontWeight: "800" },
  valueRow: { minHeight: 42, flexDirection: "row", alignItems: "center", gap: 6 },
  valueText: { flex: 1, minWidth: 0, color: "#1e293b" },
  orderButton: {
    width: 36,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 7,
    backgroundColor: "#e2e8f0",
  },
  orderButtonDark: { backgroundColor: "#303846" },
  orderButtonText: { color: "#334155", fontSize: 18, fontWeight: "700" },
  deleteButton: { minHeight: 34, justifyContent: "center", paddingHorizontal: 8 },
  deleteText: { color: "#dc2626", fontSize: 13 },
  dangerTextDark: { color: FEEDBACK_COLORS.dark.danger },
  disabled: { opacity: 0.35 },
  pressed: { opacity: 0.65 },
  empty: { paddingVertical: 6, color: LIGHT_MODE_CONTRAST_COLORS.secondaryText, fontSize: 13 },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
});
