/** ホームの板・スレッド一覧と、可変高の一覧行を描画する。 */
import { memo, useCallback, useMemo, useRef } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  Text,
  type TextStyle,
  View,
  type ViewStyle,
} from "react-native";
import { renderSearchHighlightedText } from "@/components/common/SearchHighlightedText";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import {
  type BoardListNavigation,
  type HomeListPosition,
  HomeVirtualizedList,
} from "@/components/home/BoardVirtualizedList";
import { useAppTheme, useAppThemeSurfaceSettings } from "@/components/theme/AppThemeProvider";
import type { NativeHomePreviewRow } from "@/components/thread/nativeTextPreview";
import { LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { FEEDBACK_COLORS } from "@/constants/feedbackColors";
import type { BoardListItem } from "@/functions/board/boardListItems";
import { estimateThreadListRowHeight, THREAD_LIST_ROW_LAYOUT } from "@/functions/board/boardVirtualizedList";
import { getFavoriteBoardKey } from "@/functions/board/favoriteBoards";
import type { Board } from "@/functions/board/fetchBoards";
import { prepareNativeThreadHeights } from "@/functions/board/prepareNativeThreadHeights";
import { getSearchHighlightPalette, type InteractionSettings } from "@/functions/settings/interactionSettings";
import {
  resolveThemeStateSurfaceColor,
  VISITED_SURFACE_COLORS,
  withColorOpacity,
} from "@/functions/settings/themeSettings";
import type { Thread } from "@/functions/thread/fetchThreads";
import type { ThreadHistoryEntry } from "@/functions/thread/threadCache";
import { FAVORITE_COLORS, type FavoriteLevel, getThreadFavorite } from "@/functions/thread/threadFavorites";
import { getThreadListHistoryState } from "@/functions/thread/threadListHistory";
import type { ThreadSortMode } from "@/functions/thread/threadListPreferences";
import { formatThreadMomentum, getThreadMomentum } from "@/functions/thread/threadMomentum";

/** 背景画像時にも意味を残す、一覧行のライト・ダーク別状態色。 */
const BACKGROUND_DAT_ROW_SURFACE_COLORS = { light: "#f0fdf4", dark: "#102a20" } as const;
const PRESSED_ROW_SURFACE_COLORS = { light: "#e2e8f0", dark: "#252c38" } as const;

/** 多数の一覧行で共有し、行ごとのテーマ購読と色合成を避ける解決済みスタイル。 */
type HomeRowTheme = Readonly<{
  isDark: boolean;
  surfaceStyle?: ViewStyle;
  visitedSurfaceStyle?: ViewStyle;
  backgroundDatTargetSurfaceStyle?: ViewStyle;
  pressedSurfaceStyle?: ViewStyle;
  primaryTextStyle?: TextStyle;
  secondaryTextStyle?: TextStyle;
  searchHighlightColor: string;
}>;

const EMPTY_RATINGS: ReadonlyMap<string, FavoriteLevel> = new Map();

type Props = {
  activeSource: { id: string } | null;
  board: Board | null;
  boardListView: "source" | "favorites";
  favoriteBoards: readonly Board[];
  filteredBoardItems: readonly BoardListItem[];
  categoryNavigationRef?: React.RefObject<BoardListNavigation | null>;
  filteredFavoriteBoards: readonly Board[];
  filteredThreads: readonly Thread[];
  interactionSettings: InteractionSettings;
  loading: boolean;
  query: string;
  refreshing: boolean;
  searchOrMode: boolean;
  ratings?: ReadonlyMap<string, FavoriteLevel>;
  threadHistoryByUrl: ReadonlyMap<string, ThreadHistoryEntry>;
  backgroundDatTargetThreadUrls: ReadonlySet<string>;
  threadMomentumNow: number;
  threadSortDirection: "ascending" | "descending";
  threadSortMode: ThreadSortMode;
  visitedBoardKeys: ReadonlySet<string>;
  onOpenBoard: (board: Board) => void;
  onOpenBoardAction: (board: Board) => void;
  onOpenThread: (thread: Thread) => void;
  onOpenThreadAction: (thread: Thread) => void;
  onRefreshBoards: () => void;
  onRefreshThreads: () => void;
  onToggleThreadSortDirection: () => void;
  onUpdateThreadSortMode: (mode: ThreadSortMode) => void;
};

/** 固定高のお気に入り行の推定値を、親の更新で参照を変えずに返す。 */
function estimateFavoriteBoardHeight() {
  return 52;
}

/** カテゴリと板の既存寸法を返し、一覧の高さモデル再生成を抑える。 */
function estimateBoardItemHeight(item: BoardListItem) {
  return item.type === "category" ? 34 : 52;
}

/** レス数の更新では変わらない、事前計測で使う題名を返す。 */
function getThreadHeightIdentity(item: Thread) {
  return item.title;
}

/** 板・お気に入り・スレッドの各一覧を現在のナビゲーション状態に合わせて表示する。 */
export const HomeBoardLists = memo(function HomeBoardLists({
  activeSource,
  board,
  boardListView,
  favoriteBoards,
  filteredBoardItems,
  categoryNavigationRef,
  filteredFavoriteBoards,
  filteredThreads,
  interactionSettings,
  loading,
  query,
  refreshing,
  searchOrMode,
  ratings = EMPTY_RATINGS,
  threadHistoryByUrl,
  backgroundDatTargetThreadUrls,
  threadMomentumNow,
  threadSortDirection,
  threadSortMode,
  visitedBoardKeys,
  onOpenBoard,
  onOpenBoardAction,
  onOpenThread,
  onOpenThreadAction,
  onRefreshBoards,
  onRefreshThreads,
  onToggleThreadSortDirection,
  onUpdateThreadSortMode,
}: Props) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const { visitedSurfaceOpacity } = useAppThemeSurfaceSettings();
  const { scale, fontScale } = useWindowDimensions();
  const androidDensity = Platform.OS === "android" && fontScale === 1 ? scale : undefined;
  const estimateThreadItemHeight = useCallback(
    (item: Thread, width: number) =>
      estimateThreadListRowHeight(item.title, width, StyleSheet.hairlineWidth, androidDensity),
    [androidDensity],
  );
  /** データか行幅が変わった時だけ、表示と同じ文字計測で未観測行を準備する。 */
  const prepareThreadHeights = useCallback(
    (width: number) => prepareNativeThreadHeights(filteredThreads, width),
    [filteredThreads],
  );
  const applySurfaceTheme = customColorsEnabled || backgroundImageVisible;
  const rowTheme = useMemo<HomeRowTheme>(
    () => ({
      isDark,
      surfaceStyle: applySurfaceTheme
        ? { backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.84 : 1) }
        : undefined,
      visitedSurfaceStyle: backgroundImageVisible
        ? {
            backgroundColor: resolveThemeStateSurfaceColor(
              VISITED_SURFACE_COLORS[isDark ? "dark" : "light"],
              true,
              visitedSurfaceOpacity,
            ),
          }
        : undefined,
      backgroundDatTargetSurfaceStyle: backgroundImageVisible
        ? {
            backgroundColor: resolveThemeStateSurfaceColor(
              BACKGROUND_DAT_ROW_SURFACE_COLORS[isDark ? "dark" : "light"],
              true,
            ),
          }
        : undefined,
      pressedSurfaceStyle: backgroundImageVisible
        ? {
            backgroundColor: resolveThemeStateSurfaceColor(PRESSED_ROW_SURFACE_COLORS[isDark ? "dark" : "light"], true),
          }
        : undefined,
      primaryTextStyle: customColorsEnabled ? { color: palette.text } : undefined,
      secondaryTextStyle: customColorsEnabled ? { color: palette.secondaryText } : undefined,
      searchHighlightColor: interactionHighlightColor(interactionSettings.searchHighlightColor, isDark),
    }),
    [
      applySurfaceTheme,
      backgroundImageVisible,
      customColorsEnabled,
      interactionSettings.searchHighlightColor,
      isDark,
      palette.secondaryText,
      palette.surface,
      palette.text,
      visitedSurfaceOpacity,
    ],
  );
  const favoriteBoardItems = useMemo(
    () => filteredFavoriteBoards.map((item) => ({ key: getFavoriteBoardKey(item.url), board: item })),
    [filteredFavoriteBoards],
  );
  const favoriteBoardKeys = useMemo(
    () => new Set(favoriteBoards.map((item) => getFavoriteBoardKey(item.url))),
    [favoriteBoards],
  );
  const boardPreview = useCallback(
    (item: BoardListItem | { board: Board; key: string }): NativeHomePreviewRow => {
      if (!("board" in item)) return ["category", item.name, "", "", "", false, false, false];
      const key = "boardKey" in item ? item.boardKey : item.key;
      return ["board", item.board.name, "", "", "", visitedBoardKeys.has(key), false, favoriteBoardKeys.has(key)];
    },
    [visitedBoardKeys, favoriteBoardKeys],
  );
  const threadPreview = useCallback(
    (item: Thread): NativeHomePreviewRow => {
      const history = getThreadListHistoryState(item.responseCount, threadHistoryByUrl.get(item.url));
      return [
        "thread",
        item.title,
        `勢い ${formatThreadMomentum(getThreadMomentum(item, threadMomentumNow))}`,
        `${item.responseCount} レス`,
        history.newResponseCount > 0 ? `新着 +${history.newResponseCount}` : "",
        history.visited,
        backgroundDatTargetThreadUrls.has(item.url),
        false,
      ];
    },
    [threadHistoryByUrl, threadMomentumNow, backgroundDatTargetThreadUrls],
  );
  const boardPositionRef = useRef<HomeListPosition | null>(null);
  const boardListResetKey = `${boardListView}:${activeSource?.id ?? "none"}`;
  const listSearchIdentity = JSON.stringify([query, query ? searchOrMode : false]);
  const refreshColors = [customColorsEnabled ? palette.link : isDark ? "#93c5fd" : "#2563eb"];
  const refreshBackgroundColor = applySurfaceTheme ? palette.surface : isDark ? "#171c26" : "#ffffff";
  const refreshTintColor = customColorsEnabled ? palette.link : isDark ? "#93c5fd" : "#2563eb";
  return (
    <View
      accessibilityElementsHidden={loading}
      importantForAccessibility={loading ? "no-hide-descendants" : "auto"}
      pointerEvents={loading ? "none" : "auto"}
      style={[
        styles.navigationSurface,
        applySurfaceTheme && { backgroundColor: backgroundImageVisible ? "transparent" : palette.background },
      ]}
    >
      {boardListView === "source" && !activeSource && (
        <Text
          style={[
            styles.center,
            isDark && styles.secondaryTextDark,
            customColorsEnabled && { color: palette.secondaryText },
          ]}
        >
          管理画面から掲示板を追加してください
        </Text>
      )}
      {!board && boardListView === "favorites" && (
        <HomeVirtualizedList
          key={boardListResetKey}
          returnPositionRef={boardPositionRef}
          preservePositionKey={`${boardListResetKey}:${listSearchIdentity}`}
          scrollToStartKey={listSearchIdentity}
          items={favoriteBoardItems}
          getPreviewRow={applySurfaceTheme || query ? undefined : boardPreview}
          scrollbarSettings={interactionSettings}
          estimateItemHeight={estimateFavoriteBoardHeight}
          renderItem={({ board: item, key }, cell) => (
            <BoardRow
              key={cell.key}
              board={item}
              favorite
              visited={visitedBoardKeys.has(key)}
              onPress={() => onOpenBoard(item)}
              onLongPress={() => onOpenBoardAction(item)}
              longPressDelay={interactionSettings.threadActionLongPressDelay}
              searchQuery={query}
              searchOrMode={searchOrMode}
              rowTheme={rowTheme}
              onLayout={cell.onLayout}
              cellStyle={cell.style}
            />
          )}
          emptyComponent={
            <Text
              style={[
                styles.center,
                isDark && styles.secondaryTextDark,
                customColorsEnabled && { color: palette.secondaryText },
              ]}
            >
              お気に入り板がありません。板一覧の板を長押しして登録できます。
            </Text>
          }
        />
      )}
      {!board && boardListView === "source" && activeSource && (
        <HomeVirtualizedList
          key={boardListResetKey}
          returnPositionRef={boardPositionRef}
          preservePositionKey={`${boardListResetKey}:${listSearchIdentity}`}
          scrollToStartKey={listSearchIdentity}
          items={filteredBoardItems}
          navigationRef={categoryNavigationRef}
          getPreviewRow={applySurfaceTheme || query ? undefined : boardPreview}
          scrollbarSettings={interactionSettings}
          refreshing={refreshing}
          onRefresh={onRefreshBoards}
          refreshColors={refreshColors}
          refreshProgressBackgroundColor={refreshBackgroundColor}
          refreshTintColor={refreshTintColor}
          estimateItemHeight={estimateBoardItemHeight}
          renderItem={(item, cell) =>
            item.type === "category" ? (
              <Text
                key={cell.key}
                onLayout={cell.onLayout}
                style={[
                  cell.style,
                  styles.category,
                  isDark && styles.categoryDark,
                  applySurfaceTheme && {
                    backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.9 : 1),
                  },
                  customColorsEnabled && { color: palette.secondaryText },
                ]}
              >
                {item.name}
              </Text>
            ) : (
              <BoardRow
                key={cell.key}
                board={item.board}
                favorite={favoriteBoardKeys.has(item.boardKey)}
                visited={visitedBoardKeys.has(item.boardKey)}
                onPress={() => onOpenBoard(item.board)}
                onLongPress={() => onOpenBoardAction(item.board)}
                longPressDelay={interactionSettings.threadActionLongPressDelay}
                searchQuery={query}
                searchOrMode={searchOrMode}
                rowTheme={rowTheme}
                onLayout={cell.onLayout}
                cellStyle={cell.style}
              />
            )
          }
        />
      )}
      {board && (
        <View
          style={[
            styles.threadListContainer,
            isDark && styles.containerDark,
            applySurfaceTheme && { backgroundColor: backgroundImageVisible ? "transparent" : palette.background },
          ]}
        >
          <View
            style={[
              styles.threadSortBar,
              isDark && styles.threadSortBarDark,
              applySurfaceTheme && {
                backgroundColor: withColorOpacity(palette.background, backgroundImageVisible ? 0.82 : 1),
              },
            ]}
          >
            <View style={styles.threadSortGroup}>
              {(["default", "newest", "momentum"] as const).map((mode) => (
                <Pressable
                  key={mode}
                  accessibilityRole="button"
                  accessibilityState={{ selected: threadSortMode === mode }}
                  onPress={() => onUpdateThreadSortMode(mode)}
                  style={[
                    styles.sortButton,
                    isDark && styles.sortButtonDark,
                    threadSortMode === mode && styles.sortButtonActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.sortButtonText,
                      isDark && styles.primaryTextDark,
                      customColorsEnabled && { color: palette.text },
                      threadSortMode === mode && styles.sortButtonTextActive,
                    ]}
                  >
                    {mode === "default" ? "スレ順" : mode === "newest" ? "新着順" : "勢い順"}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={[styles.threadSortDirectionGroup, isDark && styles.threadSortDirectionGroupDark]}>
              <Pressable
                accessibilityLabel={`スレッドを${threadSortDirection === "descending" ? "昇順" : "降順"}へ切り替える`}
                accessibilityRole="button"
                onPress={onToggleThreadSortDirection}
                style={({ pressed }) => [
                  styles.sortDirectionButton,
                  isDark && styles.sortDirectionButtonDark,
                  pressed && styles.pressed,
                  isDark && pressed && styles.pressedDark,
                ]}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.sortDirectionButtonText,
                    isDark && styles.primaryTextDark,
                    customColorsEnabled && { color: palette.text },
                  ]}
                >
                  {threadSortDirection === "descending" ? "↓ 降順" : "↑ 昇順"}
                </Text>
              </Pressable>
            </View>
          </View>
          <HomeVirtualizedList
            key={`threads:${board.url}`}
            scrollToStartKey={listSearchIdentity}
            preservePositionKey={`${threadSortMode}:${threadSortDirection}`}
            stabilizeItemHeight
            prepareScrollView={Platform.OS === "android" && loading}
            prepareItemHeights={prepareThreadHeights}
            getPreparedHeightIdentity={getThreadHeightIdentity}
            items={filteredThreads}
            getPreviewRow={applySurfaceTheme || query ? undefined : threadPreview}
            refreshing={refreshing}
            onRefresh={onRefreshThreads}
            refreshColors={refreshColors}
            refreshProgressBackgroundColor={refreshBackgroundColor}
            refreshTintColor={refreshTintColor}
            scrollbarSettings={interactionSettings}
            estimateItemHeight={estimateThreadItemHeight}
            renderItem={(item, cell) => {
              const historyEntry = threadHistoryByUrl.get(item.url);
              const historyState = getThreadListHistoryState(item.responseCount, historyEntry);
              return (
                <Row
                  key={cell.key}
                  label={item.title}
                  metric={`勢い ${formatThreadMomentum(getThreadMomentum(item, threadMomentumNow))}`}
                  detail={`${item.responseCount} レス`}
                  badge={historyState.newResponseCount > 0 ? `新着 +${historyState.newResponseCount}` : undefined}
                  rating={getThreadFavorite(ratings, item.url)}
                  backgroundDatTarget={backgroundDatTargetThreadUrls.has(item.url)}
                  visited={historyState.visited}
                  onPress={() => onOpenThread(item)}
                  onLongPress={() => onOpenThreadAction(item)}
                  searchQuery={query}
                  searchOrMode={searchOrMode}
                  rowTheme={rowTheme}
                  onLayout={cell.onLayout}
                  cellStyle={cell.style}
                />
              );
            }}
            emptyComponent={
              <Text
                style={[
                  styles.center,
                  isDark && styles.secondaryTextDark,
                  customColorsEnabled && { color: palette.secondaryText },
                ]}
              >
                スレッドがありません
              </Text>
            }
          />
        </View>
      )}
    </View>
  );
});

