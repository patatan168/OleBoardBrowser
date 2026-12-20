/** 板内レス検索の入力とスレッド単位の検索結果を表示する。 */
import { useMemo } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import {
  FavoriteResponseSearchList,
  SearchBookmarkButton,
  SearchRegexModeToggle,
} from "@/components/common/ResponseSearchControls";
import { SearchHighlightedText } from "@/components/common/SearchHighlightedText";
import { SearchOrModeToggle } from "@/components/common/SearchOrMode";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { DonguriBadge } from "@/components/thread/DonguriBadge";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import { INPUT_PLACEHOLDER_COLOR, LINK_COLORS } from "@/constants/theme";
import { getSearchHighlightPalette, type ResponseHighlightColor } from "@/functions/settings/interactionSettings";
import type { BoardResponseSearchField, BoardResponseSearchResult } from "@/functions/thread/boardResponseSearch";
import type { Thread } from "@/functions/thread/fetchThreads";
import { useBoardFavoriteSearches } from "./useBoardFavoriteSearches";
import { useBoardResponseSearch } from "./useBoardResponseSearch";

type Props = {
  visible: boolean;
  boardUrl: string;
  boardName: string;
  threads: readonly Thread[];
  searchHighlightColor: ResponseHighlightColor;
  onClose: () => void;
  onOpenResult: (
    result: BoardResponseSearchResult,
    highlightQuery: string,
    highlightOrMode: boolean,
    highlightRegexMode: boolean,
  ) => void;
};

type ResultSection = {
  thread: Thread;
  data: BoardResponseSearchResult[];
};

const FIELD_OPTIONS: readonly { value: BoardResponseSearchField; label: string }[] = [
  { value: "all", label: "すべて" },
  { value: "body", label: "本文" },
  { value: "name", label: "名前" },
  { value: "id", label: "ID" },
  { value: "wacchoi", label: "ワッチョイ" },
];

