/** レス一覧・初回ローディング・検索・操作部品をスレッド画面へ配置する。 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Modal, Platform, View } from "react-native";
import { Gesture } from "react-native-gesture-handler";
import { OuterThemedSafeAreaView } from "@/components/common/OuterThemedSafeAreaView";
import { TransientErrorBadge } from "@/components/common/TransientErrorBadge";
import { ThreadPreviewRequests, ThreadPreviewRequestsContext } from "@/components/media/ThreadPreviewRequests";
import { AppHeader } from "@/components/navigation/AppHeader";
import { createFooterActions } from "@/components/navigation/createFooterActions";
import { FooterWorkspace } from "@/components/navigation/FooterWorkspace";
import { IgnoreHistorySwipeContext, useHistorySwipe } from "@/components/navigation/useHistorySwipe";
import { PostComposer } from "@/components/post/PostComposer";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { IdentityPostsPopup } from "@/components/thread/IdentityPostsPopup";
import { InitialThreadLoadingIndicator } from "@/components/thread/InitialThreadLoadingIndicator";
import { LinkActionMenu } from "@/components/thread/LinkActionMenu";
import { NextThreadSearchModal } from "@/components/thread/NextThreadSearchModal";
import { ThreadActionMenu } from "@/components/thread/ThreadActionMenu";
import { ThreadResponseScrollbar } from "@/components/thread/ThreadResponseScrollbar";
import { ThreadVirtualizedList } from "@/components/thread/ThreadVirtualizedList";
import { TUTORIAL_INSTRUCTIONS } from "@/components/tutorial/tutorialFlow";
import { extractNgIdentityPatternsFromBody } from "@/functions/ng/ngIdentityImport";
import { DEFAULT_RESPONSE_SURFACE_OPACITY, withColorOpacity } from "@/functions/settings/themeSettings";
import { formatResponseForClipboard } from "@/functions/thread/formatResponseForClipboard";
import { reducePostedResponseEndSession } from "@/functions/thread/postedResponseEndSession";
import { getResponsesByIdentity } from "@/functions/thread/responseIdentity";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { isAsciiArt } from "./AsciiArtText";
import { Popup } from "./Popup";
import { ResponseActionMenu } from "./ResponseActionMenu";
import { createResponseBodyStyle } from "./responseBodyStyle";
import { keyExtractor } from "./responseCellLayout";
import {
  getResponseCellMountCost,
  mayRenderResponseBodyInChunks,
  mayRenderResponseMedia,
} from "./responseCellPreparation";
import { ThreadAutoScrollSettingsModal } from "./ThreadAutoScrollSettingsModal";
import { threadScreenStyles as styles } from "./ThreadScreen.styles";
import type { ThreadScreenProps } from "./ThreadScreen.types";
import { ThreadSearchFilters } from "./ThreadSearchFilters";
import { ThreadSearchPanel } from "./ThreadSearchPanel";
import { getThreadScrollDecelerationRate } from "./threadScrollDeceleration";
import { useThreadActions } from "./useThreadActions";
import { useThreadAutoScroll } from "./useThreadAutoScroll";
import { useThreadLoader } from "./useThreadLoader";
import { useThreadNavigation } from "./useThreadNavigation";
import { useThreadPresentation } from "./useThreadPresentation";
import { useThreadScreenCore } from "./useThreadScreenCore";
import { useThreadScreenRuntime } from "./useThreadScreenRuntime";
import { useThreadScrollController } from "./useThreadScrollController";

/**
 * datを取得し、レス一覧とアンカー先ポップアップを表示する。
 * @param props スレッド情報と閲覧中の操作。
 * @returns スレッド閲覧画面。
 */
