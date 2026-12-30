/** 掲示板・板・スレッドの画面遷移とホーム画面の構成を担当する。 */
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";
import { BoardActionMenu } from "@/components/board/BoardActionMenu";
import { BoardScreenActionMenu } from "@/components/board/BoardScreenActionMenu";
import { TransientErrorBadge } from "@/components/common/TransientErrorBadge";
import { useTransientErrorState } from "@/components/common/useTransientErrorState";
import { createHomeFooterActions } from "@/components/home/createHomeFooterActions";
import { HomeCommonDialogs } from "@/components/home/HomeCommonDialogs";
import { HomeListWorkspace } from "@/components/home/HomeListWorkspace";
import type {
  BoardListView,
  NextThreadSearchTarget,
  OpenedThread,
  ThreadSortDirection,
} from "@/components/home/homeScreenTypes";
import { restoreHomeSettingsBackup } from "@/components/home/restoreHomeSettingsBackup";
import { useFavoriteBoards } from "@/components/home/useFavoriteBoards";
import { useHomeBackgroundDatSettings } from "@/components/home/useHomeBackgroundDatSettings";
import { useHomeBackHandler } from "@/components/home/useHomeBackHandler";
import { useHomeCatalogActions } from "@/components/home/useHomeCatalogActions";
import { useHomeCatalogRequests } from "@/components/home/useHomeCatalogRequests";
import { useHomeDialogs } from "@/components/home/useHomeDialogs";
import { useHomeDisplaySettings } from "@/components/home/useHomeDisplaySettings";
import { useHomeHistoryActions } from "@/components/home/useHomeHistoryActions";
import { useHomeLayoutTest } from "@/components/home/useHomeLayoutTest";
import { useHomeListData } from "@/components/home/useHomeListData";
import { useHomeStartup } from "@/components/home/useHomeStartup";
import { useHomeStoredSettings } from "@/components/home/useHomeStoredSettings";
import { useHomeThreadListActions } from "@/components/home/useHomeThreadListActions";
import { useHomeThreadNavigation } from "@/components/home/useHomeThreadNavigation";
import { useHomeWordMarkers } from "@/components/home/useHomeWordMarkers";
import { useThreadFavorites } from "@/components/home/useThreadFavorites";
import { useThreadHistoryRefresh } from "@/components/home/useThreadHistoryRefresh";
import { useHistorySwipe } from "@/components/navigation/useHistorySwipe";
import { NgRuleManager } from "@/components/ng/NgRuleManager";
import { PostComposer } from "@/components/post/PostComposer";
import { SourceManager } from "@/components/source/SourceManager";
import { useAppThemeSettings } from "@/components/theme/AppThemeProvider";
import { ArchiveManagerModal } from "@/components/thread/ArchiveManagerModal";
import { BoardResponseSearchModal } from "@/components/thread/BoardResponseSearchModal";
import { BoardWordMarkerProvider } from "@/components/thread/BoardWordMarkerProvider";
import { NextThreadSearchModal } from "@/components/thread/NextThreadSearchModal";
import { ResponseAliasRuleManager } from "@/components/thread/ResponseAliasRuleManager";
import { ThreadInteractionTimingProvider } from "@/components/thread/ThreadInteractionTimingContext";
import { type ThreadActionTarget, ThreadListActionMenu } from "@/components/thread/ThreadListActionMenu";
import ThreadScreen from "@/components/thread/ThreadScreen";
import { useBindTutorialSettings, useTutorialBlockingSetup } from "@/components/tutorial/TutorialProvider";
import { getBoardDisplayName, mergeBoardOptions } from "@/functions/board/boardDisplay";
import { stopBoardUpdateSound, watchBoardUpdateSoundLifecycle } from "@/functions/board/boardUpdateSound";
import type { BoardThreadBaseline } from "@/functions/board/boardUpdateSoundPolicy";
import { isFavoriteBoard, saveFavoriteBoardsAsTop } from "@/functions/board/favoriteBoards";
import type { Board, BoardCategory } from "@/functions/board/fetchBoards";
import { loadBoardMenuCache } from "@/functions/common/navigationCache";
import { threadTitleNgSeed } from "@/functions/ng/threadTitleNgSeed";
import type { SettingsBackupSnapshot } from "@/functions/settings/settingsBackup";
import type { BbsSource } from "@/functions/source/sourceStorage";
import type { Thread } from "@/functions/thread/fetchThreads";
import type { ThreadHistoryEntry } from "@/functions/thread/threadCache";
import { getThreadFavorite } from "@/functions/thread/threadFavorites";
import { setThreadLayoutTraceEnabled } from "@/functions/thread/threadLayoutTrace";
import { shouldEnableThreadLayoutTrace } from "@/functions/thread/threadLayoutTracePolicy";
import { resolveThreadPresentationLayers } from "@/functions/thread/threadPresentationLayers";

