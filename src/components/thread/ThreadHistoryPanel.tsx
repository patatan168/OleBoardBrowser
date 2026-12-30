/** 閲覧履歴と新着レス数を表示し、選択した履歴を削除する。 */
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { PhraseTitle } from "@/components/common/PhraseTitle";
import { IgnoreHistorySwipeContext, WEB_HISTORY_SWIPE_SCROLL_STYLE } from "@/components/navigation/useHistorySwipe";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { resolveThemeStateSurfaceColor, withColorOpacity } from "@/functions/settings/themeSettings";
import type { ThreadHistoryEntry } from "@/functions/thread/threadCache";
import {
  FAVORITE_COLORS,
  FAVORITE_LEVELS,
  type FavoriteLevel,
  getThreadFavorite,
} from "@/functions/thread/threadFavorites";
import { groupThreadHistoryByOpenedAt } from "@/functions/thread/threadHistoryGrouping";
import { getThreadListHistoryState } from "@/functions/thread/threadListHistory";
import { ThreadHistoryDeleteConfirmation } from "./ThreadHistoryDeleteConfirmation";

type Props = {
  ratings: ReadonlyMap<string, FavoriteLevel>;
  favoriteOrder: boolean;
  entries: readonly ThreadHistoryEntry[];
  latestResponseCounts: ReadonlyMap<string, number>;
  onOpenThread: (entry: ThreadHistoryEntry) => void;
  onLongPressThread: (entry: ThreadHistoryEntry) => void;
  selectionMode: boolean;
  selectedUrls: ReadonlySet<string>;
  onToggleSelection: (url: string) => void;
  onToggleSelectAll: () => void;
  onCancelSelection: () => void;
  onDeleteSelected: (urls: readonly string[]) => Promise<void>;
  onRefresh: () => Promise<number>;
};

type ThreadHistoryListItem =
  { type: "section"; key: string; title: string } | { type: "entry"; key: string; entry: ThreadHistoryEntry };

/** 通常の板一覧と同じ、背景画像上での押下状態色。 */
const PRESSED_ROW_SURFACE_COLORS = { light: "#e2e8f0", dark: "#252c38" } as const;

/** Androidのhairline border合成を避け、一覧セル下端へ均一な区切り線を重ねる。 */
function HistoryBottomSeparator({ color }: { color: string }) {
  return <View pointerEvents="none" style={[styles.bottomSeparator, { backgroundColor: color }]} />;
}

/**
 * ホームの共通表示領域へ閲覧履歴を表示する。
 * @param props 履歴一覧、スレッド操作、複数選択削除、更新処理。
 * @returns 固有ヘッダーを持たない閲覧履歴パネル。
 */
