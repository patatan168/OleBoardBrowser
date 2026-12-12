/** ホームの板・スレッド一覧と履歴の表示領域を構成する。 */
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, StyleSheet, TextInput, View } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { SearchOrModeToggle } from "@/components/common/SearchOrMode";
import { AppHeader } from "@/components/navigation/AppHeader";
import { FooterWorkspace } from "@/components/navigation/FooterWorkspace";
import { IgnoreHistorySwipeContext, type useHistorySwipe } from "@/components/navigation/useHistorySwipe";
import { BoardSourceSwitcher } from "@/components/source/BoardSourceSwitcher";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { ThreadHistoryPanel } from "@/components/thread/ThreadHistoryPanel";
import { INPUT_PLACEHOLDER_COLOR } from "@/constants/theme";
import { withColorOpacity } from "@/functions/settings/themeSettings";
import { HomeBoardLists, homeStyles as styles } from "./HomeBoardLists";

type Props = {
  threadOpen: boolean;
  showList: boolean;
  isHistoryListView: boolean;
  loading: boolean;
  listHistorySwipe: ReturnType<typeof useHistorySwipe>;
  footer: Pick<ComponentProps<typeof FooterWorkspace>, "actions" | "displayMode">;
  header: ComponentProps<typeof AppHeader>;
  sourceSwitcher: ComponentProps<typeof BoardSourceSwitcher>;
  search: {
    visible: boolean;
    placeholder: string;
    query: string;
    setQuery: (value: string) => void;
    searchOrMode: boolean;
    setSearchOrMode: (enabled: boolean) => void;
  };
  boardLists: ComponentProps<typeof HomeBoardLists>;
  history: ComponentProps<typeof ThreadHistoryPanel>;
  children: ReactNode;
};

/** 一覧をマウントしたまま前後の表示層を切り替え、各一覧のスクロール位置を保持する。 */
export function HomeListWorkspace({
  threadOpen,
  showList,
  isHistoryListView,
  loading,
  listHistorySwipe,
  footer,
  header,
  sourceSwitcher,
  search,
  boardLists,
  history,
  children,
}: Props) {
  const { backgroundImageVisible, customColorsEnabled, isDark, palette } = useAppTheme();
  const applySurfaceTheme = customColorsEnabled || backgroundImageVisible;

  return (
    <View
      accessibilityElementsHidden={threadOpen}
      importantForAccessibility={threadOpen ? "no-hide-descendants" : "auto"}
      pointerEvents={threadOpen ? "none" : "auto"}
      style={[workspaceStyles.retainedListLayer, !showList && workspaceStyles.hiddenRetainedListLayer]}
    >
      <OuterThemedSafeAreaView allowBackgroundImage style={[styles.container, isDark && styles.containerDark]}>
        <AppHeader {...header} />
        {!isHistoryListView ? <BoardSourceSwitcher {...sourceSwitcher} /> : null}
        {search.visible && (
          <View style={styles.searchRow}>
            <TextInput
              autoFocus
              value={search.query}
              onChangeText={search.setQuery}
              placeholder={search.placeholder}
              placeholderTextColor={isDark ? "#94a3b8" : INPUT_PLACEHOLDER_COLOR}
              style={[
                styles.search,
                isDark && styles.searchDark,
                applySurfaceTheme && {
                  backgroundColor: withColorOpacity(palette.surface, backgroundImageVisible ? 0.96 : 1),
                },
                customColorsEnabled && { color: palette.text },
              ]}
            />
            <SearchOrModeToggle enabled={search.searchOrMode} onChange={search.setSearchOrMode} />
          </View>
        )}
        <FooterWorkspace {...footer}>
          <GestureDetector gesture={listHistorySwipe.gesture} touchAction="pan-y" userSelect="auto">
            <View
              style={[
                styles.mainContent,
                isDark && styles.containerDark,
                applySurfaceTheme && { backgroundColor: backgroundImageVisible ? "transparent" : palette.background },
              ]}
            >
              <View
                accessibilityElementsHidden={isHistoryListView}
                importantForAccessibility={isHistoryListView ? "no-hide-descendants" : "auto"}
                pointerEvents={isHistoryListView ? "none" : "auto"}
                style={[workspaceStyles.boardListModeLayer, isHistoryListView && workspaceStyles.hiddenListModeLayer]}
              >
                <IgnoreHistorySwipeContext.Provider value={listHistorySwipe.ignoreTouch}>
                  <HomeBoardLists {...boardLists} />
                </IgnoreHistorySwipeContext.Provider>
              </View>
              <View
                accessibilityElementsHidden={!isHistoryListView}
                importantForAccessibility={isHistoryListView ? "auto" : "no-hide-descendants"}
                pointerEvents={isHistoryListView ? "auto" : "none"}
                style={[
                  workspaceStyles.historyListModeLayer,
                  !isHistoryListView && workspaceStyles.hiddenListModeLayer,
                ]}
              >
                <IgnoreHistorySwipeContext.Provider value={listHistorySwipe.ignoreTouch}>
                  <ThreadHistoryPanel {...history} />
                </IgnoreHistorySwipeContext.Provider>
              </View>
              {loading && !isHistoryListView ? (
                <View
                  accessibilityLabel="一覧を読み込み中"
                  accessibilityLiveRegion="polite"
                  style={[
                    styles.loadingOverlay,
                    isDark && styles.loadingOverlayDark,
                    applySurfaceTheme && {
                      backgroundColor: withColorOpacity(palette.background, backgroundImageVisible ? 0.76 : 1),
                    },
                  ]}
                >
                  <ActivityIndicator
                    color={customColorsEnabled ? palette.link : isDark ? "#93c5fd" : "#2563eb"}
                    size="large"
                  />
                </View>
              ) : null}
            </View>
          </GestureDetector>
        </FooterWorkspace>
        {children}
      </OuterThemedSafeAreaView>
    </View>
  );
}

const workspaceStyles = StyleSheet.create({
  boardListModeLayer: { flex: 1 },
  historyListModeLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
  },
  hiddenListModeLayer: { opacity: 0 },
  retainedListLayer: { flex: 1 },
  hiddenRetainedListLayer: { opacity: 0 },
});