/**
 * 掲示板、板、スレッドを順に選択して閲覧するホーム画面。
 * @returns 現在の選択状態に対応する一覧またはスレッド画面。
 */
export default function HomeScreen() {
  const tutorialBlockingSetup = useTutorialBlockingSetup();
  const { dismissError, error, errorSummary, reportError } = useTransientErrorState();
  const favorites = useThreadFavorites(reportError);
  const { replaceThemeSettings } = useAppThemeSettings();
  const {
    mediaSettings,
    mediaSettingsQueue,
    updateMediaSettings,
    interactionSettings,
    interactionSettingsQueue,
    updateInteractionSettings,
  } = useHomeDisplaySettings(reportError);
  useBindTutorialSettings({
    settings: interactionSettings,
    onSave: updateInteractionSettings,
    load: interactionSettingsQueue.reload,
  });
  const {
    uploadSettings,
    uploadSettingsQueue,
    updateUploadSettings,
    ngRules,
    ngRulesQueue,
    updateNgRules,
    responseAliases,
    responseAliasesQueue,
    updateResponseAliases,
  } = useHomeStoredSettings(reportError);
  const { wordMarkerSettings, wordMarkerQueue, updateWordMarkerSettings } = useHomeWordMarkers(reportError);
  const { backgroundDatSettings, applyBackgroundDatSettings } = useHomeBackgroundDatSettings(reportError);
  const [boardListView, setBoardListView] = useState<BoardListView>("source");
  const [activeSource, setActiveSource] = useState<BbsSource | null>(null);
  const [categories, setCategories] = useState<BoardCategory[]>([]);
  const [cachedBoardOptions, setCachedBoardOptions] = useState<Board[]>([]);
  const [board, setBoard] = useState<Board | null>(null);
  const [threads, setThreads] = useState<Thread[]>([]);
  const boardThreadBaselineRef = useRef<BoardThreadBaseline | null>(null);
  useEffect(watchBoardUpdateSoundLifecycle, []);
  useEffect(() => {
    if (!board?.url) return;
    return () => stopBoardUpdateSound();
  }, [board?.url]);
  const [threadSortDirection, setThreadSortDirection] = useState<ThreadSortDirection>("descending");
  const [threadMomentumNow, setThreadMomentumNow] = useState(Date.now);
  const [threadHistory, setThreadHistory] = useState<ThreadHistoryEntry[]>([]);
  const [threadHistoryResolved, setThreadHistoryResolved] = useState(false);
  const [threadHistoryLatestResponseCounts, setThreadHistoryLatestResponseCounts] = useState(
    () => new Map<string, number>(),
  );
  const [thread, setThread] = useState<OpenedThread | null>(null);
  const initialDatRequestRef = useRef<OpenedThread["initialDatRequest"]>(undefined);
  useEffect(() => () => initialDatRequestRef.current?.cancel(), []);
  useEffect(() => {
    const request = thread?.initialDatRequest;
    return () => {
      request?.cancel();
      if (initialDatRequestRef.current === request) initialDatRequestRef.current = undefined;
    };
  }, [thread?.initialDatRequest]);
  const [threadPresentationReady, setThreadPresentationReady] = useState(false);
  const [boardActionTarget, setBoardActionTarget] = useState<Board | null>(null);
  const [threadActionTarget, setThreadActionTarget] = useState<ThreadActionTarget | null>(null);
  const [nextThreadSearchTarget, setNextThreadSearchTarget] = useState<NextThreadSearchTarget | null>(null);
  const [query, setQuery] = useState("");
  const [searchOrMode, setSearchOrMode] = useState(false);
  const dialogs = useHomeDialogs();
  const {
    managerVisible,
    setManagerVisible,
    managerInitialSection,
    setManagerInitialSection,
    ngManagerVisible,
    ngRuleSeed,
    aliasManagerVisible,
    responseAliasSeed,
    memoPadVisible,
    setMemoPadVisible,
    uploadHistoryVisible,
    setUploadHistoryVisible,
    archiveVisible,
    setArchiveMode,
    boardResponseSearchVisible,
    setBoardResponseSearchVisible,
    boardScreenActionMenuVisible,
    setBoardScreenActionMenuVisible,
    menuVisible,
    setMenuVisible,
    disclaimerMenuVisible,
    setDisclaimerMenuVisible,
    licenseMenuVisible,
    setLicenseMenuVisible,
    userPolicyMenuVisible,
    setUserPolicyMenuVisible,
    openBoardSettings,
    openNgSettings,
    openAliasSettings,
    openNgSettingsWithSeed,
    openAliasSettingsForResponse,
    closeNgSettings,
    closeAliasSettings,
  } = dialogs;
  const {
    responseLayoutTestOptions,
    layoutTestReturnThreadRef,
    updateLayoutTestNgRules,
    updateLayoutTestAliases,
    updateLayoutTestDisplaySettings,
    openResponseLayoutTest,
  } = useHomeLayoutTest({
    thread,
    setThread,
    setManagerVisible,
    setMenuVisible,
    setThreadPresentationReady,
    interactionSettings,
  });

  const [searchVisible, setSearchVisible] = useState(false);
  const [composerVisible, setComposerVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const {
    favoriteBoards,
    favoriteBoardsQueue,
    toggleBoardFavorite,
    moveBoardFavorite,
    deleteBoardFavorite,
    refreshFavoriteBoardNames,
  } = useFavoriteBoards(reportError);
  const { sourceRequest, boardRequest, historyRequest, cancelCatalogLoads } = useHomeCatalogRequests();

  const refreshThreadHistory = useThreadHistoryRefresh(setThreadHistory);

  const { openSource, openBoard, refreshThreads, refreshBoards, refreshThreadHistoryResponseCounts } =
    useHomeCatalogActions({
      board,
      activeSource,
      threadHistory,
      boardThreadBaselineRef,
      sourceRequest,
      boardRequest,
      historyRequest,
      setBoardListView,
      setActiveSource,
      setBoard,
      setThreadPresentationReady,
      setThread,
      setThreads,
      setLoading,
      setRefreshing,
      setCategories,
      setThreadHistory,
      setThreadHistoryLatestResponseCounts,
      setThreadMomentumNow,
      setQuery,
      dismissError,
      reportError,
      refreshFavoriteBoardNames,
    });
  const {
    sources,
    sourcesQueue,
    invalidateStartupSelection,
    favoriteBoardsAsTop,
    setFavoriteBoardsAsTop,
    threadSortMode,
    applyThreadSortMode,
    threadListView,
    waitForThreadSortSaves,
    updateThreadSortMode,
    selectThreadListView,
  } = useHomeStartup({
    refreshThreadHistory,
    setThreadHistoryResolved,
    favoriteBoardsQueue,
    setLoading,
    setManagerVisible,
    setActiveSource,
    setBoardListView,
    openSource,
    reportError,
  });

  useEffect(() => {
    setThreadLayoutTraceEnabled(
      shouldEnableThreadLayoutTrace(interactionSettings.developerMode, interactionSettings.threadLayoutTraceEnabled),
    );
  }, [interactionSettings.developerMode, interactionSettings.threadLayoutTraceEnabled]);

  useEffect(() => {
    if (!managerVisible && !ngManagerVisible && !aliasManagerVisible) return;
    let active = true;
    Promise.all(sources.map((source) => loadBoardMenuCache(source.menuUrl).catch(() => null))).then((caches) => {
      if (!active) return;
      const cachedBoards = caches.flatMap((cache) => cache?.data.flatMap((category) => category.boards) ?? []);
      setCachedBoardOptions(mergeBoardOptions(cachedBoards));
    });
    return () => {
      active = false;
    };
  }, [aliasManagerVisible, managerVisible, ngManagerVisible, sources]);

  /** お気に入り板一覧を表示し、板・スレッドの選択を解除する。 */
  const showFavoriteBoards = useCallback(() => {
    cancelCatalogLoads();
    setBoardListView("favorites");
    setBoard(null);
    setThreadPresentationReady(false);
    setThread(null);
    setThreads([]);
    boardThreadBaselineRef.current = null;
    setQuery("");
    dismissError();
    setLoading(false);
    setRefreshing(false);
  }, [cancelCatalogLoads, dismissError]);

  /** お気に入り板一覧を起動時のTOPにする設定を保存する。 */
  const updateFavoriteBoardsAsTop = async (enabled: boolean) => {
    await saveFavoriteBoardsAsTop(enabled);
    invalidateStartupSelection();
    setFavoriteBoardsAsTop(enabled);
    if (!board && !thread && enabled) showFavoriteBoards();
  };

  /**
   * 掲示板設定を保存し、必要な場合だけ選択中の掲示板データを読み直す。
   * @param nextSources 保存する掲示板設定。
   * @param options 並べ替えなど、再取得を省略できる操作の指定。
   */
  const updateSources = async (nextSources: BbsSource[], options?: { refreshActive?: boolean }) => {
    await sourcesQueue.update(nextSources, sources);
    invalidateStartupSelection();
    const nextActive = nextSources.find((source) => source.id === activeSource?.id) ?? nextSources[0] ?? null;
    if (options?.refreshActive === false) {
      setActiveSource(nextActive);
      return;
    }
    if (boardListView === "favorites") {
      setActiveSource(nextActive);
      if (!nextActive) setCategories([]);
      return;
    }
    if (nextActive) await openSource(nextActive);
    else {
      cancelCatalogLoads();
      setActiveSource(null);
      setCategories([]);
      setBoard(null);
      setLoading(false);
      setRefreshing(false);
    }
  };

  /** 保存キューの同期と端末専用値の保護を伴ってバックアップを復元する。 */
  const importSettingsBackup = (snapshot: SettingsBackupSnapshot) =>
    restoreHomeSettingsBackup(snapshot, {
      queues: {
        sources: sourcesQueue,
        favorites: favoriteBoardsQueue,
        media: mediaSettingsQueue,
        interaction: interactionSettingsQueue,
        upload: uploadSettingsQueue,
        ng: ngRulesQueue,
        aliases: responseAliasesQueue,
        wordMarkers: wordMarkerQueue,
      },
      beforeRestore: () => {
        invalidateStartupSelection();
        cancelCatalogLoads();
        setLoading(false);
        setRefreshing(false);
      },
      waitForOtherSaves: waitForThreadSortSaves,
      replaceThemeSettings,
      applyFavoriteTop: setFavoriteBoardsAsTop,
      applyBackground: applyBackgroundDatSettings,
      applySort: applyThreadSortMode,
      applySources: async (savedSources) => {
        const nextSource = savedSources.find((source) => source.id === activeSource?.id) ?? savedSources[0] ?? null;
        setActiveSource(nextSource);
        setCategories([]);
        setQuery("");
        if (nextSource) await openSource(nextSource);
        else {
          setBoardListView("source");
          setBoard(null);
          setThreadPresentationReady(false);
          setThread(null);
          setThreads([]);
          boardThreadBaselineRef.current = null;
        }
      },
    });

  /** 選択した板のsubject.txtを取得してスレッド一覧を表示する。 */
  const {
    filteredBoardItems,
    filteredThreads,
    backgroundDatTargetThreadUrls,
    filteredFavoriteBoards,
    threadHistoryByUrl,
    boardResponseSearchBoard,
    visitedBoardKeys,
    boardResponseSearchThreads,
    knownBoards,
    knownBoardUrls,
  } = useHomeListData({
    query,
    searchOrMode,
    categories,
    board,
    threads,
    ngRules,
    threadSortMode,
    threadSortDirection,
    threadMomentumNow,
    backgroundDatSettings,
    favoriteBoards,
    threadHistory,
    thread,
    cachedBoardOptions,
    boardResponseSearchVisible,
  });
  const {
    openOnlineThread,
    openBulletinBoardUrl,
    openSelectedBoard,
    goBackToBoard,
    goForward,
    canGoForward,
    clearForwardHistory,
    closeThread,
    handleThreadResponseCountChange,
    openArchivedThread,
    openBoardResponseSearchResult,
  } = useHomeThreadNavigation({
    threadHistoryResolved,
    threadHistoryByUrl,
    thread,
    initialDatRequestRef,
    setThreadPresentationReady,
    setThread,
    knownBoards,
    openBoard,
    setBoard,
    setThreads,
    boardThreadBaselineRef,
    dismissError,
    boardRequest,
    setThreadMomentumNow,
    cancelCatalogLoads,
    setQuery,
    setLoading,
    setRefreshing,
    layoutTestReturnThreadRef,
    setManagerInitialSection,
    setManagerVisible,
    setArchiveMode,
    refreshThreadHistory,
    threads,
    board,
    query,
    searchVisible,
    searchOrMode,
    setSearchOrMode,
    setSearchVisible,
    boardResponseSearchBoard,
    setBoardResponseSearchVisible,
  });

  /** 昇順・降順を切り替えてスレッド一覧へ即時反映する。 */
  const toggleThreadSortDirection = useCallback(() => {
    setThreadSortDirection((current) => (current === "descending" ? "ascending" : "descending"));
  }, []);

  /** 一覧の入力が変わらないスレッド表示中は、背面一覧の再描画を発生させない。 */
  const openListedThread = useCallback(
    (item: Thread) => {
      if (board) openOnlineThread({ ...item, boardUrl: board.url });
    },
    [board, openOnlineThread],
  );
  /** 選択板の情報を付けてスレッドの長押しメニューを開く。 */
  const openListedThreadAction = useCallback(
    (item: Thread) => {
      if (board) setThreadActionTarget({ ...item, boardUrl: board.url });
    },
    [board],
  );

  const threadActionHasHistory = threadActionTarget !== null && threadHistoryByUrl.has(threadActionTarget.url);
  const { threadActionBusy, moveThreadToArchive, deleteThreadListHistory } = useHomeThreadListActions({
    target: threadActionTarget,
    hasHistory: threadActionHasHistory,
    setTarget: setThreadActionTarget,
    setThreadHistory,
    setArchiveMode,
    dismissError,
    reportError,
  });

  /** 長押ししたスレッドのタイトルと板を初期値としてNG設定画面を開く。 */
  const openNgSettingsForThreadTitle = () => {
    const target = threadActionTarget;
    const targetBoardUrl = target?.boardUrl ?? board?.url;
    if (!target) return;
    setThreadActionTarget(null);
    openNgSettingsWithSeed(threadTitleNgSeed(target.title, targetBoardUrl));
  };

  /** 一覧または閲覧履歴の長押し対象を引き継いで次スレ検索を開く。 */
  const openNextThreadSearchForTarget = () => {
    const target = threadActionTarget;
    const boardUrl = target?.boardUrl ?? board?.url;
    if (!target || !boardUrl || threadActionBusy) return;
    setThreadActionTarget(null);
    setNextThreadSearchTarget({ ...target, boardUrl });
  };
  const {
    historySelectionMode,
    setHistorySelectionMode,
    selectedHistoryUrls,
    historyRefreshing,
    openHistory,
    closeHistory,
    refreshHistoryFromFooter,
    openHistoryThread,
    deleteSelectedThreadHistory,
    toggleHistorySelection,
    toggleAllHistorySelection,
    cancelHistorySelection,
  } = useHomeHistoryActions({
    setMenuVisible,
    setSearchVisible,
    setQuery,
    selectThreadListView,
    refreshThreadHistory,
    refreshThreadHistoryResponseCounts,
    reportError,
    openOnlineThread,
    threadHistory,
    setThreadHistory,
    setThreadHistoryLatestResponseCounts,
  });

  const listScope = JSON.stringify([activeSource?.id, boardListView, threadListView]);
  const previousListScopeRef = useRef(listScope);
  useEffect(() => {
    if (previousListScopeRef.current === listScope) return;
    previousListScopeRef.current = listScope;
    clearForwardHistory();
  }, [clearForwardHistory, listScope]);
  const listSwipeAvailable = !thread && !historySelectionMode;
  const listHistorySwipe = useHistorySwipe(
    interactionSettings.historySwipeMapping,
    interactionSettings.historySwipeDistance,
    listSwipeAvailable && board && threadListView !== "history" ? goBackToBoard : undefined,
    listSwipeAvailable && canGoForward ? goForward : undefined,
  );

  useHomeBackHandler({
    managerVisible,
    sources,
    setManagerVisible,
    ngManagerVisible,
    closeNgSettings,
    aliasManagerVisible,
    closeAliasSettings,
    disclaimerMenuVisible,
    setDisclaimerMenuVisible,
    licenseMenuVisible,
    setLicenseMenuVisible,
    userPolicyMenuVisible,
    setUserPolicyMenuVisible,
    boardActionTarget,
    setBoardActionTarget,
    threadActionTarget,
    threadActionBusy,
    setThreadActionTarget,
    nextThreadSearchTarget,
    setNextThreadSearchTarget,
    uploadHistoryVisible,
    setUploadHistoryVisible,
    memoPadVisible,
    setMemoPadVisible,
    archiveVisible,
    setArchiveMode,
    boardResponseSearchVisible,
    setBoardResponseSearchVisible,
    boardScreenActionMenuVisible,
    setBoardScreenActionMenuVisible,
    menuVisible,
    setMenuVisible,
    composerVisible,
    setComposerVisible,
    searchVisible,
    setSearchVisible,
    setQuery,
    historySelectionMode,
    cancelHistorySelection,
    thread,
    board,
    showBoardList: goBackToBoard,
  });

  /** 検索欄を開閉し、閉じる場合は検索語を消去する。 */
  const toggleSearch = () => {
    setSearchVisible((visible) => {
      if (visible) setQuery("");
      return !visible;
    });
  };

  /** タイトル計測まで保持した一覧から、準備済みスレッドへ同一Reactコミットで切り替える。 */
  const revealThreadOverlay = useCallback(() => {
    setThreadPresentationReady(true);
  }, []);
  const threadPresentationLayers = resolveThreadPresentationLayers(thread !== null, threadPresentationReady);

  /** 背面の一覧を保持したまま、前面の表示層だけで操作対象を受け取る。 */
  const renderThreadListActions = (active: boolean) => (
    <ThreadListActionMenu
      key={`thread-action:${threadActionTarget?.url ?? "closed"}`}
      thread={active ? threadActionTarget : null}
      rating={threadActionTarget ? getThreadFavorite(favorites.ratings, threadActionTarget.url) : 0}
      onRate={(level) => {
        if (threadActionTarget) favorites.setRating(threadActionTarget.url, level);
        setThreadActionTarget(null);
      }}
      hasHistory={threadActionHasHistory}
      busy={threadActionBusy}
      onMoveToArchive={() => void moveThreadToArchive()}
      onDeleteHistory={() => void deleteThreadListHistory()}
      onSearchNextThread={openNextThreadSearchForTarget}
      onAddTitleNg={openNgSettingsForThreadTitle}
      onClose={() => {
        if (!threadActionBusy) setThreadActionTarget(null);
      }}
    />
  );

  /** 開いている板と、レイアウト検証時の一時ルールを設定画面へ渡す。 */
  const renderRuleManagers = (active: boolean, boardUrl: string | null, layoutTest?: OpenedThread["layoutTest"]) => (
    <>
      <NgRuleManager
        visible={active && ngManagerVisible}
        rules={layoutTest?.ngRules ?? ngRules}
        boards={knownBoards}
        boardUrl={boardUrl}
        seed={ngRuleSeed}
        onSave={layoutTest ? updateLayoutTestNgRules : updateNgRules}
        onClose={closeNgSettings}
      />
      <ResponseAliasRuleManager
        visible={active && aliasManagerVisible}
        rules={layoutTest?.aliases ?? responseAliases}
        boards={knownBoards}
        boardUrl={boardUrl}
        seed={responseAliasSeed}
        onSave={layoutTest ? updateLayoutTestAliases : updateResponseAliases}
        onClose={closeAliasSettings}
      />
    </>
  );

  // 連続操作では描画を待たず最新の設定を使い、検証スレッドの変更は端末へ書き込まない。
  const getThreadSettings = () => thread?.layoutTest?.displaySettings ?? interactionSettingsQueue.getCurrent();
  const saveThreadSettings = thread?.layoutTest ? updateLayoutTestDisplaySettings : updateInteractionSettings;

  const threadOverlay = thread ? (
    <View
      key={thread.navigationKey ?? thread.url}
      style={[
        homeScreenStyles.threadOverlay,
        !threadPresentationLayers.showThreadOverlay && homeScreenStyles.hiddenThreadOverlay,
      ]}
    >
      <ThreadInteractionTimingProvider delayMs={interactionSettings.threadActionLongPressDelay}>
        <BoardWordMarkerProvider boardUrl={thread.boardUrl} settings={wordMarkerSettings}>
          <ThreadScreen
            autoScrollCovered={
              menuVisible ||
              managerVisible ||
              ngManagerVisible ||
              aliasManagerVisible ||
              memoPadVisible ||
              uploadHistoryVisible ||
              archiveVisible ||
              boardResponseSearchVisible ||
              disclaimerMenuVisible ||
              licenseMenuVisible ||
              userPolicyMenuVisible
            }
            title={thread.title}
            url={thread.url}
            boardUrl={thread.boardUrl}
            boardName={getBoardDisplayName(thread.boardUrl, knownBoards)}
            offlineDatText={thread.archivedContent?.datText}
            layoutTestRefreshDat={thread.layoutTest?.refreshDat}
            layoutTestPost={thread.layoutTest?.post}
            initialReadBoundaryResponseNumber={
              thread.layoutTest?.post ? 24 : thread.layoutTest?.refreshDat ? 7 : undefined
            }
            initialCacheAbsent={thread.initialCacheAbsent}
            initialDatRequest={thread.initialDatRequest}
            initialResponseNumber={thread.initialResponseNumber}
            initialHighlightQuery={thread.initialHighlightQuery}
            initialHighlightOrMode={thread.initialHighlightOrMode}
            initialHighlightRegexMode={thread.initialHighlightRegexMode}
            mediaSettings={mediaSettings}
            interactionSettings={thread.layoutTest?.displaySettings ?? interactionSettings}
            onToggleThreadDisplay={(key) => {
              const settings = getThreadSettings();
              const enabled = !settings[key];
              void saveThreadSettings({ ...settings, [key]: enabled }).catch(() =>
                reportError("レスの表示モードを保存できませんでした", "もう一度切り替えてください。"),
              );
              return enabled;
            }}
            onSaveAutoScrollSettings={(changes) => {
              void saveThreadSettings({ ...getThreadSettings(), ...changes }).catch(() =>
                reportError("自動スクロールの設定を保存できませんでした", "もう一度設定してください。"),
              );
            }}
            uploadSettings={uploadSettings}
            ngRules={thread.layoutTest?.ngRules ?? ngRules}
            responseAliases={thread.layoutTest?.aliases ?? responseAliases}
            knownBoardUrls={knownBoardUrls}
            onPresentationReady={revealThreadOverlay}
            onBack={closeThread}
            onHistorySwipeForward={canGoForward ? goForward : undefined}
            rating={getThreadFavorite(favorites.ratings, thread.url)}
            onRate={(level) => favorites.setRating(thread.url, level)}
            onOpenMenu={() => setMenuVisible(true)}
            onOpenBoardResponseSearch={() => setBoardResponseSearchVisible(true)}
            onOpenBoardUrl={openBulletinBoardUrl}
            onOpenNgSettings={openNgSettingsWithSeed}
            onOpenAliasSettings={openAliasSettingsForResponse}
            onSaveUploadSettings={updateUploadSettings}
            onResponseCountChange={handleThreadResponseCountChange}
          />
        </BoardWordMarkerProvider>
      </ThreadInteractionTimingProvider>
      <HomeCommonDialogs
        active={true}
        dialogs={dialogs}
        uploadSettings={uploadSettings}
        mediaSettings={mediaSettings}
      />
      {renderThreadListActions(true)}
      {renderRuleManagers(true, thread.boardUrl, thread.layoutTest)}
    </View>
  ) : null;

  const isHistoryListView = threadListView === "history";
  const { threadListFooterActions, boardListFooterActions } = createHomeFooterActions({
    threadListView,
    historyRefreshing,
    refreshHistoryFromFooter,
    interactionSettings,
    board,
    closeHistory,
    openHistory,
    toggleSearch,
    searchVisible,
    refreshing,
    refreshThreads,
    loading,
    setComposerVisible,
    boardListView,
    activeSource,
    refreshBoards,
  });

  return (
    <>
      <HomeListWorkspace
        threadOpen={thread !== null}
        showList={threadPresentationLayers.showRetainedList}
        isHistoryListView={isHistoryListView}
        loading={loading}
        listHistorySwipe={listHistorySwipe}
        footer={{
          actions: threadListFooterActions ?? boardListFooterActions ?? [],
          displayMode: interactionSettings.footerDisplayMode,
        }}
        header={{
          title: isHistoryListView
            ? "閲覧履歴"
            : (board?.name ??
              (boardListView === "favorites" ? "お気に入り板" : `${activeSource?.name ?? "掲示板"} 板一覧`)),
          onOpenMenu: () => setMenuVisible(true),
          onToggleSearch: toggleSearch,
          onOpenActions: isHistoryListView
            ? historySelectionMode
              ? cancelHistorySelection
              : threadHistory.length > 0
                ? () => setHistorySelectionMode(true)
                : undefined
            : board
              ? () => setBoardScreenActionMenuVisible(true)
              : undefined,
          sortToggle: isHistoryListView
            ? { favoriteOrder: favorites.favoriteOrder, onChange: favorites.setFavoriteOrder }
            : undefined,
          actionText: isHistoryListView ? (historySelectionMode ? "完了" : "選択削除") : undefined,
          actionDestructive: isHistoryListView && !historySelectionMode,
          onBack: !isHistoryListView && board ? goBackToBoard : undefined,
          searchActive: searchVisible,
          searchEnabled: !isHistoryListView,
        }}
        sourceSwitcher={{
          sources,
          activeSourceId: activeSource?.id,
          favoritesSelected: boardListView === "favorites",
          onSelectFavorites: () => {
            clearForwardHistory();
            showFavoriteBoards();
          },
          onSelectSource: (source) => {
            clearForwardHistory();
            void openSource(source);
          },
        }}
        search={{
          visible: searchVisible,
          placeholder: board ? "スレッドを検索" : "板を検索",
          query,
          setQuery,
          searchOrMode,
          setSearchOrMode,
        }}
        boardLists={{
          activeSource,
          board,
          boardListView,
          favoriteBoards,
          filteredBoardItems,
          filteredFavoriteBoards,
          filteredThreads,
          interactionSettings,
          loading,
          query,
          refreshing,
          searchOrMode,
          ratings: favorites.ratings,
          threadHistoryByUrl,
          backgroundDatTargetThreadUrls,
          threadMomentumNow,
          threadSortDirection,
          threadSortMode,
          visitedBoardKeys,
          onOpenBoard: openSelectedBoard,
          onOpenBoardAction: setBoardActionTarget,
          onOpenThread: openListedThread,
          onOpenThreadAction: openListedThreadAction,
          onRefreshBoards: refreshBoards,
          onRefreshThreads: refreshThreads,
          onToggleThreadSortDirection: toggleThreadSortDirection,
          onUpdateThreadSortMode: updateThreadSortMode,
        }}
        history={{
          ratings: favorites.ratings,
          favoriteOrder: favorites.favoriteOrder,
          entries: threadHistory,
          latestResponseCounts: threadHistoryLatestResponseCounts,
          onOpenThread: openHistoryThread,
          onLongPressThread: setThreadActionTarget,
          selectionMode: historySelectionMode,
          selectedUrls: selectedHistoryUrls,
          onToggleSelection: toggleHistorySelection,
          onToggleSelectAll: toggleAllHistorySelection,
          onCancelSelection: cancelHistorySelection,
          onDeleteSelected: deleteSelectedThreadHistory,
          onRefresh: refreshThreadHistoryResponseCounts,
        }}
      >
        {board && (
          <PostComposer
            visible={thread === null && composerVisible}
            boardUrl={board.url}
            boardName={board.name}
            uploadSettings={uploadSettings}
            mediaSettings={mediaSettings}
            interactionSettings={interactionSettings}
            onSaveUploadSettings={updateUploadSettings}
            onClose={() => setComposerVisible(false)}
            onPosted={() => {
              setComposerVisible(false);
              refreshThreads();
            }}
          />
        )}

        <HomeCommonDialogs
          active={thread === null}
          dialogs={dialogs}
          uploadSettings={uploadSettings}
          mediaSettings={mediaSettings}
        />
        {renderRuleManagers(thread === null, board?.url ?? null)}
        {renderThreadListActions(thread === null)}
        <BoardActionMenu
          board={thread === null ? boardActionTarget : null}
          favorite={boardActionTarget ? isFavoriteBoard(favoriteBoards, boardActionTarget.url) : false}
          onToggleFavorite={() => {
            const target = boardActionTarget;
            setBoardActionTarget(null);
            if (target) void toggleBoardFavorite(target);
          }}
          onClose={() => setBoardActionTarget(null)}
        />
        {error ? (
          <TransientErrorBadge message={errorSummary ?? "処理を完了できませんでした"} onDismiss={dismissError} />
        ) : null}
      </HomeListWorkspace>
      {boardResponseSearchBoard ? (
        <BoardResponseSearchModal
          visible={boardResponseSearchVisible}
          boardUrl={boardResponseSearchBoard.url}
          boardName={boardResponseSearchBoard.name}
          threads={boardResponseSearchThreads}
          searchHighlightColor={interactionSettings.searchHighlightColor}
          onClose={() => setBoardResponseSearchVisible(false)}
          onOpenResult={openBoardResponseSearchResult}
        />
      ) : null}
      <BoardScreenActionMenu
        visible={boardScreenActionMenuVisible}
        board={board}
        listViewSwitchLabel={isHistoryListView ? "現在の板" : "閲覧履歴"}
        onSwitchListView={isHistoryListView ? closeHistory : openHistory}
        onSearchBoardResponses={() => setBoardResponseSearchVisible(true)}
        onOpenBoardSettings={openBoardSettings}
        onOpenNgSettings={openNgSettings}
        onOpenAliasSettings={openAliasSettings}
        onClose={() => setBoardScreenActionMenuVisible(false)}
      />
      {nextThreadSearchTarget ? (
        <NextThreadSearchModal
          visible
          currentTitle={nextThreadSearchTarget.title}
          currentThreadUrl={nextThreadSearchTarget.url}
          boardUrl={nextThreadSearchTarget.boardUrl}
          responses={undefined}
          onOpenThread={(candidate) => {
            openBulletinBoardUrl({
              type: "thread",
              boardUrl: candidate.boardUrl,
              threadUrl: candidate.url,
              threadKey: candidate.key,
            });
          }}
          onClose={() => setNextThreadSearchTarget(null)}
        />
      ) : null}
      {threadOverlay}
      {/* 閲覧中だけ索引を引き継ぎ、アーカイブを閉じたら解放する。 */}
      {archiveVisible || thread?.archivedContent !== undefined ? (
        <ArchiveManagerModal
          visible={archiveVisible}
          restoring={dialogs.archiveMode === "return"}
          onClose={() => setArchiveMode(null)}
          onOpenThread={openArchivedThread}
        />
      ) : null}
      <SourceManager
        visible={managerVisible && !tutorialBlockingSetup}
        initialSection={managerInitialSection}
        initialBoardUrl={thread?.boardUrl ?? board?.url ?? null}
        sources={sources}
        boards={knownBoards}
        favoriteBoards={favoriteBoards}
        favoriteBoardsAsTop={favoriteBoardsAsTop}
        mediaSettings={mediaSettings}
        interactionSettings={thread?.layoutTest?.displaySettings ?? interactionSettings}
        uploadSettings={uploadSettings}
        ngRules={ngRules}
        wordMarkerSettings={wordMarkerSettings}
        onSaveWordMarkerSettings={updateWordMarkerSettings}
        threadSortMode={threadSortMode}
        requiredSourceSetup={sources.length === 0}
        onSave={updateSources}
        onMoveFavoriteBoard={moveBoardFavorite}
        onDeleteFavoriteBoard={deleteBoardFavorite}
        onSaveFavoriteBoardsAsTop={updateFavoriteBoardsAsTop}
        onSaveMediaSettings={updateMediaSettings}
        onSaveInteractionSettings={saveThreadSettings}
        onSaveUploadSettings={updateUploadSettings}
        onImportSettingsBackup={importSettingsBackup}
        onBackgroundDatSettingsChange={applyBackgroundDatSettings}
        responseLayoutTestOptions={responseLayoutTestOptions}
        onOpenResponseLayoutTest={openResponseLayoutTest}
        onClose={() => setManagerVisible(false)}
      />
    </>
  );
}

const homeScreenStyles = StyleSheet.create({
  hiddenThreadOverlay: { opacity: 0 },
  threadOverlay: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 1,
  },
});
