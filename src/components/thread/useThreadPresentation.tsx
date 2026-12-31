/** レスの表示モデルを、描画に必要な状態と操作から構成する。 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Platform } from "react-native";
import { useAppTheme, useAppThemeSurfaceSettings } from "@/components/theme/AppThemeProvider";
import { applyAnchorTargetLimit, type typeParseDat } from "@/functions/dat/parseDat";
import { extractMediaLinks, type MediaLink } from "@/functions/media/mediaUrl";
import { compileNgRules, createNgMatchesByIndex, filterNgResponses } from "@/functions/ng/ngRuleApplication";
import { createResponseTree, type TreeResponse } from "@/functions/thread/createResponseTree";
import { createDisplayedResponseLookup } from "@/functions/thread/displayedResponseCache";
import { formatResponseBodyForDisplay } from "@/functions/thread/formatResponseBodyForDisplay";
import { getCollapsedResponseBody } from "@/functions/thread/longResponseCollapse";
import { getResponseAliasName } from "@/functions/thread/responseAliasStorage";
import { findResponseIndexesReferringToTargets, shouldIgnoreResponseAnchors } from "@/functions/thread/responseAnchor";
import { splitResponseBodyIntoRenderChunks } from "@/functions/thread/responseBodyRenderChunks";
import { getInitialResponseBodyRenderCount } from "@/functions/thread/responseBodyRenderProgress";
import { tokenizeResponseBody } from "@/functions/thread/responseBodyTokens";
import { estimateResponseBodyHeight } from "@/functions/thread/responseHeightEstimate";
import {
  getResponseIdentityOccurrence,
  getResponseDisplayName as resolveResponseDisplayName,
} from "@/functions/thread/responseIdentity";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { getOrCreateThreadPresentationContentModels } from "@/functions/thread/threadPresentationContentModels";
import { supportsNativeResponseSurfaceOcclusion } from "./NativeThreadScrollPlaceholder";
import { ReadBoundaryMarker } from "./ReadBoundaryMarker";
import { ResponseItem, type ResponseItemProps } from "./ResponseItem";
import { getThreadBodyTopMargin } from "./responseBodyStyle";
import { getResponseContentWidth, getResponseTreeIndent, READ_MARKER_ESTIMATED_HEIGHT } from "./responseCellLayout";
import { mayHaveResponseMedia } from "./responseCellPreparation";
import type { ResponseDisplay } from "./responseContentTypes";
import { createResponseRenderTheme, type ResponseRenderTheme } from "./responseRenderTheme";
import type { CommitResponseLayout } from "./ThreadVirtualizedList.types";
import { applyRepostLayout, TreeRepost } from "./TreeRepost";
import {
  getPopupBodyTokens,
  getThreadPresentationLazyCache,
  rememberThreadLazyCacheEntry,
  syncBodyTokenContext,
} from "./threadPresentationLazyCache";
import type {
  ThreadPresentationActionsDependencies,
  ThreadPresentationCoreDependencies,
  ThreadPresentationRuntimeDependencies,
} from "./threadScreenDependencies";
import { useThreadResponseLayout } from "./useThreadResponseLayout";
import { useThreadSearchRestore } from "./useThreadSearchRestore";
import { useThreadSearchResults } from "./useThreadSearchResults";
import { useThreadTreeUpdates } from "./useThreadTreeUpdates";
import type { ReadBoundaryAnchor } from "./visibleReadBoundary";

/** 引用の準備完了で新着セルを表示済みにしない。 */
const ignoreRepostReady = () => {};

/** URLを持たないレスや折りたたみ中のレスで共有する空のメディア一覧。 */
const EMPTY_MEDIA_LINKS: readonly MediaLink[] = [];
const EMPTY_REVEALED_URLS: ReadonlySet<string> = new Set();
const EMPTY_EXPANDED_LONG_RESPONSES: ReadonlySet<string> = new Set();

/**
 * NG・検索・ツリーを反映したレス表示モデルとセル描画を構成する。
 * @param runtime この処理が利用する画面状態と参照。
 * @param core 検索・閲覧位置の基礎操作。
 * @param actions レスとリンクに対する利用者操作。
 * @returns 仮想リストとスクロール制御が利用する表示モデル。
 */
