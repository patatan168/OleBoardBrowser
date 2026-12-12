/** 保存データを変えず、本番の板・スレッド一覧を4000件で実機検証する。 */
import { useMemo, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import { HomeBoardLists } from "@/components/home/HomeBoardLists";
import { DisplayProtectionModal } from "@/components/settings/DisplayProtectionModal";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { createBoardListItems, filterBoardListItems } from "@/functions/board/boardListItems";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { Thread } from "@/functions/thread/fetchThreads";
import type { ThreadSortMode } from "@/functions/thread/threadListPreferences";

const TEST_BOARD = { name: "一覧検証板", url: "https://example.invalid/list-test/" };
const EMPTY_MAP = new Map();
const EMPTY_SET = new Set<string>();
const NOOP = () => {};
const TITLES = [
  "週末の過ごし方について、近所で見つけたお店や散歩の話を聞かせてください",
  "普段使っている道具の手入れと長く使うための工夫について話すスレッド",
  "今日の出来事を少しずつ書き残す場所。料理、買い物、旅行、読書などの話題を気軽にどうぞ。長いタイトルが複数行に折り返す場合も確認します",
  "最近読んだ本の感想を話す",
] as const;

/** 通常の本文行・検索・並べ替えを使い、取得や履歴保存なしで負荷条件を再現する。 */
export function HomeListScrollTestPanel({ settings }: { settings: InteractionSettings }) {
  const { palette } = useAppTheme();
  const [kind, setKind] = useState<"boards" | "threads" | null>(null);
  const [protectedScreen, setProtectedScreen] = useState(false);
  const [query, setQuery] = useState("");
  const [action, setAction] = useState("");
  const [sortMode, setSortMode] = useState<ThreadSortMode>("default");
  const [sortDirection, setSortDirection] = useState<"ascending" | "descending">("descending");
  const categories = useMemo(
    () =>
      kind === "boards"
        ? Array.from({ length: 100 }, (_, category) => ({
            name: `検証カテゴリ ${category + 1}`,
            boards: Array.from({ length: 40 }, (_, row) => {
              const index = category * 40 + row + 1;
              return {
                name: `検証板 ${index}：${index % 2 ? "日常の話題" : "趣味と暮らし"}`,
                url: `${TEST_BOARD.url}${index}/`,
              };
            }),
          }))
        : [],
    [kind],
  );
  const threads = useMemo<Thread[]>(
    () =>
      kind === "threads"
        ? Array.from({ length: 4000 }, (_, index) => ({
            key: String(1800000000 + index),
            title: `検証スレッド ${index + 1}：${TITLES[index % TITLES.length]}`,
            responseCount: (index * 37) % 1000,
            url: `${TEST_BOARD.url}thread/${index + 1}/`,
          }))
        : [],
    [kind],
  );
  const boardItems = useMemo(() => createBoardListItems(categories), [categories]);
  const visibleBoardItems = useMemo(
    () => (query ? filterBoardListItems(boardItems, (name) => name.includes(query)) : boardItems),
    [boardItems, query],
  );
  const visibleThreads = useMemo(() => {
    const result = threads.filter((thread) => thread.title.includes(query));
    if (sortMode !== "default") result.sort((a, b) => Number(b.key) - Number(a.key));
    return sortDirection === "ascending" ? result.reverse() : result;
  }, [threads, query, sortMode, sortDirection]);
  /** 一時画面の条件だけ初期化し、利用者の保存設定には触れない。 */
  function open(next: "boards" | "threads") {
    setQuery("");
    setAction("");
    setSortMode("default");
    setSortDirection("descending");
    setKind(next);
  }
  return (
    <>
      <View style={styles.controls}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="板4000件の高速スクロール検証"
          onPress={() => open("boards")}
        >
          <Text style={{ color: palette.link }}>板4000件の高速スクロール検証</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="スレッド4000件の高速スクロール検証"
          onPress={() => open("threads")}
        >
          <Text style={{ color: palette.link }}>スレッド4000件の高速スクロール検証</Text>
        </Pressable>
      </View>
      <Modal visible={kind !== null} animationType="none" hardwareAccelerated onRequestClose={() => setKind(null)}>
        <GestureHandlerRootView style={styles.screen}>
          <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
            <Text style={{ color: palette.text }}>ホーム一覧検証：{kind === "boards" ? "板" : "スレッド"}4000件</Text>
            <TextInput
              accessibilityLabel="一覧検証の検索"
              value={query}
              onChangeText={setQuery}
              placeholder="一覧内を検索"
              placeholderTextColor={palette.secondaryText}
              style={[styles.search, { color: palette.text }]}
            />
            <HomeBoardLists
              activeSource={{ id: "list-test" }}
              board={kind === "threads" ? TEST_BOARD : null}
              boardListView="source"
              favoriteBoards={[]}
              filteredBoardItems={visibleBoardItems}
              filteredFavoriteBoards={[]}
              filteredThreads={visibleThreads}
              interactionSettings={settings}
              loading={false}
              query={query}
              refreshing={false}
              searchOrMode={false}
              threadHistoryByUrl={EMPTY_MAP}
              backgroundDatTargetThreadUrls={EMPTY_SET}
              threadMomentumNow={1800000000000}
              threadSortDirection={sortDirection}
              threadSortMode={sortMode}
              visitedBoardKeys={EMPTY_SET}
              onOpenBoard={(board) => setAction(`タップ：${board.name}`)}
              onOpenBoardAction={(board) => setAction(`長押し：${board.name}`)}
              onOpenThread={(thread) => setAction(`タップ：${thread.title}`)}
              onOpenThreadAction={(thread) => setAction(`長押し：${thread.title}`)}
              onRefreshBoards={NOOP}
              onRefreshThreads={NOOP}
              onToggleThreadSortDirection={() =>
                setSortDirection((current) => (current === "ascending" ? "descending" : "ascending"))
              }
              onUpdateThreadSortMode={setSortMode}
            />
            {action ? <Text style={{ color: palette.text }}>{action}</Text> : null}
            <View style={styles.controls}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="ホーム一覧検証を閉じる"
                onPress={() => setKind(null)}
              >
                <Text style={{ color: palette.link }}>閉じる</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="検証待機画面を開く"
                onPress={() => setProtectedScreen(true)}
              >
                <Text style={{ color: palette.link }}>検証待機画面</Text>
              </Pressable>
            </View>
          </SafeAreaView>
          <DisplayProtectionModal visible={protectedScreen} onClose={() => setProtectedScreen(false)} />
        </GestureHandlerRootView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  controls: { flexDirection: "row", gap: 16, padding: 12, flexWrap: "wrap" },
  search: { height: 42, paddingHorizontal: 12 },
});