/** 長押しで操作メニューを開いた指の解放を、行を開くタップと区別する。 */
function useHomeRowPress(onPress: () => void, onLongPress?: () => void) {
  const longPressed = useRef(false);
  return {
    onLongPress:
      onLongPress &&
      (() => {
        longPressed.current = true;
        onLongPress();
      }),
    onPress: () => {
      if (longPressed.current) {
        longPressed.current = false;
        return;
      }
      onPress();
    },
    onPressOut: () => {
      // 押下終了に続く同じタッチのonPressが先に判定できるようにする。
      setTimeout(() => {
        longPressed.current = false;
      }, 0);
    },
  };
}

/** 短押しで板を開き、長押しでお気に入りなどの操作メニューを開く一覧行。 */
function BoardRow({
  board,
  favorite,
  visited,
  onPress,
  onLongPress,
  longPressDelay,
  searchQuery,
  searchOrMode,
  rowTheme,
  onLayout,
  cellStyle,
}: {
  board: Board;
  favorite: boolean;
  visited: boolean;
  onPress: () => void;
  onLongPress: () => void;
  longPressDelay: number;
  searchQuery: string;
  searchOrMode: boolean;
  rowTheme: HomeRowTheme;
  onLayout?: (event: LayoutChangeEvent) => void;
  cellStyle: StyleProp<ViewStyle>;
}) {
  const press = useHomeRowPress(onPress, onLongPress);
  // 座標や配置通知だけの更新では、文字と装飾の要素を再生成しない。
  const content = useMemo(
    () => (
      <>
        <Text
          style={[
            styles.rowLabel,
            styles.boardRowLabel,
            rowTheme.isDark && styles.primaryTextDark,
            rowTheme.primaryTextStyle,
            visited && styles.visitedRowLabel,
            rowTheme.isDark && visited && styles.visitedRowLabelDark,
          ]}
        >
          {renderSearchHighlightedText({
            text: board.name,
            query: searchQuery,
            backgroundColor: rowTheme.searchHighlightColor,
            orMode: searchOrMode,
          })}
        </Text>
        <Text accessibilityElementsHidden style={[styles.favoriteIcon, favorite && styles.favoriteIconActive]}>
          {favorite ? "★" : "☆"}
        </Text>
        <Text style={[styles.chevron, rowTheme.secondaryTextStyle]}>›</Text>
      </>
    ),
    [board.name, favorite, visited, searchQuery, searchOrMode, rowTheme],
  );
  return (
    <Pressable
      accessibilityLabel={`${board.name}${favorite ? "、お気に入り" : ""}。長押しで操作`}
      accessibilityRole="button"
      delayLongPress={longPressDelay}
      {...press}
      onLayout={onLayout}
      style={({ pressed }) => [
        cellStyle,
        styles.boardRow,
        rowTheme.isDark && styles.rowDark,
        rowTheme.surfaceStyle,
        visited && styles.visitedRow,
        rowTheme.isDark && visited && styles.visitedRowDark,
        visited && rowTheme.visitedSurfaceStyle,
        pressed && styles.pressed,
        rowTheme.isDark && pressed && styles.pressedDark,
        pressed && rowTheme.pressedSurfaceStyle,
      ]}
    >
      {content}
    </Pressable>
  );
}