export function useThreadPresentation(
  runtime: ThreadPresentationRuntimeDependencies,
  core: ThreadPresentationCoreDependencies,
  actions: ThreadPresentationActionsDependencies,
) {
  const {
    isDark,
    url,
    boardUrl,
    mediaSettings,
    interactionSettings,
    ngRules,
    deferMediaPreviews,
    initialRenderReady,
    loading,
    parsedDat: storedDat,
    boardDefaultName,
    setPopupHistory,
    searchOrMode,
    renderedSearchActive,
    activeSearchHighlightQuery,
    activeSearchRegexMode,
    asciiArtOverrides,
    responseAliasMap,
    revealedNgIndexes,
    setRevealedNgIndexes,
    revealedWarningMediaUrls,
    setRevealedWarningMediaUrls,
    ownPostHashes,
    treeMode,
    viewportWidth,
    storedReadPosition,
    refreshedReadBoundaryResponseNumber,
    initialReadBoundaryResponseNumber,
    listRef,
    searchTreeLookupRef,
    normalDisplayedDatCacheRef,
    displayedDatRef,
    bodyTokenCacheRef,
    mediaLinkCacheRef,
    readMarkerResponseNumberRef,
    readBoundaryResponseNumberRef,
    readBoundaryMarkerLayoutRef,
    responseBodyLayoutsRef,
    firstVisibleListIndexRef,
    lastVisibleListIndexRef,
    refreshingRef,
    postedResponseEndSessionRef,
    postedResponseDispatchRef,
  } = runtime;
  const { updateActivityScrollbarMetrics, mediaGestureTouchHandlers } = core;
  const {
    handlePress,
    handleIdentityPress,
    handleResponseLongPress,
    handleResponseLongPressMove,
    handleResponseLongPressEnd,
    handleResponseLongPressCancel,
    getDetectedAsciiArt,
    knownBoardUrlSet,
    handleUrlPress,
    handleUrlLongPress,
  } = actions;
  const { backgroundImageVisible, customColorsEnabled, palette } = useAppTheme();
  const { responseSurfaceOpacity } = useAppThemeSurfaceSettings();
  const responseRenderTheme = useMemo<ResponseRenderTheme>(
    () =>
      createResponseRenderTheme({
        backgroundImageVisible,
        customColorsEnabled,
        isDark,
        palette,
        responseSurfaceOpacity,
        settings: interactionSettings,
      }),
    [backgroundImageVisible, customColorsEnabled, interactionSettings, isDark, palette, responseSurfaceOpacity],
  );
  const targetLimit = interactionSettings.anchorTargetLimitEnabled ? interactionSettings.anchorTargetLimit : 0;
  const parsedDat = useMemo(() => applyAnchorTargetLimit(storedDat, targetLimit), [storedDat, targetLimit]);
  const compiledNgRules = useMemo(() => compileNgRules(ngRules, boardUrl), [boardUrl, ngRules]);
  const ngMatchesByIndex = useMemo(() => {
    const startedAt = performance.now();
    const matches = createNgMatchesByIndex(parsedDat, compiledNgRules);
    traceThreadLayout("ng-model-build", {
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      responseCount: parsedDat.length,
      ruleCount: compiledNgRules.length,
    });
    return matches;
  }, [compiledNgRules, parsedDat]);
  const ngFilteredDat = useMemo(
    () => filterNgResponses(parsedDat, ngMatchesByIndex, "hide"),
    [ngMatchesByIndex, parsedDat],
  );
  const readBoundaryResponseNumber =
    refreshedReadBoundaryResponseNumber ??
    initialReadBoundaryResponseNumber ??
    (storedReadPosition?.url === url ? (storedReadPosition.position?.responseNumber ?? null) : null);
  readBoundaryResponseNumberRef.current = readBoundaryResponseNumber;
  useLayoutEffect(() => {
    const session = postedResponseEndSessionRef.current.session;
    if (
      session?.phase !== "boundary" ||
      session.responseCount === null ||
      readBoundaryResponseNumber !== session.responseCount
    ) {
      return;
    }
    postedResponseDispatchRef.current({
      responseCount: session.responseCount,
      sessionId: session.id,
      type: "read-boundary-applied",
    });
  }, [readBoundaryResponseNumber, postedResponseEndSessionRef.current.session, postedResponseDispatchRef.current]);
  const readMarkerResponseNumber = useMemo(() => {
    if (readBoundaryResponseNumber === null || readBoundaryResponseNumber >= parsedDat.length || renderedSearchActive) {
      return null;
    }
    return ngFilteredDat.find((item) => item.index > readBoundaryResponseNumber)?.index ?? null;
  }, [ngFilteredDat, renderedSearchActive, parsedDat.length, readBoundaryResponseNumber]);
  readMarkerResponseNumberRef.current = readMarkerResponseNumber;
  const showReadMarkerAtEnd = useMemo(
    () =>
      readBoundaryResponseNumber !== null &&
      parsedDat.length > 0 &&
      !renderedSearchActive &&
      readMarkerResponseNumber === null &&
      !ngFilteredDat.some((item) => item.index > readBoundaryResponseNumber),
    [ngFilteredDat, renderedSearchActive, parsedDat.length, readBoundaryResponseNumber, readMarkerResponseNumber],
  );
  const ngContentDat = useMemo(
    () => filterNgResponses(ngFilteredDat, ngMatchesByIndex, "tap-to-reveal", revealedNgIndexes),
    [ngFilteredDat, ngMatchesByIndex, revealedNgIndexes],
  );
  const contentModels = useMemo(() => {
    const startedAt = performance.now();
    const models = getOrCreateThreadPresentationContentModels(url, ngContentDat, boardDefaultName, targetLimit);
    traceThreadLayout("presentation-model-build", {
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      responseCount: ngContentDat.length,
    });
    return models;
  }, [boardDefaultName, ngContentDat, url, targetLimit]);
  const { negativeWarningCounts, responseAnchorTargetIndexes, responseIdentityIndex, responseReferenceCounts } =
    contentModels;
  const knownBodyWacchois = useMemo(
    () => new Set(responseIdentityIndex.wacchois.keys()),
    [responseIdentityIndex.wacchois],
  );
  const wacchoiEnabled = useMemo(() => parsedDat.some((item) => Boolean(item.wacchoi)), [parsedDat]);
  const { responseDisplays, responseRenderModels } = useMemo(() => getThreadPresentationLazyCache(url), [url]);
  const [longResponseExpansion, setLongResponseExpansion] = useState(() => ({
    url,
    hashes: EMPTY_EXPANDED_LONG_RESPONSES,
  }));
  const expandedLongResponses =
    longResponseExpansion.url === url ? longResponseExpansion.hashes : EMPTY_EXPANDED_LONG_RESPONSES;
  /** 展開状態をスクロール中の再マウントでも維持する。 */
  const expandLongResponse = useCallback(
    (hash: string) => {
      setLongResponseExpansion((current) => ({
        url,
        hashes: new Set(current.url === url ? current.hashes : EMPTY_EXPANDED_LONG_RESPONSES).add(hash),
      }));
    },
    [url],
  );
  const whitespaceSettings = useMemo(
    () => ({
      collapseLargeResponseBlankLineRuns: interactionSettings.collapseLargeResponseBlankLineRuns,
      trimResponseTrailingBlankLines: interactionSettings.trimResponseTrailingBlankLines,
      trimResponseLineEndWhitespace: interactionSettings.trimResponseLineEndWhitespace,
    }),
    [
      interactionSettings.collapseLargeResponseBlankLineRuns,
      interactionSettings.trimResponseLineEndWhitespace,
      interactionSettings.trimResponseTrailingBlankLines,
    ],
  );
  const whitespaceSettingsKey = [
    whitespaceSettings.collapseLargeResponseBlankLineRuns ? "collapse" : "keep-blank",
    whitespaceSettings.trimResponseTrailingBlankLines ? "trim-tail" : "keep-tail",
    whitespaceSettings.trimResponseLineEndWhitespace ? "trim-line-end" : "keep-line-end",
  ].join(":");
  /** 手動設定を優先し、本文を整形せずにAA表示の有無を返す。 */
  const getResponseAsciiArtEnabled = useCallback(
    (item: typeParseDat) => asciiArtOverrides.get(item.hash) ?? getDetectedAsciiArt(item),
    [asciiArtOverrides, getDetectedAsciiArt],
  );
  /** 本文が必要になったレスだけ空白を整形する。 */
  const getResponseDisplay = useCallback(
    (item: typeParseDat): ResponseDisplay => {
      const asciiArtEnabled = getResponseAsciiArtEnabled(item);
      const cached = responseDisplays.get(item.hash);
      if (
        cached?.sourceBody === item.body &&
        cached.asciiArtEnabled === asciiArtEnabled &&
        cached.whitespaceSettingsKey === whitespaceSettingsKey
      ) {
        return rememberThreadLazyCacheEntry(responseDisplays, item.hash, cached);
      }
      const display = {
        asciiArtEnabled,
        body: formatResponseBodyForDisplay(item.body, whitespaceSettings, asciiArtEnabled),
        sourceBody: item.body,
        whitespaceSettingsKey,
      };
      return rememberThreadLazyCacheEntry(responseDisplays, item.hash, display);
    },
    [getResponseAsciiArtEnabled, responseDisplays, whitespaceSettings, whitespaceSettingsKey],
  );
  /** 名前の省略判定を通常一覧・ポップアップ・高さ推定で共有する。 */
  const getResponseDisplayName = useCallback(
    (item: typeParseDat) =>
      resolveResponseDisplayName(item, interactionSettings.hideDefaultResponseName, boardDefaultName),
    [interactionSettings.hideDefaultResponseName, boardDefaultName],
  );
  /** 現在の板でレスへ表示する登録名を、識別子の優先順に解決する。 */
  const getResponseAlias = useCallback(
    (item: typeParseDat) => getResponseAliasName(responseAliasMap, item),
    [responseAliasMap],
  );
  /** 表示または未実測高の算出で必要になったレスだけ、メディアURLを抽出する。 */
  const getMediaLinks = useCallback(
    (item: typeParseDat): readonly MediaLink[] => {
      if (!mayHaveResponseMedia(item)) return EMPTY_MEDIA_LINKS;
      const cached = mediaLinkCacheRef.current.get(item.hash);
      if (cached?.body === item.body) {
        return rememberThreadLazyCacheEntry(mediaLinkCacheRef.current, item.hash, cached).links;
      }
      const links = extractMediaLinks(item.body);
      rememberThreadLazyCacheEntry(mediaLinkCacheRef.current, item.hash, { body: item.body, links });
      return links;
    },
    [mediaLinkCacheRef],
  );
  /**
   * 本文を解析し、認識対象の板URL・ﾜｯﾁｮｲと表示本文が一致する間は分割済みの描画単位を再利用する。
   * @param item キャッシュキーにハッシュを用いるレス。
   * @param displayBody 空白整形と長文の折りたたみを反映した本文。
   * @param asciiArtEnabled AAとして本文を描画するか。
   * @returns ポップアップ用の全文トークンと一覧の段階描画用ブロック。
   */
  const getBodyTokenCacheEntry = useCallback(
    (item: typeParseDat, displayBody: string, asciiArtEnabled: boolean) => {
      const cache = bodyTokenCacheRef.current;
      syncBodyTokenContext(cache, responseRenderModels, knownBoardUrlSet, knownBodyWacchois);
      const cached = cache.entries.get(item.hash);
      if (
        cached?.body === displayBody &&
        cached.targetLimit === targetLimit &&
        cached.asciiArtEnabled === asciiArtEnabled
      ) {
        return rememberThreadLazyCacheEntry(cache.entries, item.hash, cached);
      }
      const bodyChunks =
        Platform.OS === "android" && !asciiArtEnabled ? splitResponseBodyIntoRenderChunks(displayBody) : [displayBody];
      const ignoreAnchors = shouldIgnoreResponseAnchors(item.body, targetLimit);
      const chunks = bodyChunks.map((chunk) =>
        tokenizeResponseBody(chunk, knownBoardUrlSet, knownBodyWacchois, targetLimit, ignoreAnchors),
      );
      const entry = { asciiArtEnabled, body: displayBody, chunks, targetLimit };
      return rememberThreadLazyCacheEntry(cache.entries, item.hash, entry);
    },
    [bodyTokenCacheRef, responseRenderModels, knownBoardUrlSet, knownBodyWacchois, targetLimit],
  );
  /** ポップアップも一覧と同じ遅延キャッシュから本文トークンを取得する。 */
  const getBodyTokens = useCallback(
    (item: typeParseDat) => {
      const display = getResponseDisplay(item);
      return getPopupBodyTokens(getBodyTokenCacheEntry(item, display.body, display.asciiArtEnabled));
    },
    [getBodyTokenCacheEntry, getResponseDisplay],
  );
  const bodyTopMargin = getThreadBodyTopMargin(interactionSettings);
  /**
   * セルの描画・可視AAの高さ調整で共用するモデルを、必要になったレスだけ準備する。
   * @param item 描画対象のレス。
   * @param responseBodyWidth 外枠と余白を除いた本文幅（dp）。
   * @returns 表示本文、描画ブロック、メディアと段階描画中の推定高。
   */
  const getResponseRenderModel = useCallback(
    (item: typeParseDat, responseBodyWidth: number) => {
      // 前回と同じ表示条件なら整形済み本文の取得・長文の再走査を省く。
      const collapseThreshold =
        interactionSettings.longResponseCollapseEnabled && !expandedLongResponses.has(item.hash)
          ? interactionSettings.longResponseThreshold
          : null;
      syncBodyTokenContext(bodyTokenCacheRef.current, responseRenderModels, knownBoardUrlSet, knownBodyWacchois);
      const cached = responseRenderModels.get(item.hash);
      if (
        cached?.sourceBody === item.body &&
        cached.targetLimit === targetLimit &&
        cached.whitespaceSettingsKey === whitespaceSettingsKey &&
        cached.collapseThreshold === collapseThreshold &&
        cached.asciiArtEnabled === getResponseAsciiArtEnabled(item) &&
        cached.responseBodyWidth === responseBodyWidth &&
        cached.bodyFontSize === interactionSettings.responseBodyFontSize &&
        cached.bodyLineHeight === interactionSettings.responseBodyLineHeight &&
        cached.bodyTopMargin === bodyTopMargin
      ) {
        return rememberThreadLazyCacheEntry(responseRenderModels, item.hash, cached);
      }
      const { asciiArtEnabled, body: fullBody } = getResponseDisplay(item);
      const collapsedBody = collapseThreshold === null ? null : getCollapsedResponseBody(fullBody, collapseThreshold);
      const displayBody = collapsedBody ?? fullBody;
      const bodyTokenChunks = getBodyTokenCacheEntry(item, displayBody, asciiArtEnabled).chunks;
      const model = {
        collapseThreshold,
        whitespaceSettingsKey,
        targetLimit,
        asciiArtEnabled,
        longResponseCollapsed: collapsedBody !== null,
        bodyFontSize: interactionSettings.responseBodyFontSize,
        bodyLineHeight: interactionSettings.responseBodyLineHeight,
        bodyTokenChunks,
        bodyTopMargin,
        displayBody,
        estimatedBodyHeight:
          bodyTokenChunks.length > 1
            ? estimateResponseBodyHeight(
                displayBody,
                responseBodyWidth,
                // AAは分割しないため、複数ブロックの推定に縮小行高は不要。
                false,
                undefined,
                interactionSettings.responseBodyFontSize,
                interactionSettings.responseBodyLineHeight,
                bodyTopMargin,
              )
            : 0,
        mediaLinks: collapsedBody === null ? getMediaLinks(item) : EMPTY_MEDIA_LINKS,
        responseBodyWidth,
        sourceBody: item.body,
      };
      return rememberThreadLazyCacheEntry(responseRenderModels, item.hash, model);
    },
    [
      getBodyTokenCacheEntry,
      getMediaLinks,
      getResponseDisplay,
      getResponseAsciiArtEnabled,
      whitespaceSettingsKey,
      expandedLongResponses,
      interactionSettings.longResponseCollapseEnabled,
      interactionSettings.longResponseThreshold,
      interactionSettings.responseBodyFontSize,
      interactionSettings.responseBodyLineHeight,
      bodyTopMargin,
      bodyTokenCacheRef,
      knownBoardUrlSet,
      knownBodyWacchois,
      responseRenderModels,
      targetLimit,
    ],
  );
  const ownPostIndexes = useMemo(() => {
    const indexes = new Set<number>();
    if (ownPostHashes.size) {
      for (const item of parsedDat) if (ownPostHashes.has(item.hash)) indexes.add(item.index);
    }
    return indexes;
  }, [ownPostHashes, parsedDat]);
  const visibleOwnPostTargets = useMemo(
    () =>
      ownPostIndexes.size
        ? ngContentDat.filter((item) => ownPostIndexes.has(item.index)).map((item) => item.index)
        : [],
    [ngContentDat, ownPostIndexes],
  );

  /** 解析済み安価を再利用し、自分のレスを1件以上参照しているレス番号を抽出する。 */
  const replyToOwnPostIndexes = useMemo(
    () => findResponseIndexesReferringToTargets(ngFilteredDat, ownPostIndexes),
    [ngFilteredDat, ownPostIndexes],
  );
  const popupSearchHighlightColor = responseRenderTheme.searchHighlightColor;
  /** タップ解除型のNGレスを、現在のスレッドを閉じるまで表示する。 */
  const handleRevealNg = useCallback(
    (responseNumber: number) => {
      setRevealedNgIndexes((current) => {
        if (current.has(responseNumber)) return current;
        const next = new Set(current);
        next.add(responseNumber);
        return next;
      });
    },
    [setRevealedNgIndexes],
  );

  /** タップして表示を許可したURLを共有し、後から注意報告が増えても再び隠さない。 */
  const handleRevealWarningMedia = useCallback(
    (mediaUrl: string) => {
      setRevealedWarningMediaUrls((current) => {
        if (current.has(mediaUrl)) return current;
        const next = new Set(current);
        next.add(mediaUrl);
        return next;
      });
    },
    [setRevealedWarningMediaUrls],
  );

  /** 「ここまで読んだ」から、このスレッドで自分が投稿したレス一覧を開く。 */
  const handleOpenOwnPosts = useCallback(() => {
    if (visibleOwnPostTargets.length === 0) return;
    setPopupHistory([
      {
        type: "tree",
        targets: visibleOwnPostTargets,
        initialScrollToEnd: true,
        title: `自分のレス（${visibleOwnPostTargets.length}件）`,
      },
    ]);
  }, [visibleOwnPostTargets, setPopupHistory]);

  /** レス内位置の保存時に既読境界の高さを除けるよう、現在の実高を記録する。 */
  const handleReadBoundaryMarkerLayout = useCallback(
    (responseNumber: number, edge: ReadBoundaryAnchor["edge"], height: number) => {
      if (listRef.current?.reportReadBoundaryHeight({ itemKey: String(responseNumber), edge, height })) {
        readBoundaryMarkerLayoutRef.current = { url, responseNumber, height };
      }
    },
    [listRef, url, readBoundaryMarkerLayoutRef],
  );

  /**
   * 本文の実測位置を既読判定用に記録し、同じ本文が移動した場合は現在の閲覧位置を補正する。
   * @param responseNumber 計測したレス番号。
   * @param layout セル内の本文位置。解除時は null。
   * @param previousLayout 同一条件の前回計測値。
   * @param applyLayout ヘッダーなどの寸法変更を仮想リストの補正と一緒に反映する操作。
   */
  const handleResponseBodyLayout = useCallback(
    (
      responseNumber: number,
      layout: { height: number; y: number } | null,
      previousLayout?: { height: number; y: number },
      applyLayout?: CommitResponseLayout,
    ) => {
      if (responseBodyLayoutsRef.current.url !== url) return applyLayout?.();
      if (!layout || !Number.isFinite(layout.height) || !Number.isFinite(layout.y) || layout.height <= 0) {
        responseBodyLayoutsRef.current.layouts.delete(responseNumber);
        return applyLayout?.();
      }
      if (!applyLayout) responseBodyLayoutsRef.current.layouts.set(responseNumber, layout);
      const commitLayout = applyLayout
        ? () => {
            if (!applyLayout()) return false;
            if (responseBodyLayoutsRef.current.url === url) {
              // 先に届いた本文の実測高を、ヘッダーだけの更新で巻き戻さない。
              const actual = responseBodyLayoutsRef.current.layouts.get(responseNumber);
              if (!actual || actual.y === previousLayout?.y) {
                responseBodyLayoutsRef.current.layouts.set(responseNumber, {
                  y: layout.y,
                  height: actual?.height ?? layout.height,
                });
              }
            }
            return true;
          }
        : undefined;
      if (previousLayout && previousLayout.y !== layout.y && listRef.current) {
        const marker = readBoundaryMarkerLayoutRef.current;
        const markerHeight =
          responseNumber === readMarkerResponseNumber
            ? marker?.url === url && marker.responseNumber === responseNumber
              ? marker.height
              : READ_MARKER_ESTIMATED_HEIGHT
            : 0;
        listRef.current.preserveVisibleItemContentPosition(
          String(responseNumber),
          markerHeight + previousLayout.y,
          markerHeight + layout.y,
          previousLayout.height,
          commitLayout,
        );
      } else {
        commitLayout?.();
      }
    },
    [listRef, readBoundaryMarkerLayoutRef, readMarkerResponseNumber, responseBodyLayoutsRef, url],
  );

  const filteredDat = useThreadSearchResults(ngFilteredDat, ownPostIndexes, replyToOwnPostIndexes, runtime);

  const orderedDat = useMemo(() => {
    const normal = normalDisplayedDatCacheRef.current;
    const cached = normal?.source === ngFilteredDat ? normal : null;
    const search = filteredDat !== ngFilteredDat;
    const previousSearch = searchTreeLookupRef.current;
    searchTreeLookupRef.current = null;
    if (!cached) normalDisplayedDatCacheRef.current = null;
    // 全件を解析した索引に安価がなければ、検索後も並びと字下げは通常表示と同じ。
    if (!treeMode || (ngContentDat.length === ngFilteredDat.length && responseAnchorTargetIndexes.size === 0)) {
      return filteredDat;
    }
    if (!search && cached) return cached.items;

    const targets = ngContentDat.length === ngFilteredDat.length ? responseAnchorTargetIndexes : undefined;
    const items = createResponseTree(
      filteredDat,
      undefined,
      targets,
      search ? (previousSearch ?? cached?.lookup) : normal?.lookup,
    );
    const lookup = createDisplayedResponseLookup(items);
    if (search) searchTreeLookupRef.current = lookup;
    else normalDisplayedDatCacheRef.current = { items, source: ngFilteredDat, lookup };
    return items;
  }, [
    filteredDat,
    ngContentDat.length,
    ngFilteredDat,
    responseAnchorTargetIndexes,
    treeMode,
    searchTreeLookupRef,
    normalDisplayedDatCacheRef,
  ]);
  const { displayedDat, applyTreeUpdate } = useThreadTreeUpdates(runtime, orderedDat, ngContentDat);
  displayedDatRef.current = displayedDat;
  const readMarkerAfterResponseNumber = showReadMarkerAtEnd ? (displayedDat.at(-1)?.index ?? null) : null;

  const renderItem = useCallback(
    ({
      item,
      contentActive,
      bodyRenderKey,
      onContentReady,
      initialBodyRenderHeight = 0,
    }: {
      item: TreeResponse;
      index: number;
      contentActive: boolean;
      bodyRenderKey?: string;
      onContentReady: () => void;
      initialBodyRenderHeight?: number;
    }) => {
      /** 引用元も通常レスと同じ本文・ヘッダー・メディア・操作を使う。 */
      function renderResponse(item: TreeResponse, onBodyLayout: ResponseItemProps["onBodyLayout"], quoted = false) {
        const referenceCount = responseReferenceCounts.get(item.index) ?? 0;
        const simple = interactionSettings.simpleResponseDisplay;
        const treeIndent = getResponseTreeIndent(item);
        const responseBodyWidth = getResponseContentWidth(
          viewportWidth,
          treeIndent,
          interactionSettings.responseHorizontalPadding,
        );
        const {
          asciiArtEnabled,
          bodyTokenChunks,
          displayBody,
          estimatedBodyHeight,
          mediaLinks,
          longResponseCollapsed,
        } = getResponseRenderModel(item, responseBodyWidth);
        const responseAnchorTargets = responseAnchorTargetIndexes.get(item.index);
        // 本文が1ブロックなら範囲境界を跨いでも表示制御のpropを変えない。
        const single = bodyTokenChunks.length === 1;
        const bodyRenderActive = single || contentActive;
        // 画像の公開や回線変更で、本文だけのレスのメモ化を壊さない。
        const hasMedia = mediaLinks.length > 0;
        const tapTargets = responseAnchorTargets ?? (referenceCount > 0 ? item.index : null);
        return (
          <ResponseItem
            quoted={quoted}
            item={item}
            renderTheme={responseRenderTheme}
            inheritListBackground={
              supportsNativeResponseSurfaceOcclusion &&
              !responseRenderTheme.isDark &&
              responseRenderTheme.responseSurfaceStyle === undefined
            }
            onPress={handlePress}
            mediaSettings={mediaSettings}
            deferMediaPreviews={hasMedia && deferMediaPreviews}
            displayBody={displayBody}
            longResponseCollapsed={longResponseCollapsed}
            onExpandLongResponse={longResponseCollapsed ? () => expandLongResponse(item.hash) : undefined}
            responseBodyWidth={responseBodyWidth}
            bodyTokenChunks={bodyTokenChunks}
            bodyRenderActive={bodyRenderActive}
            bodyRenderKey={bodyRenderKey}
            estimatedBodyHeight={estimatedBodyHeight}
            initialBodyRenderCount={
              single
                ? 1
                : getInitialResponseBodyRenderCount(
                    bodyTokenChunks.length,
                    estimatedBodyHeight,
                    initialBodyRenderHeight,
                  )
            }
            mediaLinks={mediaLinks}
            warningCount={hasMedia ? (negativeWarningCounts.get(item.index) ?? 0) : 0}
            revealedWarningMediaUrls={hasMedia ? revealedWarningMediaUrls : EMPTY_REVEALED_URLS}
            referenceCount={referenceCount}
            tapTargets={tapTargets}
            nameOccurrence={
              simple ? undefined : getResponseIdentityOccurrence(responseIdentityIndex, "name", item.index)
            }
            displayAlias={simple ? undefined : getResponseAlias(item)}
            displayName={simple ? "" : getResponseDisplayName(item)}
            idOccurrence={simple ? undefined : getResponseIdentityOccurrence(responseIdentityIndex, "id", item.index)}
            secondaryIdOccurrence={
              simple ? undefined : getResponseIdentityOccurrence(responseIdentityIndex, "secondaryId", item.index)
            }
            wacchoiOccurrence={
              simple ? undefined : getResponseIdentityOccurrence(responseIdentityIndex, "wacchoi", item.index)
            }
            interactionSettings={interactionSettings}
            isOwnPost={ownPostHashes.has(item.hash)}
            isReplyToOwnPost={replyToOwnPostIndexes.has(item.index)}
            onIdentityPress={handleIdentityPress}
            onUrlPress={handleUrlPress}
            onUrlLongPress={handleUrlLongPress}
            onRevealWarningMedia={handleRevealWarningMedia}
            mediaGestureTouchHandlers={hasMedia ? mediaGestureTouchHandlers : undefined}
            onLongPress={handleResponseLongPress}
            onLongPressMove={handleResponseLongPressMove}
            onLongPressEnd={handleResponseLongPressEnd}
            onLongPressCancel={handleResponseLongPressCancel}
            searchQuery={activeSearchHighlightQuery}
            searchOrMode={searchOrMode}
            searchRegexMode={activeSearchRegexMode}
            asciiArtEnabled={asciiArtEnabled}
            ngMatch={revealedNgIndexes.has(item.index) ? undefined : ngMatchesByIndex.get(item.index)}
            onRevealNg={handleRevealNg}
            onContentReady={quoted ? ignoreRepostReady : onContentReady}
            onBodyLayout={onBodyLayout}
          />
        );
      }
      const repost = item.treeRepost;
      const showReadMarkerBefore = item.index === readMarkerResponseNumber;
      const showReadMarkerAfter = item.index === readMarkerAfterResponseNumber;
      // 既読境界の移動でルート要素を切り替えるとResponseItemが再マウントされ、本文と画像の準備が再開してしまう。
      return (
        <Fragment>
          {showReadMarkerBefore ? (
            <ReadBoundaryMarker
              ownPostCount={visibleOwnPostTargets.length}
              onLayout={(height) => handleReadBoundaryMarkerLayout(item.index, "start", height)}
              onPress={handleOpenOwnPosts}
            />
          ) : null}
          {repost ? (
            <TreeRepost quote={renderResponse(repost, applyRepostLayout, true)} onBodyLayout={handleResponseBodyLayout}>
              {(handleLayout) => renderResponse(item, handleLayout)}
            </TreeRepost>
          ) : (
            renderResponse(item, handleResponseBodyLayout)
          )}
          {showReadMarkerAfter ? (
            <ReadBoundaryMarker
              ownPostCount={visibleOwnPostTargets.length}
              onLayout={(height) => handleReadBoundaryMarkerLayout(item.index, "end", height)}
              onPress={handleOpenOwnPosts}
            />
          ) : null}
        </Fragment>
      );
    },
    [
      deferMediaPreviews,
      handlePress,
      handleIdentityPress,
      handleResponseLongPress,
      handleResponseLongPressMove,
      handleResponseLongPressEnd,
      handleResponseLongPressCancel,
      handleUrlLongPress,
      handleUrlPress,
      handleRevealWarningMedia,
      getResponseRenderModel,
      expandLongResponse,
      mediaGestureTouchHandlers,
      mediaSettings,
      negativeWarningCounts,
      ownPostHashes,
      revealedWarningMediaUrls,
      replyToOwnPostIndexes,
      responseReferenceCounts,
      getResponseAlias,
      getResponseDisplayName,
      responseAnchorTargetIndexes,
      interactionSettings,
      activeSearchHighlightQuery,
      activeSearchRegexMode,
      searchOrMode,
      revealedNgIndexes,
      ngMatchesByIndex,
      handleRevealNg,
      handleResponseBodyLayout,
      readMarkerAfterResponseNumber,
      readMarkerResponseNumber,
      viewportWidth,
      visibleOwnPostTargets.length,
      responseIdentityIndex,
      responseRenderTheme,
      handleReadBoundaryMarkerLayout,
      handleOpenOwnPosts,
    ],
  );
  const { searchResultIdentity, searchListAnchorRequest, handleSearchAnchorSettled, handleSearchAnchorInterrupted } =
    useThreadSearchRestore(runtime, core, displayedDat);

  const responseLayout = useThreadResponseLayout(runtime, {
    displayedDat,
    ngFilteredDat,
    expandedLongResponses,
    ngMatchesByIndex,
    readMarkerAfterResponseNumber,
    readMarkerResponseNumber,
    responseIdentityIndex,
    responseReferenceCounts,
    getResponseAsciiArtEnabled,
    getResponseDisplay,
    getResponseDisplayName,
  });

  const scrollbarSource = {
    ownPostIndexes,
    replyToOwnPostIndexes,
    displayedDat,
    responseReferenceCounts,
    highlightLevels: interactionSettings.responseHighlightLevels,
    knownBoardUrlSet,
    ngMatchesByIndex,
    revealedNgIndexes,
    classifyLinks: initialRenderReady && !loading && interactionSettings.threadScrollbarLinkMarkersEnabled,
  };

  useEffect(() => {
    if (refreshingRef.current) return;
    const maximumIndex = Math.max(0, displayedDat.length - 1);
    firstVisibleListIndexRef.current = Math.min(firstVisibleListIndexRef.current, maximumIndex);
    lastVisibleListIndexRef.current = Math.min(
      Math.max(firstVisibleListIndexRef.current, lastVisibleListIndexRef.current),
      maximumIndex,
    );
    updateActivityScrollbarMetrics();
  }, [
    displayedDat,
    updateActivityScrollbarMetrics,
    lastVisibleListIndexRef.current,
    firstVisibleListIndexRef,
    lastVisibleListIndexRef,
    refreshingRef.current,
  ]);

  return {
    readBoundaryResponseNumber,
    showReadMarkerAtEnd,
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
    visibleOwnPostTargets,
    replyToOwnPostIndexes,
    popupSearchHighlightColor,
    handleRevealWarningMedia,
    handleOpenOwnPosts,
    applyTreeUpdate,
    displayedDat,
    renderItem,
    searchListAnchorRequest,
    searchResultIdentity,
    handleSearchAnchorSettled,
    handleSearchAnchorInterrupted,
    ...responseLayout,
    scrollbarSource,
  };
}

export type ThreadPresentation = ReturnType<typeof useThreadPresentation>;