/** 板の現行・保存済みスレッドを横断し、該当レスを開ける検索画面。 */
export function BoardResponseSearchModal({
  visible,
  boardUrl,
  boardName,
  threads,
  searchHighlightColor,
  onClose,
  onOpenResult,
}: Props) {
  const { isDark } = useAppTheme();
  const {
    query,
    setQuery,
    field,
    setField,
    searchOrMode,
    searchRegexMode,
    searchRegexError,
    searchDisabled,
    resultSnapshot,
    showingPreviousResults,
    searching,
    searched,
    progress,
    runMatchCount,
    message,
    startSearch,
    cancelSearch,
    discardSearch,
    changeSearchOrMode,
    changeSearchRegexMode,
    applyFavoriteSearch,
  } = useBoardResponseSearch(visible, boardUrl, threads);
  const markerColor = getSearchHighlightPalette(searchHighlightColor, isDark ? "dark" : "light").backgroundColor;
  const {
    favoriteSearches,
    favoriteSearchDisabled,
    favoriteSearchSaving,
    favoriteSearchError,
    searchBookmarked,
    toggleFavoriteSearch,
  } = useBoardFavoriteSearches({
    visible,
    boardUrl,
    boardName,
    query,
    orMode: searchOrMode,
    regexMode: searchRegexMode,
    invalidQuery: searchRegexError !== null,
  });
  const resultSections = useMemo(() => {
    const sectionsByThreadUrl = new Map<string, ResultSection>();
    const sections: ResultSection[] = [];
    for (const result of resultSnapshot.items) {
      const existingSection = sectionsByThreadUrl.get(result.thread.url);
      if (existingSection) {
        existingSection.data.push(result);
        continue;
      }
      const section = { thread: result.thread, data: [result] };
      sectionsByThreadUrl.set(result.thread.url, section);
      sections.push(section);
    }
    return sections;
  }, [resultSnapshot.items]);

  /** 実行中の走査を無効化し、検索画面を閉じる。 */
  const handleClose = () => {
    discardSearch();
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <OuterThemedSafeAreaView style={[styles.container, isDark && styles.containerDark]}>
        <View style={[styles.header, isDark && styles.headerDark]}>
          <Pressable
            accessibilityLabel="板内レス検索を閉じる"
            accessibilityRole="button"
            onPress={handleClose}
            style={styles.closeButton}
          >
            <Text allowFontScaling={false} style={[styles.closeIcon, isDark && styles.linkDark]}>
              ‹
            </Text>
          </Pressable>
          <View style={styles.headerCopy}>
            <Text numberOfLines={1} style={[styles.title, isDark && styles.textDark]}>
              板内レス検索
            </Text>
            <Text numberOfLines={1} style={[styles.boardName, isDark && styles.secondaryTextDark]}>
              {boardName}
            </Text>
          </View>
          <View style={styles.headerSpacer} />
        </View>

        <View style={[styles.searchPanel, isDark && styles.searchPanelDark]}>
          <View style={styles.inputRow}>
            <TextInput
              autoCapitalize="none"
              autoCorrect={false}
              editable={!searching}
              onChangeText={setQuery}
              onSubmitEditing={() => void startSearch()}
              placeholder={searchRegexMode ? "正規表現を入力" : "本文、ID、ワッチョイなど"}
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              returnKeyType="search"
              value={query}
              style={[styles.input, isDark && styles.inputDark]}
            />
            <SearchOrModeToggle
              enabled={searchOrMode}
              disabled={searching || searchRegexMode}
              onChange={changeSearchOrMode}
            />
            <SearchRegexModeToggle enabled={searchRegexMode} disabled={searching} onChange={changeSearchRegexMode} />
            <SearchBookmarkButton
              active={searchBookmarked}
              disabled={favoriteSearchDisabled}
              saving={favoriteSearchSaving}
              onPress={() => void toggleFavoriteSearch()}
            />
          </View>
          <FavoriteResponseSearchList
            favorites={favoriteSearches}
            disabled={searching}
            onSelect={applyFavoriteSearch}
          />
          <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}>
            <View style={styles.fields}>
              {FIELD_OPTIONS.map((option) => {
                const selected = field === option.value;
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    disabled={searching}
                    key={option.value}
                    onPress={() => setField(option.value)}
                    style={[styles.fieldButton, isDark && styles.fieldButtonDark, selected && styles.fieldButtonActive]}
                  >
                    <Text style={[styles.fieldText, isDark && styles.textDark, selected && styles.fieldTextActive]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>
          <Text style={[styles.hint, isDark && styles.secondaryTextDark]}>
            {searchRegexMode
              ? `入力全体を正規表現として、計${threads.length}件のスレッドを検索します。`
              : `保存済みの過去スレッド、計${threads.length}件を検索します。IDは完全一致です。`}
          </Text>
          {searchRegexError ? (
            <Text style={[styles.searchError, isDark && styles.searchErrorDark]}>{searchRegexError}</Text>
          ) : null}
          {favoriteSearchError ? (
            <Text style={[styles.searchError, isDark && styles.searchErrorDark]}>{favoriteSearchError}</Text>
          ) : null}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={searchDisabled}
              onPress={() => void startSearch()}
              style={[styles.searchButton, searchDisabled && styles.disabled]}
            >
              <Text style={styles.searchButtonText}>板内を検索</Text>
            </Pressable>
            {searching ? (
              <Pressable accessibilityRole="button" onPress={cancelSearch} style={styles.cancelButton}>
                <Text style={[styles.cancelText, isDark && styles.linkDark]}>中止</Text>
              </Pressable>
            ) : null}
          </View>
          {searching && progress ? (
            <View style={styles.progressRow}>
              <ActivityIndicator size="small" />
              <Text style={[styles.progressText, isDark && styles.secondaryTextDark]}>
                {progress.completedThreadCount}/{progress.totalThreadCount}スレッド
              </Text>
              <Text style={[styles.progressText, isDark && styles.secondaryTextDark]}>一致 {runMatchCount}件</Text>
            </View>
          ) : null}
          {message ? <Text style={[styles.message, isDark && styles.messageDark]}>{message}</Text> : null}
        </View>

        <View style={styles.resultListContainer}>
          <SectionList
            sections={resultSections}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(item) => `${item.thread.url}:${item.response.index}`}
            ListEmptyComponent={
              !searching && searched && !showingPreviousResults ? (
                <Text style={[styles.empty, isDark && styles.secondaryTextDark]}>一致するレスはありません</Text>
              ) : undefined
            }
            renderSectionHeader={({ section }) => (
              <View style={[styles.sectionHeader, isDark && styles.sectionHeaderDark]}>
                <Text
                  accessibilityRole="header"
                  numberOfLines={2}
                  style={[styles.sectionTitle, isDark && styles.textDark]}
                >
                  {section.thread.title}
                </Text>
                <Text style={[styles.sectionCount, isDark && styles.secondaryTextDark]}>{section.data.length}件</Text>
              </View>
            )}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.thread.title}のレス${item.response.index}を開く`}
                accessibilityState={{ disabled: showingPreviousResults }}
                disabled={showingPreviousResults}
                onPress={() =>
                  onOpenResult(item, resultSnapshot.highlightQuery, resultSnapshot.orMode, resultSnapshot.regexMode)
                }
                style={({ pressed }) => [
                  styles.result,
                  isDark && styles.resultDark,
                  showingPreviousResults && styles.previousResult,
                  pressed && styles.resultPressed,
                  isDark && pressed && styles.resultPressedDark,
                ]}
              >
                <Text numberOfLines={2} style={[styles.meta, isDark && styles.secondaryTextDark]}>
                  {item.response.index}{" "}
                  <SearchHighlightedText
                    text={item.response.name || "名無しさん"}
                    query={resultSnapshot.highlightQuery}
                    backgroundColor={markerColor}
                    orMode={resultSnapshot.orMode}
                    regexMode={resultSnapshot.regexMode}
                  />
                  {item.response.donguri ? (
                    <>
                      {" "}
                      <DonguriBadge
                        value={item.response.donguri}
                        isDark={isDark}
                        query={resultSnapshot.highlightQuery}
                        backgroundColor={markerColor}
                        orMode={resultSnapshot.orMode}
                        regexMode={resultSnapshot.regexMode}
                      />
                    </>
                  ) : null}
                  {item.response.wacchoi ? (
                    <>
                      {" ("}
                      <SearchHighlightedText
                        text={item.response.wacchoi}
                        query={resultSnapshot.highlightQuery}
                        backgroundColor={markerColor}
                        orMode={resultSnapshot.orMode}
                        regexMode={resultSnapshot.regexMode}
                      />
                      {")"}
                    </>
                  ) : null}{" "}
                  {item.response.secondaryId ? (
                    <>
                      {"ID:"}
                      <SearchHighlightedText
                        text={item.response.secondaryId}
                        query={resultSnapshot.highlightQuery}
                        backgroundColor={markerColor}
                        orMode={resultSnapshot.orMode}
                        regexMode={resultSnapshot.regexMode}
                      />{" "}
                    </>
                  ) : null}
                  {item.response.date}
                  {item.response.id ? (
                    <>
                      {" ID:"}
                      <SearchHighlightedText
                        text={item.response.id}
                        query={resultSnapshot.highlightQuery}
                        backgroundColor={markerColor}
                        orMode={resultSnapshot.orMode}
                        regexMode={resultSnapshot.regexMode}
                      />
                    </>
                  ) : null}
                </Text>
                <Text numberOfLines={4} style={[styles.body, isDark && styles.textDark]}>
                  <SearchHighlightedText
                    text={item.response.body}
                    query={resultSnapshot.highlightQuery}
                    backgroundColor={markerColor}
                    orMode={resultSnapshot.orMode}
                    regexMode={resultSnapshot.regexMode}
                  />
                </Text>
              </Pressable>
            )}
            stickySectionHeadersEnabled={false}
            style={styles.resultsList}
          />
          {showingPreviousResults ? (
            <View pointerEvents="none" style={[styles.previousResultsBadge, isDark && styles.previousResultsBadgeDark]}>
              <Text style={[styles.previousResultsText, isDark && styles.textDark]}>
                {searching
                  ? "前回の検索結果（検索完了まで操作できません）"
                  : "前回の検索結果（現在の条件で検索してください）"}
              </Text>
            </View>
          ) : null}
        </View>
      </OuterThemedSafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  containerDark: { backgroundColor: "#0b0f16" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  linkDark: { color: LINK_COLORS.dark },
  header: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
    backgroundColor: "#fff",
  },
  headerDark: { borderBottomColor: "#303846", backgroundColor: "#151a23" },
  closeButton: { width: 64, minHeight: 48, alignItems: "center", justifyContent: "center" },
  closeIcon: { color: LINK_COLORS.light, fontSize: 34, lineHeight: 38 },
  headerCopy: { flex: 1, minWidth: 0, alignItems: "center" },
  title: { color: "#0f172a", fontSize: 19, fontWeight: "700" },
  boardName: { marginTop: 2, color: "#64748b", fontSize: 11 },
  headerSpacer: { width: 64 },
  searchPanel: { gap: 10, padding: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: "#cbd5e1" },
  searchPanelDark: { borderBottomColor: "#303846", backgroundColor: "#151a23" },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  input: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    color: "#0f172a",
    backgroundColor: "#e2e8f0",
  },
  inputDark: { color: "#f1f5f9", backgroundColor: "#252c38" },
  fields: { flexDirection: "row", gap: 7 },
  fieldButton: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 16, backgroundColor: "#e2e8f0" },
  fieldButtonDark: { backgroundColor: "#252c38" },
  fieldButtonActive: { backgroundColor: "#2563eb" },
  fieldText: { color: "#475569", fontSize: 12, fontWeight: "700" },
  fieldTextActive: { color: "#fff" },
  hint: { color: "#64748b", fontSize: 11, lineHeight: 16 },
  searchError: { color: "#b91c1c", fontSize: 11 },
  searchErrorDark: { color: FEEDBACK_COLORS.dark.error },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
  searchButton: {
    minHeight: 42,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 9,
    backgroundColor: "#2563eb",
  },
  searchButtonText: { color: "#fff", fontWeight: "700" },
  disabled: { opacity: 0.45 },
  cancelButton: { minWidth: 72, minHeight: 42, alignItems: "center", justifyContent: "center" },
  cancelText: { color: LINK_COLORS.light, fontWeight: "700" },
  progressRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  progressText: { color: "#64748b", fontSize: 12 },
  message: { color: "#92400e", fontSize: 12 },
  messageDark: { color: "#fbbf24" },
  resultListContainer: { flex: 1, minHeight: 0, position: "relative" },
  resultsList: { flex: 1 },
  previousResultsBadge: {
    position: "absolute",
    top: 8,
    right: 12,
    zIndex: 2,
    maxWidth: "86%",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: "#dbeafe",
  },
  previousResultsBadgeDark: { backgroundColor: "#1e3a5f" },
  previousResultsText: { color: "#1e3a8a", fontSize: 11, fontWeight: "700" },
  empty: { marginTop: 48, textAlign: "center", color: "#64748b" },
  sectionHeader: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
    backgroundColor: "#e2e8f0",
  },
  sectionHeaderDark: { borderBottomColor: "#303846", backgroundColor: "#252c38" },
  sectionTitle: { flex: 1, minWidth: 0, color: "#0f172a", fontSize: 13, fontWeight: "700", lineHeight: 18 },
  sectionCount: { color: "#64748b", fontSize: 11, fontWeight: "700" },
  result: {
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
    backgroundColor: "#fff",
  },
  resultDark: { borderBottomColor: "#303846", backgroundColor: "#151a23" },
  previousResult: { opacity: 0.68 },
  resultPressed: { backgroundColor: "#e2e8f0" },
  resultPressedDark: { backgroundColor: "#252c38" },
  meta: { color: "#64748b", fontSize: 11, lineHeight: 16 },
  body: { color: "#111827", fontSize: 14, lineHeight: 20 },
});