export default function ThreadScreen(props: ThreadScreenProps) {
  const { backgroundImageVisible, customColorsEnabled, palette } = useAppTheme();
  const applySurfaceTheme = customColorsEnabled || backgroundImageVisible;
  const [threadActionMenuVisible, setThreadActionMenuVisible] = useState(false);
  const [nextThreadSearchVisible, setNextThreadSearchVisible] = useState(false);
  const [autoScrollSettingsVisible, setAutoScrollSettingsVisible] = useState(false);
  const firstRenderTracedRef = useRef(false);
  if (!firstRenderTracedRef.current) {
    firstRenderTracedRef.current = true;
    traceThreadLayout("thread-screen-render-start");
  }
  useEffect(() => {
    traceThreadLayout("thread-screen-effect-start");
  }, []);
  const runtime = useThreadScreenRuntime(props);
  const {
    isDark,
    title,
    url,
    boardUrl,
    boardName,
    initialCacheAbsent,
    initialHighlightQuery,
    initialReadBoundaryResponseNumber,
    initialResponseNumber,
    mediaSettings,
    interactionSettings,
    uploadSettings,
    onBack,
    onOpenMenu,
    onOpenBoardResponseSearch,
    onOpenBoardUrl,
    onSaveUploadSettings,
    deferMediaPreviews,
    offline,
    parsedDat,
    popupHistory,
    popupState,
    loading,
    error,
    errorSummary,
    refreshNotice,
    query,
    searchFilters,
    searchOrMode,
    setSearchOrMode,
    searchRegexMode,
    searchRegexError,
    activeSearchHighlightQuery,
    activeSearchRegexMode,
    searchVisible,
    composerVisible,
    setComposerVisible,
    composerMessageInsertion,
    setComposerMessageInsertion,
    nextThreadDraft,
    setNextThreadDraft,
    responseActionTarget,
    setResponseActionTarget,
    responseActionFlickGesture,
    setResponseActionFlickGesture,
    linkActionTarget,
    setLinkActionTarget,
    asciiArtOverrides,
    revealedWarningMediaUrls,
    refreshing,
    ownPostHashes,
    treeMode,
    viewportHeight,
    viewportLayoutObserved,
    initialScrollbarPositionReady,
    initialRenderOverlayRef,
    listRef,
    searchInputRef,
    searchOpenedRef,
    activityScrollbarRef,
    parsedDatRef,
    postedResponseEndSessionRef,
    postedResponseRefreshContextRef,
    postedResponseEffectRef,
    setPostedResponseSessionRevision,
  } = runtime;

  const tutorialEvent = props.tutorial?.onEvent;
  useEffect(() => {
    if (!tutorialEvent) return;
    if (composerVisible) tutorialEvent("replyOpened");
    else if (responseActionTarget) tutorialEvent("responseHeld");
    else {
      tutorialEvent("paletteClosed");
      tutorialEvent("composerClosed");
    }
  }, [composerVisible, responseActionTarget, tutorialEvent]);

  const core = useThreadScreenCore(runtime);
  const {
    updateSearchQuery,
    toggleSearchFilter,
    changeSearchRegexMode,
    applyFavoriteSearch,
    finishUncapturedEdgeNavigationGesture,
    threadDrawDistance,
    dismissError,
    dismissRefreshNotice,
    handleVisibleRangeChanged,
    handleContentEndStateChange,
    handleContentEndNavigationSnapshotChange,
  } = core;

  const loader = useThreadLoader(runtime, core);

  const actions = useThreadActions(runtime, core);
  const {
    handlePopupAnchorPress,
    handlePopupClose,
    handlePopupBack,
    handlePopupIdentityPress,
    handlePopupResponseLongPress,
    handleResponseLongPressMove,
    handleResponseLongPressEnd,
    handleResponseLongPressCancel,
    handleReplyToResponse,
    handlePrepareNextThread,
    handleCopyResponse,
    handleSaveResponseMemo,
    handleAddNgRule,
    handleOpenResponseAliasSettings,
    handleImportBodyIdentities,
    handleToggleResponseAsciiArt,
    handleToggleOwnPost,
    handleUrlPress,
    handleUrlLongPress,
    handleCopyUrl,
    handleAddUrlNgRule,
    handleShareUrl,
  } = actions;

  const presentation = useThreadPresentation(runtime, core, actions);
  const {
    ngContentDat,
    negativeWarningCounts,
    responseAnchorTargetIndexes,
    responseReferenceCounts,
    responseIdentityIndex,
    wacchoiEnabled,
    getResponseDisplay,
    getResponseAlias,
    getResponseDisplayName,
    getBodyTokens,
    getMediaLinks,
    ownPostIndexes,
    replyToOwnPostIndexes,
    popupSearchHighlightColor,
    handleRevealWarningMedia,
    displayedDat,
    renderItem,
    searchListAnchorRequest,
    handleSearchAnchorSettled,
    handleSearchAnchorInterrupted,
    estimateResponseHeight,
    getPreparedItemHeight,
    getResponseFixedHeightAdjustment,
    getResponseLayoutCacheKey,
    itemLayoutCacheKeys,
    initialEstimatedItemHeights,
    handleInitialEstimatedItemHeightsReady,
    scrollbarSource,
  } = presentation;

  const scrollController = useThreadScrollController(runtime, core, presentation);
  const {
    handleJumpToResponse,
    handleListScroll,
    handleScrollbarScroll,
    handleScrollbarDragEnd,
    initialListTargetIndex,
    initialReadBoundaryTargetIndex,
    currentInitialListPosition,
    handleListLayout,
    handleListContentSizeChange,
    handleResponseContentSizeChange,
    handleItemLayoutMeasured,
    handleInitialListLoad,
    toggleSearch,
  } = scrollController;
  // 保存位置も移動先の指定もない初回は、描画済みの先頭レスを全文の解析前に表示できる。
  const canRevealInitialPreview =
    (initialCacheAbsent === true || props.offlineDatText !== undefined) &&
    initialResponseNumber === undefined &&
    initialReadBoundaryResponseNumber === undefined &&
    !initialHighlightQuery?.trim() &&
    currentInitialListPosition?.sourceReadPosition === null;

  const navigation = useThreadNavigation(runtime, core, loader, presentation);
  const {
    toggleThreadDisplay,
    handleJumpToFirst,
    handleJumpToLatest,
    edgeNavigationPanResponder,
    edgeNavigationGesture,
    refreshResponses,
    checkPullUpOverflow,
    handleThreadScrollBegin,
    handleWebThreadScroll,
    handleThreadScrollEnd,
    handleThreadScrollTouchStart,
    handleThreadScrollTouchRelease,
    handleThreadScrollTouchCancel,
    handleThreadMomentumBegin,
    handleThreadMomentumEnd,
    listFooter,
    showInitialRenderOverlay,
  } = navigation;
  const historySwipeAvailable =
    !props.tutorial &&
    !props.ephemeral &&
    !props.autoScrollCovered &&
    !popupState &&
    !responseActionTarget &&
    !linkActionTarget &&
    !composerVisible &&
    !threadActionMenuVisible &&
    !nextThreadSearchVisible &&
    !autoScrollSettingsVisible;
  const historySwipe = useHistorySwipe(
    interactionSettings.historySwipeMapping,
    interactionSettings.historySwipeDistance,
    historySwipeAvailable ? onBack : undefined,
    historySwipeAvailable ? props.onHistorySwipeForward : undefined,
    interactionSettings.edgeNavigationGestureEnabled ? interactionSettings.edgeNavigationGestureDistance : undefined,
  );
  const simultaneousListGesture = useMemo(
    () =>
      historySwipe.enabled ? Gesture.Simultaneous(edgeNavigationGesture, historySwipe.gesture) : edgeNavigationGesture,
    [edgeNavigationGesture, historySwipe],
  );
  const autoScrollAvailable = interactionSettings.threadFooterActions.includes("autoScroll") && !props.tutorial;
  // 一覧の検索結果には反映待ちがあるため、入力欄の値で開始時の条件を識別する。
  const autoScrollScope = useMemo(
    () => JSON.stringify([url, searchVisible, query, searchFilters, searchOrMode, searchRegexMode]),
    [url, searchVisible, query, searchFilters, searchOrMode, searchRegexMode],
  );
  const autoScroll = useThreadAutoScroll({
    scope: autoScrollScope,
    listRef,
    speed: interactionSettings.autoScrollSpeed,
    refreshIntervalSeconds: interactionSettings.autoScrollRefreshIntervalSeconds,
    treeMode,
    available: autoScrollAvailable,
    paused:
      Boolean(props.autoScrollCovered || popupState || responseActionTarget || linkActionTarget) ||
      composerVisible ||
      threadActionMenuVisible ||
      nextThreadSearchVisible ||
      autoScrollSettingsVisible ||
      Boolean(searchListAnchorRequest) ||
      showInitialRenderOverlay ||
      loading ||
      refreshing ||
      displayedDat.length === 0,
    canRefresh: !offline || Boolean(props.layoutTestRefreshDat),
    refresh: () => refreshResponses("stay", undefined, true),
  });
  // 空の検索欄では位置固定だけを解除し、検索終了時の復帰位置を残す。
  useEffect(() => {
    if (autoScroll.enabled && searchVisible && searchListAnchorRequest) {
      handleSearchAnchorInterrupted(searchListAnchorRequest.id, "user");
    }
  }, [autoScroll.enabled, searchVisible, searchListAnchorRequest, handleSearchAnchorInterrupted]);
  const setAutoScrollScope = autoScroll.setActiveScope;
  const handleThreadScroll = useCallback<typeof handleListScroll>(
    (event) => {
      handleListScroll(event);
      checkPullUpOverflow();
    },
    [checkPullUpOverflow, handleListScroll],
  );
  const stopAutoScrollOnDrag = useCallback<typeof handleThreadScrollBegin>(
    (event) => {
      setAutoScrollScope(null);
      handleThreadScrollBegin(event);
    },
    [handleThreadScrollBegin, setAutoScrollScope],
  );
  const stopAutoScrollOnWebScroll = useCallback(() => {
    setAutoScrollScope(null);
    handleWebThreadScroll();
  }, [handleWebThreadScroll, setAutoScrollScope]);
  /** 慣性とスクロール終了待ちを打ち切り、つまみへ操作を引き継ぐ。 */
  const handleScrollbarInteractionStart = useCallback(() => {
    setAutoScrollScope(null);
    if (listRef.current?.stopScrollbarMomentum()) core.cancelActiveScrollGesture();
  }, [core.cancelActiveScrollGesture, listRef, setAutoScrollScope]);
  const stopAutoScrollOnScrollbar = useCallback<typeof handleScrollbarScroll>(
    (...args) => {
      setAutoScrollScope(null);
      handleScrollbarScroll(...args);
    },
    [handleScrollbarScroll, setAutoScrollScope],
  );
  const toggleSimpleDisplay = () => toggleThreadDisplay("simpleResponseDisplay");
  const footerActions = createFooterActions(
    interactionSettings.threadFooterActions,
    interactionSettings.threadFooterActionWeights,
    (action) => {
      if (props.tutorial && (action === "compose" || action === "autoScroll" || action === "simple")) return undefined;
      switch (action) {
        case "refresh":
          return offline && !props.layoutTestRefreshDat
            ? undefined
            : {
                label: refreshing || loading ? "再試行" : "レス更新",
                icon: "refresh",
                onPress: () => void refreshResponses(interactionSettings.refreshPosition),
              };
        case "search":
          return {
            label: "検索",
            icon: "search",
            onPress: toggleSearch,
            active: searchVisible,
            disabled: loading || displayedDat.length === 0,
          };
        case "tree":
          return {
            label: treeMode ? "通常表示" : "ツリー表示",
            icon: "tree",
            onPress: () => toggleThreadDisplay("threadTreeMode"),
            onLongPress: props.tutorial ? undefined : toggleSimpleDisplay,
            accessibilityHint: props.tutorial ? undefined : "長押しでシンプル表示を切り替え",
            active: treeMode,
          };
        case "simple":
          return {
            label: "シンプル表示",
            icon: "simple",
            active: interactionSettings.simpleResponseDisplay,
            onPress: toggleSimpleDisplay,
          };
        case "first":
          return {
            label: "先頭へ",
            icon: "first",
            onPress: () => {
              setAutoScrollScope(null);
              handleJumpToFirst();
            },
            disabled: loading || displayedDat.length === 0,
          };
        case "latest":
          return {
            label: "末尾へ",
            icon: "latest",
            onPress: () => {
              setAutoScrollScope(null);
              handleJumpToLatest();
            },
            disabled: loading || displayedDat.length === 0,
          };
        case "autoScroll":
          return {
            label: autoScroll.waiting ? "末尾で待機" : autoScroll.enabled ? "スクロール停止" : "自動スクロール",
            accessibilityLabel: autoScroll.enabled
              ? autoScroll.waiting
                ? "自動スクロールを停止、末尾で待機中"
                : "自動スクロールを停止"
              : "自動スクロール",
            accessibilityHint: "長押しで速度とレス取得間隔を調整",
            icon: autoScroll.enabled ? "stop" : "autoScroll",
            active: autoScroll.enabled,
            disabled:
              !autoScroll.enabled && (!autoScrollAvailable || showInitialRenderOverlay || displayedDat.length === 0),
            onPress: () => setAutoScrollScope(autoScroll.enabled ? null : autoScrollScope),
            onLongPress: () => setAutoScrollSettingsVisible(true),
          };
        case "compose":
          return offline && !props.layoutTestPost
            ? undefined
            : {
                label: props.layoutTestPost ? "投稿を再現" : "書き込む",
                icon: "compose",
                primary: true,
                onPress: () => {
                  setComposerMessageInsertion(
                    props.layoutTestPost
                      ? { id: Date.now(), text: `>>${parsedDatRef.current.length}\n投稿後の既読線検証` }
                      : null,
                  );
                  setNextThreadDraft(null);
                  setComposerVisible(true);
                },
              };
      }
    },
  );
  const readingSurfaceColor = backgroundImageVisible
    ? withColorOpacity(palette.surface, DEFAULT_RESPONSE_SURFACE_OPACITY)
    : customColorsEnabled
      ? palette.surface
      : undefined;
  /** ポップアップを残したまま、表示中のレス操作ジェスチャーだけを終了する。 */
  const closeResponseActionMenu = () => {
    setResponseActionFlickGesture(null);
    setResponseActionTarget(null);
  };
  const responseActionMenuProps = {
    responseNumber: responseActionTarget?.index ?? null,
    id: responseActionTarget?.id ?? "",
    secondaryId: responseActionTarget?.secondaryId ?? "",
    wacchoi: responseActionTarget?.wacchoi ?? "",
    wacchoiEnabled,
    selectableText: responseActionTarget ? formatResponseForClipboard(responseActionTarget) : "",
    bodyIdentityCount: responseActionTarget
      ? Object.values(
          extractNgIdentityPatternsFromBody(
            responseActionTarget.body,
            parsedDat.flatMap((response) => [response.id, response.secondaryId]),
          ),
        ).flat().length
      : 0,
    aliasAvailable: Boolean(
      responseActionTarget?.wacchoi ||
        (responseActionTarget?.id && responseActionTarget.id !== "???") ||
        (responseActionTarget?.secondaryId && responseActionTarget.secondaryId !== "???"),
    ),
    flickMapping: interactionSettings.responseActionFlickMapping,
    flickGesture: responseActionFlickGesture,
    asciiArtEnabled: responseActionTarget
      ? (asciiArtOverrides.get(responseActionTarget.hash) ?? isAsciiArt(responseActionTarget.body))
      : false,
    ownPostMarked: responseActionTarget ? ownPostHashes.has(responseActionTarget.hash) : false,
    replyEnabled: !offline || props.layoutTestPost !== undefined,
    practiceMode: props.tutorial !== undefined,
    onReply: handleReplyToResponse,
    onCopy: handleCopyResponse,
    memoEnabled: !offline,
    onSaveMemo: handleSaveResponseMemo,
    onToggleOwnPost: handleToggleOwnPost,
    onAddNgRule: handleAddNgRule,
    onImportBodyIdentities: handleImportBodyIdentities,
    onOpenAliasSettings: handleOpenResponseAliasSettings,
    onToggleAsciiArt: handleToggleResponseAsciiArt,
    onFlickGestureHandled: () => setResponseActionFlickGesture(null),
    onClose: closeResponseActionMenu,
  };
  const popupTextColor = customColorsEnabled ? palette.text : undefined;
  const popupBodyStyle = useMemo(
    () =>
      createResponseBodyStyle(
        interactionSettings,
        isDark,
        popupTextColor === undefined ? undefined : { color: popupTextColor },
      ),
    [interactionSettings, isDark, popupTextColor],
  );
  let responsePopup = null;
  if (popupState) {
    const popupProps = {
      decelerationRate: getThreadScrollDecelerationRate(interactionSettings.threadScrollStopStrength),
      embedded: Platform.OS === "android",
      sourceResponseNumber: popupState.sourceResponseNumber,
      mediaSettings,
      getResponseDisplay,
      getResponseAlias,
      getResponseDisplayName,
      getBodyTokens,
      getMediaLinks,
      warningCounts: negativeWarningCounts,
      revealedWarningMediaUrls,
      ownPostIndexes,
      replyToOwnPostIndexes,
      responseReferenceCounts,
      responseAnchorTargetIndexes,
      responseIdentityIndex,
      deferMediaPreviews,
      searchQuery: activeSearchHighlightQuery,
      searchOrMode,
      searchRegexMode: activeSearchRegexMode,
      searchHighlightColor: popupSearchHighlightColor,
      responseBodyStyle: popupBodyStyle,
      responseHeaderFontSize: interactionSettings.responseHeaderFontSize,
      responseHeaderLineHeight: interactionSettings.responseHeaderLineHeight,
      onAnchorPress: handlePopupAnchorPress,
      onIdentityPress: handlePopupIdentityPress,
      onUrlPress: handleUrlPress,
      onUrlLongPress: handleUrlLongPress,
      onRevealWarningMedia: handleRevealWarningMedia,
      onResponseLongPress: handlePopupResponseLongPress,
      onResponseLongPressMove: handleResponseLongPressMove,
      onResponseLongPressEnd: handleResponseLongPressEnd,
      onResponseLongPressCancel: handleResponseLongPressCancel,
      gestureOverlay: <ResponseActionMenu {...responseActionMenuProps} embedded />,
      interactionEnabled: responseActionTarget === null,
      onGestureClose: closeResponseActionMenu,
      onJumpToResponse: handleJumpToResponse,
      canGoBack: popupHistory.length > 1,
      onBack: handlePopupBack,
      onClose: handlePopupClose,
    };
    responsePopup =
      popupState.type === "tree" ? (
        <Popup
          {...popupProps}
          items={ngContentDat}
          targets={popupState.targets}
          title={popupState.title}
          initialScrollToEnd={popupState.initialScrollToEnd}
          position={null}
        />
      ) : (
        <IdentityPostsPopup
          key={`${popupState.identityKind}:${popupState.key}:${popupState.sourceResponseNumber ?? "start"}`}
          {...popupProps}
          kind={popupState.identityKind}
          value={popupState.value}
          items={getResponsesByIdentity(responseIdentityIndex, popupState.identityKind, popupState.key)}
        />
      );
    // Androidでは種類をまたいでも同じDialogを維持し、開き直しで背後のスレッドが露出するのを防ぐ。
    if (popupProps.embedded) {
      responsePopup = (
        <Modal
          visible
          transparent
          hardwareAccelerated
          animationType="none"
          onRequestClose={popupProps.interactionEnabled ? popupProps.onBack : popupProps.onGestureClose}
        >
          {responsePopup}
        </Modal>
      );
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: URLの切り替え時に手動取得の許可を破棄する。
  const previewRequests = useMemo(() => new ThreadPreviewRequests(), [url]);
  const screen = (
    <OuterThemedSafeAreaView
      allowBackgroundImage
      style={[
        styles.screen,
        isDark && styles.screenDark,
        applySurfaceTheme && { backgroundColor: backgroundImageVisible ? "transparent" : palette.background },
      ]}
    >
      <AppHeader
        title={title}
        renderTitleContent={(width) =>
          searchVisible ? (
            <ThreadSearchFilters width={width} selected={searchFilters} onToggle={toggleSearchFilter} />
          ) : null
        }
        isThreadTitle
        cacheAndroidDrawing={Platform.OS === "android"}
        onTitleLayoutReady={props.onPresentationReady}
        onOpenMenu={onOpenMenu}
        menuEnabled={!props.tutorial}
        onToggleSearch={toggleSearch}
        onOpenActions={offline ? undefined : () => setThreadActionMenuVisible(true)}
        onBack={onBack}
        searchActive={searchVisible}
        searchEnabled={!props.tutorial}
      />
      {searchVisible && (
        <ThreadSearchPanel
          boardUrl={boardUrl}
          boardName={boardName}
          inputRef={searchInputRef}
          query={query}
          orMode={searchOrMode}
          regexMode={searchRegexMode}
          regexError={searchRegexError}
          backgroundColor={readingSurfaceColor}
          onChangeQuery={updateSearchQuery}
          onChangeOrMode={setSearchOrMode}
          onChangeRegexMode={changeSearchRegexMode}
          onSelectFavorite={applyFavoriteSearch}
        />
      )}
      <FooterWorkspace
        actions={footerActions}
        cacheAndroidFooterDrawing={Platform.OS === "android"}
        displayMode={interactionSettings.footerDisplayMode}
      >
        <View
          style={[
            styles.listContainer,
            props.tutorial?.step === "longPress" && { borderWidth: 2, borderColor: palette.link },
            isDark && styles.listContainerDark,
            applySurfaceTheme && { backgroundColor: backgroundImageVisible ? "transparent" : palette.surface },
          ]}
          onLayout={handleListLayout}
        >
          {currentInitialListPosition?.url === url && viewportLayoutObserved && (
            <View
              style={[styles.listRow, interactionSettings.threadScrollbarSide === "left" && styles.listRowReversed]}
            >
              <View
                {...(Platform.OS === "web" && interactionSettings.edgeNavigationGestureEnabled
                  ? edgeNavigationPanResponder.panHandlers
                  : undefined)}
                onTouchCancel={finishUncapturedEdgeNavigationGesture}
                onTouchEnd={finishUncapturedEdgeNavigationGesture}
                style={styles.listGestureSurface}
              >
                <IgnoreHistorySwipeContext.Provider value={historySwipe.ignoreTouch}>
                  <ThreadVirtualizedList
                    ref={listRef}
                    anchorRequest={searchListAnchorRequest}
                    scrollToStartKey={presentation.searchResultIdentity}
                    data={displayedDat}
                    decelerationRate={getThreadScrollDecelerationRate(interactionSettings.threadScrollStopStrength)}
                    drawDistance={threadDrawDistance}
                    estimatedItemHeight={estimateResponseHeight}
                    getPreparedItemHeight={getPreparedItemHeight}
                    getItemMountCost={getResponseCellMountCost}
                    mayRenderItemBodyInChunks={mayRenderResponseBodyInChunks}
                    mayRenderItemMedia={mayRenderResponseMedia}
                    getItemFixedHeightAdjustment={getResponseFixedHeightAdjustment}
                    readBoundaryAnchor={presentation.readBoundaryAnchor}
                    getItemLayoutCacheKey={getResponseLayoutCacheKey}
                    itemLayoutCacheKeys={itemLayoutCacheKeys}
                    initialEstimatedItemHeights={initialEstimatedItemHeights}
                    initialDataReady={!loading || canRevealInitialPreview}
                    keyExtractor={keyExtractor}
                    retainedItemsResetKey={`${treeMode ? "tree" : "normal"}:${interactionSettings.simpleResponseDisplay}`}
                    ListFooterComponent={listFooter}
                    renderItem={renderItem}
                    initialScrollIndex={
                      !searchOpenedRef.current &&
                      initialListTargetIndex > 0 &&
                      initialListTargetIndex < displayedDat.length
                        ? initialListTargetIndex
                        : undefined
                    }
                    initialViewportHeight={viewportHeight}
                    initialScrollOffsetWithinItem={
                      !searchOpenedRef.current && currentInitialListPosition?.viewPosition === 0
                        ? currentInitialListPosition.offsetWithinResponse
                        : undefined
                    }
                    initialScrollReferenceIndex={
                      !searchOpenedRef.current &&
                      currentInitialListPosition?.viewPosition === 0 &&
                      initialReadBoundaryTargetIndex >= 0
                        ? initialReadBoundaryTargetIndex
                        : undefined
                    }
                    initialScrollReferenceViewportOffset={
                      !searchOpenedRef.current && currentInitialListPosition?.viewPosition === 0
                        ? (currentInitialListPosition.readBoundaryViewportOffset ?? undefined)
                        : undefined
                    }
                    onScroll={handleThreadScroll}
                    onScrollBeginDrag={stopAutoScrollOnDrag}
                    onMomentumScrollBegin={handleThreadMomentumBegin}
                    onMomentumScrollEnd={handleThreadMomentumEnd}
                    onScrollEndDrag={handleThreadScrollEnd}
                    onScrollTouchRelease={handleThreadScrollTouchRelease}
                    onScrollTouchCancel={handleThreadScrollTouchCancel}
                    onScrollTouchStart={handleThreadScrollTouchStart}
                    onWebUserScrollStart={Platform.OS === "web" ? stopAutoScrollOnWebScroll : undefined}
                    onContentSizeChange={handleListContentSizeChange}
                    onAnchorInterrupted={handleSearchAnchorInterrupted}
                    onAnchorSettled={handleSearchAnchorSettled}
                    onContentEndNavigationSnapshotChange={handleContentEndNavigationSnapshotChange}
                    onContentEndStateChange={handleContentEndStateChange}
                    onItemLayoutMeasured={handleItemLayoutMeasured}
                    onLoad={handleInitialListLoad}
                    onInitialEstimatedItemHeightsReady={handleInitialEstimatedItemHeightsReady}
                    onResponseContentSizeChange={handleResponseContentSizeChange}
                    onVisibleRangeChanged={handleVisibleRangeChanged}
                    pullUpRefreshDistance={interactionSettings.pullUpRefreshDistance}
                    scrollEnabled={responseActionTarget === null}
                    scrollEventThrottle={16}
                    showsVerticalScrollIndicator={!interactionSettings.threadScrollbarEnabled}
                    simultaneousGesture={simultaneousListGesture}
                  />
                </IgnoreHistorySwipeContext.Provider>
              </View>
              {interactionSettings.threadScrollbarEnabled ? (
                <ThreadResponseScrollbar
                  ref={activityScrollbarRef}
                  autoScrolling={autoScroll.enabled && !autoScroll.waiting}
                  width={interactionSettings.threadScrollbarWidth}
                  side={interactionSettings.threadScrollbarSide}
                  positionKey={url}
                  positionReady={initialScrollbarPositionReady}
                  trackTapEnabled={interactionSettings.threadScrollbarTrackTapEnabled}
                  stationaryTouchSlop={interactionSettings.threadScrollbarStationaryTouchSlop}
                  source={scrollbarSource}
                  markerUpdateKey={parsedDat}
                  onInteractionStart={handleScrollbarInteractionStart}
                  onScrollToIndex={stopAutoScrollOnScrollbar}
                  onDragEnd={handleScrollbarDragEnd}
                />
              ) : null}
            </View>
          )}
          {refreshing ? (
            <ActivityIndicator
              accessibilityLabel="レスを更新中"
              color={customColorsEnabled ? palette.link : isDark ? "#93c5fd" : "#2563eb"}
              pointerEvents="none"
              size="small"
              style={styles.refreshIndicator}
            />
          ) : null}
          {showInitialRenderOverlay ? (
            <View
              ref={initialRenderOverlayRef}
              accessibilityLabel="レスを表示する準備中"
              style={[
                styles.initialRenderOverlay,
                isDark && styles.initialRenderOverlayDark,
                readingSurfaceColor !== undefined && { backgroundColor: readingSurfaceColor },
              ]}
            >
              <InitialThreadLoadingIndicator
                key={url}
                color={customColorsEnabled ? palette.link : isDark ? "#93c5fd" : "#2563eb"}
              />
            </View>
          ) : null}
        </View>
      </FooterWorkspace>

      {popupState === null ? <ResponseActionMenu {...responseActionMenuProps} embedded /> : null}

      {!offline ? (
        <ThreadActionMenu
          visible={threadActionMenuVisible}
          boardUrl={boardUrl}
          title={title}
          rating={props.rating}
          onRate={props.onRate}
          onOpenNgSettings={props.onOpenNgSettings}
          nextThreadDisabled={parsedDat.length === 0}
          onCreateNextThread={handlePrepareNextThread}
          onSearchNextThread={() => setNextThreadSearchVisible(true)}
          onSearchBoardResponses={onOpenBoardResponseSearch}
          onClose={() => setThreadActionMenuVisible(false)}
        />
      ) : null}

      {!offline ? (
        <NextThreadSearchModal
          visible={nextThreadSearchVisible}
          currentTitle={title}
          currentThreadUrl={url}
          boardUrl={boardUrl}
          responses={parsedDat}
          onOpenThread={(candidate) =>
            onOpenBoardUrl({
              type: "thread",
              boardUrl: candidate.boardUrl,
              threadUrl: candidate.url,
              threadKey: candidate.key,
            })
          }
          onClose={() => setNextThreadSearchVisible(false)}
        />
      ) : null}

      {responsePopup}
      {/* 操作モーダルを後に置き、元のポップアップと投稿下書きを保持する。 */}
      <LinkActionMenu
        url={linkActionTarget?.url ?? null}
        onCopy={handleCopyUrl}
        onAddNgRule={handleAddUrlNgRule}
        onShare={handleShareUrl}
        onClose={() => setLinkActionTarget(null)}
      />

      {!offline || props.layoutTestPost ? (
        <PostComposer
          simulatePost={props.layoutTestPost?.submit}
          practiceHint={props.tutorial ? TUTORIAL_INSTRUCTIONS.compose.body : undefined}
          visible={composerVisible}
          boardUrl={boardUrl}
          boardName={boardName}
          threadUrl={nextThreadDraft ? undefined : url}
          threadTitle={nextThreadDraft ? undefined : title}
          baselineResponseCount={parsedDat.length}
          messageInsertion={composerMessageInsertion}
          initialThreadDraft={nextThreadDraft}
          uploadSettings={uploadSettings}
          mediaSettings={mediaSettings}
          interactionSettings={interactionSettings}
          onSaveUploadSettings={onSaveUploadSettings}
          onClose={() => setComposerVisible(false)}
          onPosted={(persistence) => {
            props.tutorial?.onEvent("posted");
            const createdNextThread = nextThreadDraft !== null;
            const postedThreadUrl = url;
            const responseCountBeforePost = parsedDatRef.current.length;
            setComposerVisible(false);
            setComposerMessageInsertion(null);
            setNextThreadDraft(null);
            if (createdNextThread) void persistence;
            else {
              const transition = reducePostedResponseEndSession(postedResponseEndSessionRef.current, {
                currentResponseCount: responseCountBeforePost,
                type: "post-accepted",
                url: postedThreadUrl,
              });
              postedResponseEndSessionRef.current = transition.state;
              setPostedResponseSessionRevision((current) => current + 1);
              const session = transition.state.session;
              if (session) {
                postedResponseRefreshContextRef.current = {
                  persistence,
                  sessionId: session.id,
                  url: postedThreadUrl,
                };
              }
              for (const effect of transition.effects) postedResponseEffectRef.current(effect);
            }
          }}
        />
      ) : null}

      {error ? (
        <TransientErrorBadge message={errorSummary ?? "スレッドを開けませんでした"} onDismiss={dismissError} />
      ) : null}
      {autoScrollSettingsVisible ? (
        <ThreadAutoScrollSettingsModal
          settings={interactionSettings}
          onClose={(changes) => {
            setAutoScrollSettingsVisible(false);
            if (changes) props.onSaveAutoScrollSettings?.(changes);
          }}
        />
      ) : null}
      {!error && refreshNotice ? (
        <TransientErrorBadge
          key={refreshNotice.id}
          durationMs={2_500}
          message={refreshNotice.message}
          onDismiss={dismissRefreshNotice}
          tone="neutral"
        />
      ) : null}
    </OuterThemedSafeAreaView>
  );
  return (
    <ThreadPreviewRequestsContext.Provider value={previewRequests}>{screen}</ThreadPreviewRequestsContext.Provider>
  );
}