export function ThreadHistoryPanel({
  entries,
  ratings,
  favoriteOrder,
  latestResponseCounts,
  onOpenThread,
  onLongPressThread,
  selectionMode,
  selectedUrls,
  onToggleSelection,
  onToggleSelectAll,
  onCancelSelection,
  onDeleteSelected,
  onRefresh,
}: Props) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const historySwipeEnabled = Boolean(useContext(IgnoreHistorySwipeContext));
  const applySurfaceTheme = customColorsEnabled || backgroundImageVisible;
  const separatorColor = isDark ? "#303846" : "#cbd5e1";
  const longPressedUrlRef = useRef<string | null>(null);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deletingHistory, setDeletingHistory] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [groupingNow, setGroupingNow] = useState(Date.now);
  const sections = useMemo(() => {
    if (!favoriteOrder) return groupThreadHistoryByOpenedAt(entries, groupingNow);
    const groups = [0, ...FAVORITE_LEVELS].map((level) => ({
      key: `rating-${level}`,
      title: level ? "★".repeat(level) : "未登録",
      data: [] as ThreadHistoryEntry[],
    }));
    for (const entry of [...entries].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)) {
      groups[getThreadFavorite(ratings, entry.url)].data.push(entry);
    }
    return groups.reverse().filter((group) => group.data.length);
  }, [entries, favoriteOrder, groupingNow, ratings]);
  const listItems = useMemo<ThreadHistoryListItem[]>(
    () =>
      sections.flatMap((section) => [
        { type: "section", key: `section:${section.key}`, title: section.title },
        ...section.data.map((entry) => ({ type: "entry" as const, key: `entry:${entry.url}`, entry })),
      ]),
    [sections],
  );

  useEffect(() => {
    const interval = setInterval(() => setGroupingNow(Date.now()), 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  /** 板ごとの最新レス数を取得し、一部または全体の失敗を一覧内へ通知する。 */
  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshNotice(null);
    try {
      const failedBoardCount = await onRefresh();
      if (failedBoardCount > 0) {
        setRefreshNotice(`一部の板を更新できませんでした（${failedBoardCount}件）`);
      }
    } catch {
      setRefreshNotice("閲覧履歴を更新できませんでした。通信状態を確認してもう一度お試しください。");
    } finally {
      setRefreshing(false);
    }
  };

  /** 確認済みの選択履歴を削除し、失敗時は確認画面内へ通知する。 */
  const handleDeleteSelected = async () => {
    if (deletingHistory || selectedUrls.size === 0) return;
    setDeletingHistory(true);
    setDeleteError(null);
    try {
      await onDeleteSelected([...selectedUrls]);
      setDeleteConfirmVisible(false);
      onCancelSelection();
    } catch {
      setDeleteError("選択した閲覧履歴を削除できませんでした。もう一度お試しください。");
    } finally {
      setDeletingHistory(false);
    }
  };

  const allSelected = entries.length > 0 && entries.every((entry) => selectedUrls.has(entry.url));
  let openedAtFormatter: Intl.DateTimeFormat | undefined;

  /** 表示行間で日時フォーマッターを共有し、次回の描画では端末の現在のタイムゾーンを使う。 */
  const formatOpenedAt = (timestamp: number) => {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return date.toLocaleString("ja-JP");
    openedAtFormatter ??= new Intl.DateTimeFormat("ja-JP", {
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    return openedAtFormatter.format(date);
  };

  return (
    <View
      style={[
        styles.container,
        isDark && styles.containerDark,
        applySurfaceTheme && { backgroundColor: backgroundImageVisible ? "transparent" : palette.background },
      ]}
    >
      {refreshNotice ? (
        <Text style={[styles.refreshNotice, isDark && styles.refreshNoticeDark]}>{refreshNotice}</Text>
      ) : null}
      {selectionMode ? (
        <View
          style={[
            styles.selectionToolbar,
            isDark && styles.selectionToolbarDark,
            applySurfaceTheme && { backgroundColor: palette.surface },
          ]}
        >
          <Text
            style={[styles.selectionCount, isDark && styles.textDark, customColorsEnabled && { color: palette.text }]}
          >
            {selectedUrls.size}件選択
          </Text>
          <View style={styles.selectionActions}>
            <Pressable
              accessibilityRole="button"
              onPress={onToggleSelectAll}
              style={({ pressed }) => [styles.selectionButton, pressed && styles.buttonPressed]}
            >
              <Text
                style={[
                  styles.selectionButtonText,
                  isDark && styles.selectionButtonTextDark,
                  customColorsEnabled && { color: palette.link },
                ]}
              >
                {allSelected ? "全選択解除" : "全選択"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityLabel={`選択した閲覧履歴${selectedUrls.size}件を削除`}
              accessibilityRole="button"
              disabled={selectedUrls.size === 0}
              onPress={() => {
                setDeleteError(null);
                setDeleteConfirmVisible(true);
              }}
              style={({ pressed }) => [
                styles.deleteSelectionButton,
                pressed && styles.deleteButtonPressed,
                selectedUrls.size === 0 && styles.disabled,
              ]}
            >
              <Text style={styles.deleteButtonText}>削除{selectedUrls.size > 0 ? ` (${selectedUrls.size})` : ""}</Text>
            </Pressable>
          </View>
          <HistoryBottomSeparator color={separatorColor} />
        </View>
      ) : null}
      <FlatList
        style={styles.list}
        contentContainerStyle={
          Platform.OS === "web" && historySwipeEnabled ? WEB_HISTORY_SWIPE_SCROLL_STYLE : undefined
        }
        data={listItems}
        extraData={{ latestResponseCounts, selectedUrls, selectionMode }}
        keyExtractor={(item) => item.key}
        ListEmptyComponent={
          <Text
            style={[
              styles.empty,
              isDark && styles.secondaryTextDark,
              customColorsEnabled && { color: palette.secondaryText },
            ]}
          >
            閲覧履歴はありません
          </Text>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void handleRefresh()}
            colors={[isDark ? "#93c5fd" : "#2563eb"]}
            progressBackgroundColor={isDark ? "#171c26" : "#ffffff"}
            tintColor={isDark ? "#93c5fd" : "#2563eb"}
          />
        }
        renderItem={({ item: listItem }) => {
          if (listItem.type === "section") {
            return (
              <View
                style={[
                  styles.sectionHeader,
                  isDark && styles.sectionHeaderDark,
                  applySurfaceTheme && {
                    backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.94 : 1),
                  },
                ]}
              >
                <Text
                  style={[
                    styles.sectionHeaderText,
                    isDark && styles.textDark,
                    customColorsEnabled && { color: palette.text },
                  ]}
                >
                  {listItem.title}
                </Text>
                <HistoryBottomSeparator color={separatorColor} />
              </View>
            );
          }
          const item = listItem.entry;
          const rating = getThreadFavorite(ratings, item.url);
          const selected = selectedUrls.has(item.url);
          const latestResponseCount = latestResponseCounts.get(item.url);
          const newResponseCount =
            latestResponseCount === undefined
              ? 0
              : getThreadListHistoryState(latestResponseCount, item).newResponseCount;
          return (
            <Pressable
              accessibilityRole={selectionMode ? "checkbox" : "button"}
              accessibilityState={selectionMode ? { checked: selected } : undefined}
              accessibilityLabel={
                selectionMode
                  ? `${item.title}を${selected ? "選択解除" : "選択"}`
                  : `${item.title}${rating ? `、お気に入り 星${rating}` : ""}${newResponseCount > 0 ? `、新着 ${newResponseCount}件` : ""}を開く。長押しで操作メニューを表示`
              }
              delayLongPress={500}
              onLongPress={() => {
                if (selectionMode) return;
                longPressedUrlRef.current = item.url;
                onLongPressThread(item);
              }}
              onPress={() => {
                if (selectionMode) {
                  onToggleSelection(item.url);
                  return;
                }
                if (longPressedUrlRef.current === item.url) {
                  longPressedUrlRef.current = null;
                  return;
                }
                onOpenThread(item);
              }}
              onPressOut={() => {
                setTimeout(() => {
                  if (longPressedUrlRef.current === item.url) longPressedUrlRef.current = null;
                }, 0);
              }}
              style={({ pressed }) => [
                styles.row,
                isDark && styles.surfaceDark,
                applySurfaceTheme && {
                  backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.84 : 1),
                },
                pressed && styles.pressed,
                isDark && pressed && styles.pressedDark,
                backgroundImageVisible &&
                  pressed && {
                    backgroundColor: resolveThemeStateSurfaceColor(
                      PRESSED_ROW_SURFACE_COLORS[isDark ? "dark" : "light"],
                      backgroundImageVisible,
                    ),
                  },
              ]}
            >
              {rating ? (
                <View pointerEvents="none" style={[styles.marker, { backgroundColor: FAVORITE_COLORS[rating] }]} />
              ) : null}
              <View style={styles.rowContent}>
                <PhraseTitle
                  isThreadTitle
                  numberOfLines={2}
                  style={[
                    styles.threadTitle,
                    isDark && styles.textDark,
                    customColorsEnabled && { color: palette.text },
                  ]}
                >
                  {item.title}
                </PhraseTitle>
                <View style={styles.metaRow}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.meta,
                      isDark && styles.secondaryTextDark,
                      customColorsEnabled && { color: palette.secondaryText },
                    ]}
                  >
                    {item.responseCount} レス
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.meta,
                      isDark && styles.secondaryTextDark,
                      customColorsEnabled && { color: palette.secondaryText },
                    ]}
                  >
                    {formatOpenedAt(item.lastOpenedAt)}
                  </Text>
                  {newResponseCount > 0 ? (
                    <Text numberOfLines={1} style={[styles.newResponseBadge, isDark && styles.newResponseBadgeDark]}>
                      新着 +{newResponseCount}
                    </Text>
                  ) : null}
                  {item.hasCache ? (
                    <Text numberOfLines={1} style={styles.cacheBadge}>
                      キャッシュあり
                    </Text>
                  ) : null}
                </View>
              </View>
              <View style={styles.rowAction}>
                {selectionMode ? (
                  <View style={[styles.checkbox, selected && styles.checkboxSelected]}>
                    {selected ? <Text style={styles.checkboxMark}>✓</Text> : null}
                  </View>
                ) : (
                  <Text style={styles.chevron}>›</Text>
                )}
              </View>
              <HistoryBottomSeparator color={separatorColor} />
            </Pressable>
          );
        }}
      />
      {deleteConfirmVisible ? (
        <ThreadHistoryDeleteConfirmation
          selectedCount={selectedUrls.size}
          busy={deletingHistory}
          error={deleteError}
          onCancel={() => {
            setDeleteConfirmVisible(false);
            setDeleteError(null);
          }}
          onConfirm={() => void handleDeleteSelected()}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  list: { flex: 1 },
  containerDark: { backgroundColor: "#0b0f16" },
  surfaceDark: { backgroundColor: "#171c26" },
  textDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  buttonPressed: { opacity: 0.65 },
  selectionToolbar: {
    position: "relative",
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: "#fff",
  },
  selectionToolbarDark: { backgroundColor: "#171c26" },
  selectionCount: { flex: 1, color: "#0f172a", fontSize: 13, fontWeight: "700" },
  selectionActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  selectionButton: { minHeight: 36, justifyContent: "center", paddingHorizontal: 8, borderRadius: 8 },
  selectionButtonText: { color: "#2563eb", fontSize: 13, fontWeight: "700" },
  selectionButtonTextDark: { color: "#93c5fd" },
  deleteSelectionButton: {
    minHeight: 36,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: "#dc2626",
  },
  refreshNotice: { paddingHorizontal: 16, paddingBottom: 8, color: "#b45309", fontSize: 12, fontWeight: "600" },
  refreshNoticeDark: { color: "#fbbf24" },
  empty: { marginTop: 48, textAlign: "center", color: "#64748b" },
  sectionHeader: {
    position: "relative",
    minHeight: 34,
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 7,
    backgroundColor: "#f1f5f9",
  },
  sectionHeaderDark: { backgroundColor: "#11161f" },
  sectionHeaderText: { color: "#334155", fontSize: 13, fontWeight: "800" },
  row: {
    position: "relative",
    minHeight: 70,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: "#fff",
  },
  bottomSeparator: {
    position: "absolute",
    zIndex: 1,
    right: 0,
    bottom: 0,
    left: 0,
    height: StyleSheet.hairlineWidth,
  },
  pressed: { backgroundColor: "#e2e8f0" },
  pressedDark: { backgroundColor: "#252c38" },
  marker: { position: "absolute", left: 0, top: 0, bottom: 0, width: 4 },
  rowContent: { flex: 1, minWidth: 0, gap: 1 },
  checkbox: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#94a3b8",
    borderRadius: 12,
  },
  checkboxSelected: { borderColor: "#2563eb", backgroundColor: "#2563eb" },
  checkboxMark: { color: "#fff", fontSize: 15, lineHeight: 17, fontWeight: "800" },
  threadTitle: { color: "#0f172a", fontSize: 15, fontWeight: "600" },
  // 補足情報とバッジは一行に収め、バッジがない場合も同じ行高を保つ。
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  meta: { flexShrink: 1, minWidth: 0, paddingVertical: 2, color: "#64748b", fontSize: 11, lineHeight: 16 },
  rowAction: { width: 24, alignItems: "center", justifyContent: "center" },
  cacheBadge: {
    flexShrink: 1,
    minWidth: 0,
    lineHeight: 16,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 9,
    color: "#1d4ed8",
    fontSize: 10,
    fontWeight: "700",
    backgroundColor: "#dbeafe",
  },
  newResponseBadge: {
    flexShrink: 1,
    minWidth: 0,
    lineHeight: 16,
    paddingHorizontal: 7,
    paddingVertical: 2,
    overflow: "hidden",
    borderRadius: 9,
    color: "#9a3412",
    fontSize: 10,
    fontWeight: "800",
    backgroundColor: "#ffedd5",
  },
  newResponseBadgeDark: { color: "#e5b58d", backgroundColor: "#3b2719" },
  chevron: { color: LIGHT_MODE_CONTRAST_COLORS.mutedIcon, fontSize: 24 },
  deleteButtonPressed: { backgroundColor: "#b91c1c" },
  deleteButtonText: { color: "#fff", fontWeight: "700" },
  disabled: { opacity: 0.55 },
});