/** 一覧内の押下可能な共通行を表示する。 */
function Row({
  label,
  metric,
  detail,
  badge,
  rating = 0,
  backgroundDatTarget = false,
  visited = false,
  onPress,
  onLongPress,
  searchQuery,
  searchOrMode,
  rowTheme,
  onLayout,
  cellStyle,
}: {
  label: string;
  metric?: string;
  detail?: string;
  badge?: string;
  rating?: FavoriteLevel | 0;
  backgroundDatTarget?: boolean;
  visited?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  searchQuery: string;
  searchOrMode: boolean;
  rowTheme: HomeRowTheme;
  onLayout?: (event: LayoutChangeEvent) => void;
  cellStyle: StyleProp<ViewStyle>;
}) {
  const markerColor = rating
    ? FAVORITE_COLORS[rating]
    : backgroundDatTarget
      ? (rowTheme.isDark ? styles.backgroundDatTargetRowDark : styles.backgroundDatTargetRow).borderLeftColor
      : visited
        ? styles.visitedRow.borderLeftColor
        : undefined;
  const press = useHomeRowPress(onPress, onLongPress);
  // 座標や配置通知だけの更新では、文字と装飾の要素を再生成しない。
  const content = useMemo(
    () => (
      <>
        <View style={styles.rowContent}>
          <Text
            style={[
              styles.rowLabel,
              rowTheme.isDark && styles.primaryTextDark,
              rowTheme.primaryTextStyle,
              visited && styles.visitedThreadRowLabel,
              rowTheme.isDark && visited && styles.visitedRowLabelDark,
            ]}
          >
            {renderSearchHighlightedText({
              text: label,
              query: searchQuery,
              backgroundColor: rowTheme.searchHighlightColor,
              orMode: searchOrMode,
            })}
          </Text>
          {metric || detail || badge || backgroundDatTarget ? (
            <View style={styles.rowMeta}>
              {metric && (
                <Text numberOfLines={1} style={[styles.metaText, styles.metric, rowTheme.isDark && styles.metricDark]}>
                  {metric}
                </Text>
              )}
              {detail && (
                <Text
                  numberOfLines={1}
                  style={[
                    styles.metaText,
                    styles.detail,
                    rowTheme.isDark && styles.secondaryTextDark,
                    rowTheme.secondaryTextStyle,
                  ]}
                >
                  {detail}
                </Text>
              )}
              {backgroundDatTarget ? (
                <View style={[styles.backgroundDatTargetBadge, rowTheme.isDark && styles.backgroundDatTargetBadgeDark]}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.backgroundDatTargetBadgeText,
                      rowTheme.isDark && styles.backgroundDatTargetBadgeTextDark,
                    ]}
                  >
                    自動取得
                  </Text>
                </View>
              ) : null}
              {badge ? (
                <View style={[styles.newResponseBadge, rowTheme.isDark && styles.newResponseBadgeDark]}>
                  <Text
                    numberOfLines={1}
                    style={[styles.newResponseBadgeText, rowTheme.isDark && styles.newResponseBadgeTextDark]}
                  >
                    {badge}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
        <Text style={[styles.chevron, rowTheme.secondaryTextStyle]}>›</Text>
        {Platform.OS === "android" && (
          <>
            {markerColor && (
              <View pointerEvents="none" style={[styles.androidThreadMarker, { backgroundColor: markerColor }]} />
            )}
            <View
              pointerEvents="none"
              style={[styles.androidRowSeparator, rowTheme.isDark && styles.androidRowSeparatorDark]}
            />
          </>
        )}
      </>
    ),
    [label, metric, detail, badge, markerColor, backgroundDatTarget, visited, searchQuery, searchOrMode, rowTheme],
  );
  return (
    <Pressable
      accessibilityLabel={`${[
        label,
        metric,
        detail,
        badge,
        rating ? `お気に入り 星${rating}` : undefined,
        backgroundDatTarget ? "バックグラウンド自動取得対象" : undefined,
      ]
        .filter(Boolean)
        .join("、")}${onLongPress ? "。長押しで操作" : ""}`}
      accessibilityRole="button"
      delayLongPress={500}
      {...press}
      onLayout={onLayout}
      style={({ pressed }) => [
        cellStyle,
        styles.row,
        rowTheme.isDark && styles.rowDark,
        rowTheme.surfaceStyle,
        visited && styles.visitedRow,
        rowTheme.isDark && visited && styles.visitedRowDark,
        visited && rowTheme.visitedSurfaceStyle,
        backgroundDatTarget && styles.backgroundDatTargetRow,
        rowTheme.isDark && backgroundDatTarget && styles.backgroundDatTargetRowDark,
        backgroundDatTarget && rowTheme.backgroundDatTargetSurfaceStyle,
        Platform.OS === "android" ? styles.androidThreadRow : rating ? { borderLeftColor: markerColor } : undefined,
        pressed && styles.pressed,
        rowTheme.isDark && pressed && styles.pressedDark,
        pressed && rowTheme.pressedSurfaceStyle,
      ]}
    >
      {content}
    </Pressable>
  );
}

function interactionHighlightColor(color: InteractionSettings["searchHighlightColor"], isDark: boolean) {
  return getSearchHighlightPalette(color, isDark ? "dark" : "light").backgroundColor;
}

export const homeStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f8fafc" },
  containerDark: { backgroundColor: "#0b0f16" },
  primaryTextDark: { color: "#f1f5f9" },
  secondaryTextDark: { color: "#a8b3c4" },
  mainContent: { flex: 1, minHeight: 0, position: "relative" },
  navigationSurface: { flex: 1, minHeight: 0 },
  loadingOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#f8fafc",
  },
  loadingOverlayDark: { backgroundColor: "#0b0f16" },
  threadListContainer: { flex: 1, minHeight: 0 },
  threadSortBar: {
    minHeight: 44,
    flexDirection: "row",
    flexWrap: "nowrap",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 12,
    backgroundColor: "#f8fafc",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  threadSortBarDark: { backgroundColor: "#0b0f16", borderBottomColor: "#303846" },
  threadSortGroup: { flexDirection: "row", alignItems: "center", gap: 4 },
  threadSortDirectionGroup: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 12,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: "#cbd5e1",
  },
  threadSortDirectionGroupDark: { borderLeftColor: "#475569" },
  sortButton: { width: 64, alignItems: "center", paddingVertical: 6, borderRadius: 16, backgroundColor: "#e2e8f0" },
  sortButtonDark: { backgroundColor: "#252c38" },
  sortButtonActive: { backgroundColor: "#2563eb" },
  sortButtonText: { color: "#475569", fontSize: 12, fontWeight: "700" },
  sortButtonTextActive: { color: "#fff" },
  sortDirectionButton: {
    minWidth: 68,
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 8,
    backgroundColor: "transparent",
  },
  sortDirectionButtonDark: { borderColor: "#64748b" },
  sortDirectionButtonText: { color: "#334155", fontSize: 12, fontWeight: "700" },
  list: { flex: 1 },
  search: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    color: "#0f172a",
    backgroundColor: "#e2e8f0",
  },
  searchRow: { flexDirection: "row", alignItems: "center", marginHorizontal: 12, marginBottom: 12, gap: 8 },
  searchDark: { color: "#f1f5f9", backgroundColor: "#202631" },
  category: {
    lineHeight: 18,
    includeFontPadding: false,
    paddingHorizontal: 16,
    paddingVertical: 8,
    color: "#475569",
    fontSize: 13,
    fontWeight: "700",
    backgroundColor: "#e2e8f0",
  },
  categoryDark: { color: "#cbd5e1", backgroundColor: "#202631" },
  row: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "stretch",
    paddingLeft: 16,
    paddingRight: 8,
    gap: 4,
    borderLeftWidth: 4,
    borderLeftColor: "transparent",
    backgroundColor: "#fff",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
  },
  // Androidでは幅が異なる左右・下の枠線を別々の矩形として描き、文字の位置と行高を保つ。
  androidThreadRow: {
    borderLeftWidth: 0,
    borderBottomWidth: 0,
    paddingLeft: 20,
    paddingBottom: StyleSheet.hairlineWidth,
  },
  androidThreadMarker: { position: "absolute", left: 0, top: 0, bottom: 0, width: 4 },
  androidRowSeparator: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#cbd5e1",
  },
  androidRowSeparatorDark: { backgroundColor: "#303846" },
  boardRow: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    borderLeftWidth: 4,
    borderLeftColor: "transparent",
    backgroundColor: "#fff",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "#cbd5e1",
    paddingLeft: 16,
    paddingRight: 8,
    gap: 10,
  },
  boardRowLabel: { flex: 1, minWidth: 0 },
  rowDark: { backgroundColor: "#151a23", borderBottomColor: "#303846" },
  favoriteIcon: { marginLeft: "auto", color: LIGHT_MODE_CONTRAST_COLORS.mutedIcon, fontSize: 22 },
  favoriteIconActive: { color: LIGHT_MODE_CONTRAST_COLORS.favoriteIcon },
  visitedRow: { borderLeftColor: "#60a5fa", backgroundColor: VISITED_SURFACE_COLORS.light },
  visitedRowDark: { backgroundColor: VISITED_SURFACE_COLORS.dark },
  backgroundDatTargetRow: { borderLeftColor: "#16a34a", backgroundColor: BACKGROUND_DAT_ROW_SURFACE_COLORS.light },
  backgroundDatTargetRowDark: {
    borderLeftColor: "#4ade80",
    backgroundColor: BACKGROUND_DAT_ROW_SURFACE_COLORS.dark,
  },
  pressed: { backgroundColor: PRESSED_ROW_SURFACE_COLORS.light },
  pressedDark: { backgroundColor: PRESSED_ROW_SURFACE_COLORS.dark },
  rowContent: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    gap: THREAD_LIST_ROW_LAYOUT.contentGap,
    paddingVertical: THREAD_LIST_ROW_LAYOUT.contentPaddingVertical,
  },
  rowLabel: {
    color: "#0f172a",
    fontSize: 15,
    lineHeight: THREAD_LIST_ROW_LAYOUT.titleLineHeight,
    includeFontPadding: false,
  },
  // Androidの初回文字計測に余白を混ぜず、バッジの有無でも同じ高さを保つ。
  rowMeta: { flexDirection: "row", alignItems: "center", gap: 6 },
  visitedRowLabel: { color: "#1e3a8a", fontWeight: "700" },
  visitedThreadRowLabel: { color: "#1e3a8a" },
  visitedRowLabelDark: { color: "#bfdbfe" },
  metaText: { flexShrink: 1, minWidth: 0, marginVertical: THREAD_LIST_ROW_LAYOUT.metaPaddingVertical },
  metric: {
    color: "#c2410c",
    fontSize: 12,
    lineHeight: THREAD_LIST_ROW_LAYOUT.metaLineHeight,
    includeFontPadding: false,
    fontWeight: "700",
  },
  metricDark: { color: "#d7a177" },
  detail: {
    color: "#64748b",
    fontSize: 12,
    lineHeight: THREAD_LIST_ROW_LAYOUT.metaLineHeight,
    includeFontPadding: false,
  },
  backgroundDatTargetBadge: {
    flexShrink: 1,
    minWidth: 0,
    paddingHorizontal: 7,
    paddingVertical: THREAD_LIST_ROW_LAYOUT.metaPaddingVertical,
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: "#dcfce7",
  },
  backgroundDatTargetBadgeText: {
    lineHeight: THREAD_LIST_ROW_LAYOUT.metaLineHeight,
    includeFontPadding: false,
    color: "#166534",
    fontSize: 11,
    fontWeight: "800",
  },
  backgroundDatTargetBadgeTextDark: { color: "#bbf7d0" },
  backgroundDatTargetBadgeDark: { backgroundColor: "#14532d" },
  newResponseBadge: {
    flexShrink: 1,
    minWidth: 0,
    paddingHorizontal: 7,
    paddingVertical: THREAD_LIST_ROW_LAYOUT.metaPaddingVertical,
    overflow: "hidden",
    borderRadius: 10,
    backgroundColor: "#ffedd5",
  },
  newResponseBadgeText: {
    lineHeight: THREAD_LIST_ROW_LAYOUT.metaLineHeight,
    includeFontPadding: false,
    color: "#9a3412",
    fontSize: 11,
    fontWeight: "800",
  },
  newResponseBadgeTextDark: { color: "#e5b58d" },
  newResponseBadgeDark: { backgroundColor: "#3b2719" },
  chevron: { alignSelf: "center", color: LIGHT_MODE_CONTRAST_COLORS.mutedIcon, fontSize: 24 },
  center: { marginTop: 40, padding: 20, textAlign: "center", color: "#64748b" },
  error: { margin: 16, padding: 12, color: "#b91c1c", backgroundColor: "#fee2e2", borderRadius: 8 },
  errorDark: { color: FEEDBACK_COLORS.dark.error, backgroundColor: "#450a0a" },
});

const styles = homeStyles;
