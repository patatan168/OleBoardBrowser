/** 役割別の状態所有者を接続する。操作フックには利用項目を限定した型で渡す。 */
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { useDeferMediaPreviewsOnCellular } from "@/functions/media/useDeferMediaPreviewsOnCellular";
import type { ThreadScreenProps } from "./ThreadScreen.types";
import { useThreadContentState } from "./useThreadContentState";
import { useThreadLoadState } from "./useThreadLoadState";
import { useThreadNavigationState } from "./useThreadNavigationState";
import { useThreadOverlayState } from "./useThreadOverlayState";
import { useThreadReadPositionState } from "./useThreadReadPositionState";
import { useThreadSearchState } from "./useThreadSearchState";
import { useThreadViewportState } from "./useThreadViewportState";
/** 各状態を一度ずつ作り、同じ画面の状態・refを操作フックへ接続する。 */
export function useThreadScreenRuntime(props: ThreadScreenProps) {
  const {
    url,
    boardUrl,
    boardName,
    offlineDatText,
    layoutTestRefreshDat,
    layoutTestPost,
    initialCacheAbsent,
    initialDatRequest,
    initialResponseNumber,
    initialReadBoundaryResponseNumber,
    initialHighlightQuery,
    initialHighlightOrMode,
    initialHighlightRegexMode,
    mediaSettings,
    interactionSettings,
    uploadSettings,
    ngRules,
    knownBoardUrls,
    onBack,
    onSwitchBoard,
    onOpenMenu,
    onOpenBoardResponseSearch,
    onOpenBoardSettings,
    onOpenBoardNgSettings,
    onOpenBoardAliasSettings,
    onOpenBoardUrl,
    onOpenNgSettings,
    onOpenAliasSettings,
    onSaveUploadSettings,
    onResponseCountChange,
  } = props;
  const { isDark } = useAppTheme();
  const deferMediaPreviews = useDeferMediaPreviewsOnCellular(
    mediaSettings.deferThumbnailsOnCellular,
    interactionSettings.developerMode && interactionSettings.simulateCellularNetwork,
  );
  const offline = offlineDatText !== undefined;
  const search = useThreadSearchState(props);
  const content = useThreadContentState(props, offline);
  const overlay = useThreadOverlayState();
  const load = useThreadLoadState();
  const viewport = useThreadViewportState(
    url,
    interactionSettings.threadScrollbarEnabled ? interactionSettings.threadScrollbarWidth : 0,
  );
  const readPosition = useThreadReadPositionState();
  const navigation = useThreadNavigationState();
  return {
    isDark,
    title: content.resolvedTitle,
    url,
    boardUrl,
    boardName,
    offlineDatText,
    layoutTestRefreshDat,
    layoutTestPost,
    initialCacheAbsent,
    initialDatRequest,
    initialResponseNumber,
    initialReadBoundaryResponseNumber,
    initialHighlightQuery,
    initialHighlightOrMode,
    initialHighlightRegexMode,
    mediaSettings,
    treeMode: interactionSettings.threadTreeMode,
    onToggleTreeMode: props.onToggleTreeMode,
    interactionSettings,
    uploadSettings,
    ngRules,
    knownBoardUrls,
    onBack,
    onSwitchBoard,
    onOpenMenu,
    onOpenBoardResponseSearch,
    onOpenBoardSettings,
    onOpenBoardNgSettings,
    onOpenBoardAliasSettings,
    onOpenBoardUrl,
    onOpenNgSettings,
    onOpenAliasSettings,
    onSaveUploadSettings,
    onResponseCountChange,
    deferMediaPreviews,
    offline,
    ephemeral: props.ephemeral === true,
    ...search,
    ...content,
    ...overlay,
    ...load,
    ...viewport,
    ...readPosition,
    ...navigation,
  };
}
export type ThreadScreenRuntime = ReturnType<typeof useThreadScreenRuntime>;
