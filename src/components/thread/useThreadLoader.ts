/** DAT取得と初回表示を、読込に必要な状態だけへ接続する。 */
import { useCallback, useEffect, useEffectEvent } from "react";
import { Platform } from "react-native";
import {
  isPuniBoardUrl,
  readPuniThreadDefaultNames,
  sameThreadNameChanges,
} from "@/functions/board/puniThreadDefaultName";
import { runDatParseScheduled } from "@/functions/dat/datParseScheduler";
import { getDatTitle } from "@/functions/dat/datTitle";
import { type DatUpdate, type FullDatPreviewHandler, fetchDatUpdate } from "@/functions/dat/fetchDat";
import { enrichParsedDatMetadataInBatches, parseDat, type typeParseDat } from "@/functions/dat/parseDat";
import { parseDatNative } from "@/functions/dat/parseDatNative";
import { yieldDatNativeControl } from "@/functions/dat/yieldDatNativeControl";
import { resolveOwnPostHashes } from "@/functions/post/ownPostStorage";
import { shouldRevealInitialScrollbar } from "@/functions/thread/initialScrollbarVisibility";
import {
  loadThreadCache,
  loadThreadParsedCache,
  recordThreadHistory,
  saveThreadCache,
  type ThreadDatCache,
  type ThreadHistoryInput,
} from "@/functions/thread/threadCache";
import {
  getParsedThreadDatMemory,
  getParsedThreadDatPrefix,
  rememberParsedThreadDatMemory,
  reuseParsedThreadDatForUnchangedText,
} from "@/functions/thread/threadDatMemoryCache";
import { createThreadDatPreviewQueue } from "@/functions/thread/threadDatPreviewQueue";
import { runThreadDatUpdateExclusive } from "@/functions/thread/threadDatUpdateCoordinator";
import {
  createCompleteDatPreview,
  createInitialDatPreview,
  createInlineInitialDatPreview,
  resolveInitialDatPreviewResponseCount,
} from "@/functions/thread/threadInitialDatPreview";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { loadThreadReadPosition, type ThreadReadPosition } from "@/functions/thread/threadReadPosition";
import type { LoadThreadOptions } from "./threadLoadTypes";
import { hasSameKnownStrings } from "./threadPresentationLazyCache";
import type { ThreadLoaderCoreDependencies, ThreadLoaderRuntimeDependencies } from "./threadScreenDependencies";
import { clearTimer, POST_DAT_REFRESH_RETRY_DELAYS } from "./threadScreenTiming";

/** 前面JS解析で中断確認を残しつつ、初回表示を遅らせるタイマー回数を抑える件数。 */
const FOREGROUND_JS_PARSE_YIELD_RESPONSE_COUNT = 1_024;
/** 短い差分はブリッジを往復せず、表示前にアンカー情報まで解析する。 */
const INLINE_DAT_APPEND_MAX_LENGTH = 8 * 1024;

/** 先頭セルのマウント・実測と仮想リストの静止確認に使えるフレーム数の上限。 */
const WEB_PREVIEW_FRAME_LIMIT = 7;

/** 先行表示の描画に制御を渡す。全件NGで表示通知が来なくても上限で全文へ進む。 */
function waitForInitialThreadRender(canResume?: () => boolean, maxFrames = 2) {
  return new Promise<void>((resolve) => {
    let frames = 0;
    const check = () => {
      frames++;
      if (frames >= maxFrames || canResume?.()) resolve();
      else requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  });
}

const THREAD_READ_POSITION_PENDING = Symbol("thread-read-position-pending");

/** 段階表示済みの同一レスを再利用し、既存セルと実測高を再マウントさせない。 */
function reuseUnchangedParsedPrefix(previous: typeParseDat[], next: typeParseDat[]) {
  if (previous === next || previous.length === 0 || next.length === 0) return next;
  let matchesPrevious = previous.length === next.length;
  let merged: typeParseDat[] | undefined;
  const sharedLength = Math.min(previous.length, next.length);
  for (let index = 0; index < sharedLength; index += 1) {
    const post = next[index];
    const visiblePost = previous[index];
    if (visiblePost === post) continue;
    if (visiblePost.index === post.index && visiblePost.hash === post.hash) {
      merged ??= next.slice();
      merged[index] = visiblePost;
    } else {
      matchesPrevious = false;
    }
  }
  if (matchesPrevious) return previous;
  return merged ?? next;
}

/** 閲覧位置の先読み完了を最大4フレーム待ち、完了した瞬間に先行表示可否を返す。 */
async function waitForInitialThreadReadPosition(
  request: Promise<ThreadReadPosition | null>,
  shouldContinue: () => boolean,
) {
  const resolvedRequest = request.then(
    (position) => ({ position }),
    () => ({ position: null }),
  );
  for (let frame = 0; frame < 4 && shouldContinue(); frame += 1) {
    const result = await Promise.race([
      resolvedRequest,
      new Promise<null>((resolve) => requestAnimationFrame(() => resolve(null))),
    ]);
    if (result) return result.position;
  }
  return THREAD_READ_POSITION_PENDING;
}

/**
 * DATの初回取得、差分更新、投稿後の再取得を管理する。
 * @param runtime この処理が利用する画面状態と参照。
 * @param core 検索・閲覧位置・末尾遷移の基礎操作。
 * @returns 手動更新でも共有するDAT読み込み処理。
 */
export function useThreadLoader(runtime: ThreadLoaderRuntimeDependencies, core: ThreadLoaderCoreDependencies) {
  const {
    url,
    offlineDatText,
    layoutTestRefreshDat,
    layoutTestPost,
    initialCacheAbsent,
    initialDatRequest,
    initialResponseNumber,
    initialReadBoundaryResponseNumber,
    initialHighlightQuery,
    setparsedDat,
    setDatTitleResolution,
    setPopupHistory,
    setLoading,
    setRefreshNotice,
    setResponseActionTarget,
    setAsciiArtOverrides,
    setRevealedWarningMediaUrls,
    setOwnPostHashes,
    setInitialThreadLoadResolution,
    setInitialScrollbarPositionReady,
    parsedDatRef,
    storedReadPositionRef,
    displayedResponseCacheRef,
    normalDisplayedDatCacheRef,
    asciiArtDetectionCacheRef,
    boardUrlRef,
    titleRef,
    urlRef,
    initialThreadLoadResolvedRef,
    initialThreadScopeUrlRef,
    initialContentVisibleUrlRef,
    restoreCompletedRef,
    loadRequestRef,
    loadAbortControllerRef,
    displayedDatSourceRef,
    ownPostMutationTokensRef,
    postRefreshTimerRef,
    postedResponseEndSessionRef,
    postedResponseRefreshContextRef,
    postedResponseDispatchRef,
    startPostedResponseRefreshRef,
  } = runtime;
  const { dismissError, reportError, observePostedResponseCount } = core;
  /**
   * 指定URLのdatを取得して画面表示用に解析する。
   *
   * @param options 表示中レスをキャッシュ版へ戻さず更新するための設定。
   * @returns 取得後のレス数。別の取得へ切り替わった場合はnull。
   */
  const loadThread = useCallback(
    async (options: LoadThreadOptions = {}): Promise<number | null> => {
      if (urlRef.current !== url) return null;
      const preserveVisiblePosts = options.preserveVisiblePosts === true;
      const visibleResponseCount = preserveVisiblePosts ? parsedDatRef.current.length : 0;
      const requestId = ++loadRequestRef.current;
      loadAbortControllerRef.current?.abort();
      const controller = new AbortController();
      loadAbortControllerRef.current = controller;
      traceThreadLayout("thread-load-start", { preserveVisiblePosts, requestId });
      const isCurrentRequest = () =>
        urlRef.current === url && loadRequestRef.current === requestId && !controller.signal.aborted;
      /** 手動更新が投稿後の取得を引き継いだ場合も、同じスレッドの投稿保存を待つ。 */
      const getOwnPostPersistence = () => {
        const context = postedResponseRefreshContextRef.current;
        return context?.url === url ? context.persistence : options.ownPostPersistence;
      };
      /** 現在のスレッドのタイトルと、ぷにぷに板の名無し変更履歴を表示状態へ反映する。 */
      const applyDatHeaderSettings = (datText: string) => {
        if (!isCurrentRequest()) return;
        const puni = isPuniBoardUrl(boardUrlRef.current);
        if (offlineDatText !== undefined && !puni) return;
        const title = offlineDatText === undefined ? getDatTitle(datText) : null;
        if (!title && !puni) return;
        if (title) titleRef.current = title;
        const nameChanges = puni ? readPuniThreadDefaultNames(datText) : undefined;
        const resolvedTitle = title ?? titleRef.current;
        setDatTitleResolution((current) => {
          if (
            current?.url === url &&
            current.title === resolvedTitle &&
            sameThreadNameChanges(current.nameChanges, nameChanges)
          )
            return current;
          return nameChanges?.length ? { url, title: resolvedTitle, nameChanges } : { url, title: resolvedTitle };
        });
      };
      /** native解析とJS fallbackを同じ前面優先の排他区間で実行する。 */
      const parseDisplayDat = (datText: string, startingIndex = 0, inline?: "preview" | "append") =>
        runDatParseScheduled("foreground", controller.signal, async (parseSignal) => {
          const includeExpensiveMetadata =
            inline !== undefined || (previewQueue.published && previewPosts[0]?.anchorTargets !== undefined);
          const nativeResult = inline
            ? null
            : await parseDatNative(datText, startingIndex, parseSignal, includeExpensiveMetadata);
          const posts =
            nativeResult?.posts ??
            (await parseDat(datText, startingIndex, {
              includeExpensiveMetadata,
              includeInitialLayoutHints: true,
              signal: parseSignal,
              yieldEveryResponses: FOREGROUND_JS_PARSE_YIELD_RESPONSE_COUNT,
            }));
          return { nativeResult, posts };
        });
      // 小さな追記は安価も同時に確定し、補完後の再描画を省く。全文受信と差分受信で共通。
      const canParseInlineAppend = (text: string) =>
        (preserveVisiblePosts || Platform.OS === "android") && text.length <= INLINE_DAT_APPEND_MAX_LENGTH;
      /** 同一DATと先行解析済みの完全な行を再利用し、未解析の末尾だけを復元する。 */
      const parseFullDat = async (datText: string, directlyReusablePosts?: typeParseDat[] | null) => {
        const remembered = directlyReusablePosts ?? getParsedThreadDatMemory(url, datText);
        if (remembered) {
          traceThreadLayout("dat-parse-complete", {
            durationMs: 0,
            requestId,
            responseCount: remembered.length,
            reused: true,
          });
          return remembered;
        }
        // 一括受信・アーカイブでは途中通知がない。完全な先頭行だけを先行表示し、残りの解析と描画を重ねる。
        if (
          (initialCacheAbsent || offlineDatText !== undefined) &&
          !preserveVisiblePosts &&
          !loadedCache &&
          !previewQueue.started &&
          initialResponseNumber === undefined &&
          initialReadBoundaryResponseNumber === undefined &&
          !initialHighlightQuery?.trim()
        ) {
          const first = createCompleteDatPreview(datText);
          if (first) {
            previewQueue.enqueue(first, "preview");
            await previewQueue.drain();
          }
        }
        // WebではJS解析が先頭セルの描画を追い越し、全文までマスクが残るのを防ぐ。
        if (Platform.OS === "web" && previewQueue.published && initialContentVisibleUrlRef.current !== url) {
          await waitForInitialThreadRender(
            () => initialContentVisibleUrlRef.current === url || !isCurrentRequest(),
            WEB_PREVIEW_FRAME_LIMIT,
          );
        }
        const startedAt = performance.now();
        const canReuseCachedPrefix =
          canAppendPartialUpdate &&
          !loadedCache?.requiresFullRefresh &&
          cachedPosts.length > 0 &&
          cachedDatText.endsWith("\n") &&
          datText.startsWith(cachedDatText);
        const memoryPrefix = !loadedCache && !previewPosts.length ? getParsedThreadDatPrefix(url, datText) : null;
        const cachedPrefix = canReuseCachedPrefix ? { datText: cachedDatText, posts: cachedPosts } : memoryPrefix;
        const prefixText = cachedPrefix?.datText ?? previewDatText;
        const prefixPosts = cachedPrefix?.posts ?? previewPosts;
        const canReusePrefix =
          !!cachedPrefix || (prefixPosts.length > 0 && prefixText.endsWith("\n") && datText.startsWith(prefixText));
        const remainingText = canReusePrefix ? datText.slice(prefixText.length) : datText;
        const { nativeResult, posts: remainingPosts } =
          canReusePrefix && remainingText.length === 0
            ? { nativeResult: null, posts: [] }
            : await parseDisplayDat(
                remainingText,
                canReusePrefix ? prefixPosts.length : 0,
                cachedPrefix && canParseInlineAppend(remainingText) ? "append" : undefined,
              );
        const posts = canReusePrefix
          ? remainingPosts.length === 0
            ? prefixPosts
            : [...prefixPosts, ...remainingPosts]
          : remainingPosts;
        traceThreadLayout("dat-parse-complete", {
          durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
          native: nativeResult !== null,
          nativeDurationMs: nativeResult?.nativeDurationMs ?? null,
          nativeJsonDurationMs: nativeResult?.nativeJsonDurationMs ?? null,
          nativeParseDurationMs: nativeResult?.nativeParseDurationMs ?? null,
          requestId,
          responseCount: posts.length,
          reusedPreviewResponseCount: canReusePrefix && !cachedPrefix ? prefixPosts.length : 0,
          reusedCachedResponseCount: cachedPrefix?.posts.length ?? 0,
          reused: false,
        });
        return posts;
      };
      const metadataEnrichmentRequests = new WeakMap<typeParseDat[], Promise<typeParseDat[]>>();
      /** 初期描画後に本文メタデータを補完し、同じレス列が表示中なら安全に反映する。 */
      const enrichMetadataInBackground = (posts: typeParseDat[], datText: string): Promise<typeParseDat[]> => {
        if (posts.every((post) => post.anchorTargets !== undefined && post.negativeWarningTargets !== undefined)) {
          return Promise.resolve(posts);
        }
        const existingRequest = metadataEnrichmentRequests.get(posts);
        if (existingRequest) return existingRequest;

        const request = new Promise<typeParseDat[]>((resolve, reject) => {
          setTimeout(() => {
            if (!isCurrentRequest()) {
              resolve(posts);
              return;
            }
            void enrichParsedDatMetadataInBatches(
              posts,
              isCurrentRequest,
              yieldDatNativeControl,
              preserveVisiblePosts ? parsedDatRef.current : undefined,
            )
              .then((enrichedPosts) => {
                if (!enrichedPosts || !isCurrentRequest()) {
                  resolve(posts);
                  return;
                }
                rememberParsedThreadDatMemory(url, datText, enrichedPosts);
                setparsedDat((currentPosts) => {
                  if (!isCurrentRequest()) return currentPosts;
                  if (currentPosts === posts) return enrichedPosts;
                  const isSameSequence =
                    currentPosts.length === posts.length &&
                    currentPosts.every(
                      (post, index) => post.index === posts[index]?.index && post.hash === posts[index]?.hash,
                    );
                  if (!isSameSequence) return currentPosts;

                  let changed = false;
                  const nextPosts = currentPosts.map((post, index) => {
                    if (post.anchorTargets !== undefined && post.negativeWarningTargets !== undefined) return post;
                    const enrichedPost = enrichedPosts[index];
                    if (!enrichedPost) return post;
                    changed = true;
                    return {
                      ...post,
                      anchorTargets: enrichedPost.anchorTargets,
                      negativeWarningTargets: enrichedPost.negativeWarningTargets,
                    };
                  });
                  return changed ? nextPosts : currentPosts;
                });
                resolve(enrichedPosts);
              })
              .catch((reason: unknown) => {
                reject(reason);
              });
          }, 0);
        });
        metadataEnrichmentRequests.set(posts, request);
        return request;
      };
      /** 自己投稿マーカーは本文の初期表示を止めず、ストレージ照合後に反映する。 */
      const resolveAndApplyOwnPostHashes = (posts: typeParseDat[]) => {
        void (
          layoutTestPost
            ? Promise.resolve(layoutTestPost.resolveOwnPostHashes(posts))
            : resolveOwnPostHashes(url, posts)
        )
          .catch(() => new Set<string>())
          .then((hashes) => {
            if (isCurrentRequest()) {
              setOwnPostHashes((current) =>
                isCurrentRequest() && !hasSameKnownStrings(current, hashes) ? hashes : current,
              );
            }
          });
      };
      if (!preserveVisiblePosts) {
        setLoading(true);
        dismissError();
      }
      const initialHistoryMetadata = { title: titleRef.current, boardUrl: boardUrlRef.current };
      /** 同じスレッドの間だけ最新メタデータを使い、URL切替後は開始時の値を維持する。 */
      const createHistoryInput = (responseCount: number): ThreadHistoryInput => ({
        url,
        ...(urlRef.current === url
          ? { title: titleRef.current, boardUrl: boardUrlRef.current }
          : initialHistoryMetadata),
        responseCount,
        openedAt: Date.now(),
      });
      let cachedDatText = "";
      let cachedByteLength = 0;
      let cachedResponseCount = 0;
      let cachedPosts: typeParseDat[] = [];
      let hasStoredParsedCache = false;
      let loadedCache: ThreadDatCache | null = null;
      let canAppendPartialUpdate = false;
      let updateRequest: ReturnType<typeof fetchDatUpdate> | null = null;
      let previewDatText = "";
      let previewPosts: typeParseDat[] = [];
      let earlyUpdateController: AbortController | null = null;
      let yieldedForCachedRender = false;

      /** キャッシュと受信中のDATで同じ閲覧位置の復元判定を使う。 */
      const readPreviewPosition = () => {
        const stored = storedReadPositionRef.current;
        return stored?.url === url
          ? stored.position
          : waitForInitialThreadReadPosition(loadThreadReadPosition(url), isCurrentRequest);
      };

      /** 保存DATの必要範囲だけを先に解析し、全文のブリッジ復元を待たず初期レスを描画する。 */
      const applyCachedDatInitialPreview = async (datText: string) => {
        if (preserveVisiblePosts || cachedPosts.length > 0 || initialHighlightQuery?.trim()) return;
        const storedPosition = await readPreviewPosition();
        if (!isCurrentRequest() || storedPosition === THREAD_READ_POSITION_PENDING) return;
        const initialPreviewDatText = createInitialDatPreview(
          datText,
          resolveInitialDatPreviewResponseCount(initialResponseNumber, storedPosition),
        );
        if (!initialPreviewDatText) return;
        const startedAt = performance.now();
        const { nativeResult, posts } = await parseDisplayDat(initialPreviewDatText);
        if (!isCurrentRequest() || posts.length === 0) return;
        traceThreadLayout("dat-cache-preview-parse-complete", {
          durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
          native: nativeResult !== null,
          requestId,
          responseCount: posts.length,
        });
        previewDatText = initialPreviewDatText;
        previewPosts = posts;
        applyDatHeaderSettings(initialPreviewDatText);
        setparsedDat(posts);
        traceThreadLayout("dat-cache-preview-posts-state-requested", { requestId, responseCount: posts.length });
        await waitForInitialThreadRender();
        yieldedForCachedRender = true;
      };

      const canUsePreview = () => isCurrentRequest() && cachedPosts.length === 0;
      const previewQueue = createThreadDatPreviewQueue({
        coalesce: Platform.OS === "android" || initialCacheAbsent === true,
        isActive: canUsePreview,
        canDisplay: async () =>
          initialResponseNumber === undefined &&
          !initialHighlightQuery?.trim() &&
          (await readPreviewPosition()) === null,
        parse: async (nextPreviewDatText, inline): Promise<boolean> => {
          if (nextPreviewDatText.length <= previewDatText.length) return false;
          const startedAt = performance.now();
          const canAppend =
            previewPosts.length > 0 && previewDatText.length > 0 && nextPreviewDatText.startsWith(previewDatText);
          const { nativeResult, posts: parsedPosts } = await parseDisplayDat(
            canAppend ? nextPreviewDatText.slice(previewDatText.length) : nextPreviewDatText,
            canAppend ? previewPosts.length : 0,
            inline,
          );
          const posts = canAppend
            ? [...previewPosts, ...parsedPosts]
            : reuseUnchangedParsedPrefix(previewPosts, parsedPosts);
          traceThreadLayout("dat-preview-parse-complete", {
            durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
            native: nativeResult !== null,
            responseCount: posts.length,
          });
          const currentPosts = parsedDatRef.current;
          const currentOwnedByPreview =
            currentPosts.length === 0 ||
            (currentPosts.length <= previewPosts.length &&
              currentPosts.every(
                (post, index) => post.index === previewPosts[index]?.index && post.hash === previewPosts[index]?.hash,
              ));
          if (previewQueue.closed || !canUsePreview() || posts.length === 0 || !currentOwnedByPreview) return false;
          previewDatText = nextPreviewDatText;
          previewPosts = posts;
          // 先頭だけを公開し、以降の解析結果は全文反映時に再利用する。
          if (!previewQueue.published) {
            applyDatHeaderSettings(nextPreviewDatText);
            setparsedDat(posts);
            traceThreadLayout("dat-preview-posts-state-requested", { requestId, responseCount: posts.length });
          }
          return true;
        },
      });

      /** 大きな先行通知が最初に届いても、初回表示には短い先頭部分から解析する。 */
      const applyFullDatPreview: FullDatPreviewHandler = (nextPreviewDatText) => {
        if (previewQueue.closed || preserveVisiblePosts || !canUsePreview()) return;
        if (initialCacheAbsent === true && !previewQueue.started) {
          const firstPreview = createInlineInitialDatPreview(nextPreviewDatText);
          if (firstPreview) {
            previewQueue.enqueue(firstPreview.datText, "preview");
            // 受信は止めず、先頭の描画後に後続の変換と解析を最新の境界へまとめる。
            if (firstPreview.shortened || firstPreview.datText === nextPreviewDatText) {
              return () => initialContentVisibleUrlRef.current === url;
            }
          }
        }
        previewQueue.enqueue(nextPreviewDatText);
      };

      const storedPosition = storedReadPositionRef.current;
      const fullDatPreviewHandler =
        preserveVisiblePosts ||
        initialResponseNumber !== undefined ||
        initialHighlightQuery?.trim() ||
        (storedPosition?.url === url && storedPosition.position !== null)
          ? undefined
          : applyFullDatPreview;

      const tappedRequest =
        !preserveVisiblePosts && !initialThreadLoadResolvedRef.current && offlineDatText === undefined
          ? initialDatRequest?.url === url
            ? initialDatRequest.claim(controller.signal, applyFullDatPreview)
            : null
          : null;
      /** 引っ張り領域が残っているときだけ、既読線とレス列を公開する前に待機する。 */
      const waitForResponseDisplay = () => {
        const waiting =
          preserveVisiblePosts && isCurrentRequest() ? options.waitForResponseDisplay?.(controller.signal) : undefined;
        if (waiting) traceThreadLayout("thread-result-wait-for-footer", { requestId });
        return waiting;
      };
      /** 旧一覧で既読線と表示位置を準備し、件数通知中も取得の所有権が続いていれば公開を許可する。 */
      const prepareResolvedResponses = (responseCount: number) => {
        if (!isCurrentRequest()) return false;
        traceThreadLayout("thread-result-ready", { requestId, responseCount });
        options.onResponseCountResolved?.(responseCount);
        if (!isCurrentRequest()) return false;
        observePostedResponseCount(responseCount);
        return isCurrentRequest();
      };

      /** キャッシュの存在が分かったら先行取得を差分取得へ切り替える。 */
      const startUpdateFromCache = (cache: ThreadDatCache, beforeDecode?: Promise<void>) => {
        if (earlyUpdateController) {
          previewQueue.close();
          earlyUpdateController.abort();
          earlyUpdateController = null;
          updateRequest = null;
        }
        if (updateRequest) return;
        updateRequest = fetchDatUpdate(
          url,
          cache.requiresFullRefresh ? 0 : cache.byteLength,
          cache.datText,
          controller.signal,
          undefined,
          beforeDecode,
          cache.encoding,
        );
        void updateRequest.catch(() => undefined);
      };

      /** 保存なしと分かっている場合は、キャッシュ判定と並行して全文の受信を始める。 */
      const startEarlyUpdate = () => {
        earlyUpdateController = new AbortController();
        if (tappedRequest) earlyUpdateController.signal.addEventListener("abort", tappedRequest.cancel, { once: true });
        controller.signal.addEventListener("abort", () => earlyUpdateController?.abort(), { once: true });
        updateRequest =
          tappedRequest?.result ?? fetchDatUpdate(url, 0, "", earlyUpdateController.signal, fullDatPreviewHandler);
        void updateRequest.catch(() => undefined);
        traceThreadLayout("dat-update-early-start", { requestId });
      };

      /** アーカイブとレイアウト検証のDATは、通信を使わず表示する。 */
      const loadOfflineDat = async (savedDatText: string) => {
        try {
          const datText = preserveVisiblePosts && layoutTestRefreshDat ? layoutTestRefreshDat() : savedDatText;
          const posts = await parseFullDat(datText);
          await getOwnPostPersistence()?.catch(() => undefined);
          if (!isCurrentRequest()) return null;
          rememberParsedThreadDatMemory(url, datText, posts);
          const displayWait = waitForResponseDisplay();
          if (displayWait) await displayWait;
          if (!prepareResolvedResponses(posts.length)) return null;
          displayedDatSourceRef.current = layoutTestRefreshDat ? { url, byteLength: 0 } : null;
          applyDatHeaderSettings(datText);
          setparsedDat(preserveVisiblePosts ? reuseUnchangedParsedPrefix(parsedDatRef.current, posts) : posts);
          traceThreadLayout("thread-posts-state-requested", { requestId, responseCount: posts.length });
          void enrichMetadataInBackground(posts, datText);
          resolveAndApplyOwnPostHashes(posts);
          dismissError();
          return posts.length;
        } catch (reason) {
          if (!isCurrentRequest()) return null;
          const message = reason instanceof Error ? reason.message : "レスを取得できませんでした";
          reportError("保存したスレッドを開けませんでした", message);
          return 0;
        } finally {
          if (isCurrentRequest()) setLoading(false);
        }
      };

      /** 保存済みDATと解析済みキャッシュを読み、初期表示と差分解析の土台にする。 */
      const restoreCachedDat = async () => {
        let releaseDecode = () => {};
        const beforeDecode = preserveVisiblePosts
          ? undefined
          : new Promise<void>((resolve) => {
              releaseDecode = resolve;
            });
        try {
          const parsedCacheRequest = preserveVisiblePosts
            ? Promise.resolve<typeParseDat[] | null>(null)
            : loadThreadParsedCache(url, true).catch(() => null);
          // 独立したDATファイル読取を、解析キャッシュ復元と初期描画の待ち時間へ重ねる。
          const cacheRequest = loadThreadCache(url);
          void cacheRequest
            .then((cache) => {
              if (!cache || !isCurrentRequest()) return;
              // 通信を初期描画と重ね、受信後の変換は既存レスを描画するまで待つ。
              startUpdateFromCache(cache, beforeDecode);
            })
            .catch(() => undefined);
          const storedPosts = await parsedCacheRequest;
          if (!isCurrentRequest()) return;
          if (storedPosts && storedPosts.length > 0) {
            cachedPosts = storedPosts;
            cachedResponseCount = storedPosts.length;
            hasStoredParsedCache = true;
            setparsedDat(storedPosts);
            setLoading(false);
            resolveAndApplyOwnPostHashes(storedPosts);
            traceThreadLayout("parsed-cache-render-yield-start", { requestId, responseCount: storedPosts.length });
            await waitForInitialThreadRender();
            yieldedForCachedRender = true;
            traceThreadLayout("parsed-cache-render-yield-complete", { requestId });
            if (!isCurrentRequest()) return;
          }
          const cache = await cacheRequest;
          if (!isCurrentRequest() || !cache) return;
          applyDatHeaderSettings(cache.datText);
          loadedCache = cache;
          cachedDatText = cache.datText;
          cachedByteLength = cache.requiresFullRefresh ? 0 : cache.byteLength;
          startUpdateFromCache(cache);
          if (preserveVisiblePosts) {
            // 背景保存が表示より進んでいる場合は、保存DATに対応するレスを基礎にする。
            const storedPosts = cache.posts ?? (await loadThreadParsedCache(url, true).catch(() => null));
            hasStoredParsedCache = storedPosts !== null && storedPosts !== undefined;
            cachedPosts = storedPosts ?? (await parseFullDat(cache.datText));
            if (!hasStoredParsedCache && isCurrentRequest()) {
              rememberParsedThreadDatMemory(url, cache.datText, cachedPosts);
            }
          } else {
            if (cachedPosts.length === 0) await applyCachedDatInitialPreview(cache.datText);
            if (cachedPosts.length === 0) cachedPosts = await parseFullDat(cache.datText);
          }
          cachedResponseCount = cachedPosts.length;
          canAppendPartialUpdate = true;
          if (preserveVisiblePosts || !isCurrentRequest()) return;
          rememberParsedThreadDatMemory(url, cache.datText, cachedPosts);
          displayedDatSourceRef.current = { url, byteLength: cachedByteLength };
          if (!hasStoredParsedCache) {
            setparsedDat(cachedPosts);
            setLoading(false);
            resolveAndApplyOwnPostHashes(cachedPosts);
          }
          void enrichMetadataInBackground(cachedPosts, cache.datText);
        } catch {
          // キャッシュが破損・取得不能でも、ネットワークからの通常取得は続行する。
        } finally {
          releaseDecode();
        }
      };

      /** 更新のないDATは保存済みレスを引き継ぎ、必要な索引移行と履歴記録を行う。 */
      const applyNotModified = async (holdUntil: (task: Promise<unknown>) => void) => {
        const ownPostPersistence = getOwnPostPersistence();
        if (ownPostPersistence) {
          await ownPostPersistence.catch(() => undefined);
          if (!isCurrentRequest()) return null;
        }
        const responseCount = Math.max(visibleResponseCount, cachedResponseCount);
        const displayWait = waitForResponseDisplay();
        if (displayWait) await displayWait;
        if (!prepareResolvedResponses(responseCount)) return null;
        if (
          preserveVisiblePosts &&
          cachedResponseCount >= visibleResponseCount &&
          cachedPosts.length > 0 &&
          cachedPosts !== parsedDatRef.current
        ) {
          const posts = reuseUnchangedParsedPrefix(parsedDatRef.current, cachedPosts);
          setparsedDat(posts);
          displayedDatSourceRef.current = { url, byteLength: cachedByteLength };
          resolveAndApplyOwnPostHashes(posts);
          traceThreadLayout("thread-posts-state-requested", { requestId, responseCount: posts.length });
        } else if (ownPostPersistence) {
          resolveAndApplyOwnPostHashes(parsedDatRef.current);
        }
        dismissError();
        const cacheHistoryInput = createHistoryInput(responseCount);
        const cacheForHistory = loadedCache;
        const cacheHistoryRequest =
          cachedPosts.length > 0 && cacheForHistory
            ? enrichMetadataInBackground(cachedPosts, cacheForHistory.datText).then((enrichedPosts) => {
                if (
                  cacheForHistory.requiresStorageMigration ||
                  (!hasStoredParsedCache && !cacheForHistory.posts) ||
                  enrichedPosts !== cachedPosts
                ) {
                  return saveThreadCache(cacheHistoryInput, { ...cacheForHistory, posts: enrichedPosts });
                }
                return recordThreadHistory(cacheHistoryInput);
              })
            : recordThreadHistory(cacheHistoryInput);
        holdUntil(cacheHistoryRequest.catch(() => undefined));
        return isCurrentRequest() ? responseCount : null;
      };

      /** 新しいDATを解析・反映し、履歴とキャッシュの保存を排他区間へ登録する。 */
      const applyUpdatedDat = async (update: DatUpdate, holdUntil: (task: Promise<unknown>) => void) => {
        const datText = update.mode === "partial" ? cachedDatText + update.datText : update.datText;
        const directlyReusablePosts =
          update.mode === "partial" ? null : reuseParsedThreadDatForUnchangedText(cachedDatText, cachedPosts, datText);
        const appendFromCache =
          update.mode === "partial" &&
          canAppendPartialUpdate &&
          (/\n$/.test(cachedDatText) || /^\r?\n/.test(update.datText));
        const inlineAppend = appendFromCache && canParseInlineAppend(update.datText);
        if (
          !directlyReusablePosts &&
          cachedPosts.length > 0 &&
          !preserveVisiblePosts &&
          !initialThreadLoadResolvedRef.current
        ) {
          traceThreadLayout("initial-render-yield-start", { requestId });
          await waitForInitialThreadRender(
            () => yieldedForCachedRender && (Platform.OS === "web" || restoreCompletedRef.current),
          );
          // 短い差分をまとめて反映する前に、表示中のキャッシュで保存位置を確定する機会を残す。
          if (inlineAppend && yieldedForCachedRender && !restoreCompletedRef.current && isCurrentRequest()) {
            await waitForInitialThreadRender(() => restoreCompletedRef.current);
          }
          traceThreadLayout("initial-render-yield-complete", { requestId });
          if (!isCurrentRequest()) return null;
        }
        let posts: typeParseDat[];
        if (appendFromCache) {
          const parseStartedAt = performance.now();
          const { nativeResult: nativeAppendResult, posts: appendedPosts } = await parseDisplayDat(
            update.datText,
            cachedPosts.length,
            inlineAppend ? "append" : undefined,
          );
          traceThreadLayout("dat-parse-complete", {
            durationMs: Math.round((performance.now() - parseStartedAt) * 10) / 10,
            native: nativeAppendResult !== null,
            nativeDurationMs: nativeAppendResult?.nativeDurationMs ?? null,
            nativeJsonDurationMs: nativeAppendResult?.nativeJsonDurationMs ?? null,
            nativeParseDurationMs: nativeAppendResult?.nativeParseDurationMs ?? null,
            requestId,
            responseCount: appendedPosts.length,
            reused: false,
          });
          posts = [...cachedPosts, ...appendedPosts];
        } else {
          posts = await parseFullDat(datText, directlyReusablePosts);
        }
        if (!isCurrentRequest()) return null;
        if (!preserveVisiblePosts) posts = reuseUnchangedParsedPrefix(previewPosts, posts);
        rememberParsedThreadDatMemory(url, datText, posts);
        await getOwnPostPersistence()?.catch(() => undefined);
        if (!isCurrentRequest()) return null;
        const displayWait = waitForResponseDisplay();
        if (displayWait) await displayWait;
        if (!prepareResolvedResponses(posts.length)) return null;
        displayedDatSourceRef.current = { url, byteLength: update.byteLength };
        applyDatHeaderSettings(datText);
        setparsedDat(preserveVisiblePosts ? reuseUnchangedParsedPrefix(parsedDatRef.current, posts) : posts);
        traceThreadLayout("thread-posts-state-requested", { requestId, responseCount: posts.length });
        resolveAndApplyOwnPostHashes(posts);
        dismissError();
        setLoading(false);
        const cacheHistoryInput = createHistoryInput(posts.length);
        const cacheSaveRequest = enrichMetadataInBackground(posts, datText)
          .then((enrichedPosts) =>
            saveThreadCache(cacheHistoryInput, {
              datText,
              byteLength: update.byteLength,
              encoding: update.encoding,
              updatedAt: Date.now(),
              posts: enrichedPosts,
            }),
          )
          .catch(() => {
            if (!isCurrentRequest()) return undefined;
            return recordThreadHistory(cacheHistoryInput).catch(() => undefined);
          });
        holdUntil(cacheSaveRequest);
        void cacheSaveRequest;
        return posts.length;
      };

      const runUpdate: typeof runThreadDatUpdateExclusive = (threadUrl, priority, operation) =>
        tappedRequest ? tappedRequest.run(operation) : runThreadDatUpdateExclusive(threadUrl, priority, operation);
      return runUpdate(url, "foreground", async (_preemptionSignal, holdUntil) => {
        if (!isCurrentRequest()) return null;
        if (offlineDatText !== undefined) return loadOfflineDat(offlineDatText);
        if (initialCacheAbsent && !initialThreadLoadResolvedRef.current && !preserveVisiblePosts) startEarlyUpdate();
        await restoreCachedDat();
        if (!isCurrentRequest()) return null;
        try {
          let update = await (updateRequest ??
            fetchDatUpdate(
              url,
              cachedByteLength,
              cachedDatText,
              controller.signal,
              fullDatPreviewHandler,
              undefined,
              loadedCache?.encoding,
            ));
          await previewQueue.drain(update.mode === "full");
          if (!isCurrentRequest()) return null;
          // 差分なしは保存DATとの比較結果。表示のほうが新しい場合は、全文で現在の件数を確かめる。
          if (update.mode === "not-modified" && loadedCache && cachedResponseCount < visibleResponseCount) {
            update = await fetchDatUpdate(url, 0, "", controller.signal);
          }
          traceThreadLayout("dat-update-ready", {
            byteLength: update.byteLength,
            partial: update.mode === "partial",
            requestId,
          });
          if (!isCurrentRequest()) return null;
          if (update.mode === "not-modified") return await applyNotModified(holdUntil);
          return await applyUpdatedDat(update, holdUntil);
        } catch (reason) {
          if (!isCurrentRequest()) return null;
          // 表示を維持した更新の失敗では、読み込んだだけのキャッシュで投稿追従を進めない。
          const responseCount = preserveVisiblePosts
            ? visibleResponseCount
            : Math.max(parsedDatRef.current.length, cachedResponseCount);
          observePostedResponseCount(responseCount);
          if (isCurrentRequest()) {
            void recordThreadHistory(createHistoryInput(Math.max(responseCount, cachedResponseCount))).catch(
              () => undefined,
            );
          }
          const message = reason instanceof Error ? reason.message : "レスを取得できませんでした";
          if (isCurrentRequest()) {
            reportError(
              cachedDatText
                ? "スレッドに接続できませんでした。\n保存済みのレスを表示しています"
                : "スレッドに接続できませんでした",
              cachedDatText ? `保存済みの内容を表示しています。更新に失敗しました: ${message}` : message,
            );
          }
          return isCurrentRequest() ? responseCount : null;
        } finally {
          previewQueue.close();
          if (isCurrentRequest()) setLoading(false);
        }
      });
    },
    [
      dismissError,
      initialHighlightQuery,
      initialCacheAbsent,
      initialDatRequest,
      initialResponseNumber,
      initialReadBoundaryResponseNumber,
      observePostedResponseCount,
      offlineDatText,
      layoutTestRefreshDat,
      layoutTestPost,
      reportError,
      url,
      urlRef.current,
      titleRef,
      boardUrlRef.current,
      setparsedDat,
      setDatTitleResolution,
      displayedDatSourceRef,
      loadRequestRef,
      loadAbortControllerRef,
      postedResponseRefreshContextRef,
      setOwnPostHashes,
      parsedDatRef.current,
      setLoading,
      restoreCompletedRef,
      initialContentVisibleUrlRef,
      initialThreadLoadResolvedRef.current,
      storedReadPositionRef.current,
      storedReadPositionRef.current?.url,
    ],
  );

  /** 投稿専用DAT取得をsessionId単位で再試行し、別の更新が取得したレスも共通観測へ合流させる。 */
  startPostedResponseRefreshRef.current = (sessionId, attempt = 0) => {
    const context = postedResponseRefreshContextRef.current;
    const session = postedResponseEndSessionRef.current.session;
    if (
      !context ||
      context.sessionId !== sessionId ||
      !session ||
      session.id !== sessionId ||
      session.url !== context.url ||
      !session.postRefreshActive ||
      urlRef.current !== context.url
    ) {
      return;
    }
    let responseCountResolved = false;
    void loadThread({
      preserveVisiblePosts: displayedDatSourceRef.current?.url === context.url,
      ownPostPersistence: context.persistence,
      onResponseCountResolved: () => {
        responseCountResolved = true;
      },
    }).then((responseCount) => {
      const currentContext = postedResponseRefreshContextRef.current;
      const currentSession = postedResponseEndSessionRef.current.session;
      if (
        currentContext !== context ||
        urlRef.current !== context.url ||
        currentSession?.id !== sessionId ||
        currentSession.phase !== "waiting" ||
        !currentSession.postRefreshActive ||
        responseCount === null
      ) {
        return;
      }
      if (responseCount > currentSession.baselineResponseCount) return;
      if (attempt >= POST_DAT_REFRESH_RETRY_DELAYS.length) {
        postedResponseDispatchRef.current({ sessionId, type: "post-refresh-ended" });
        // 通信が失敗した場合は、loadThreadが表示した接続エラーを維持する。
        if (responseCountResolved) {
          const message = "書き込みを確認できませんでした";
          reportError(message, `${message}。レス更新で末尾を確認してください。`);
        }
        return;
      }
      const retryDelay = POST_DAT_REFRESH_RETRY_DELAYS[attempt];
      if (retryDelay === undefined) return;
      clearTimer(postRefreshTimerRef);
      postRefreshTimerRef.current = setTimeout(() => {
        postRefreshTimerRef.current = null;
        if (postedResponseRefreshContextRef.current !== context) return;
        startPostedResponseRefreshRef.current(sessionId, attempt + 1);
      }, retryDelay);
    });
  };

  /** URL変更時の最新ローダーを使い、描画中のcallback更新を再取得条件から分離する。 */
  const loadInitialThreadScope = useEffectEvent((scopeUrl: string) => {
    let cancelled = false;
    // 初回は状態所有者が初期化済み。最初の描画で作った同じURLのモデルを捨てない。
    if (initialThreadScopeUrlRef.current !== null && initialThreadScopeUrlRef.current !== scopeUrl) {
      initialContentVisibleUrlRef.current = null;
      displayedResponseCacheRef.current.clear();
      normalDisplayedDatCacheRef.current = null;
      asciiArtDetectionCacheRef.current.clear();
      setOwnPostHashes(new Set());
      displayedDatSourceRef.current = null;
      ownPostMutationTokensRef.current.clear();
      setAsciiArtOverrides(new Map());
      setRevealedWarningMediaUrls(new Set());
      setRefreshNotice(null);
      setResponseActionTarget(null);
      setPopupHistory([]);
    }
    initialThreadScopeUrlRef.current = scopeUrl;
    void loadThread().then((responseCount) => {
      if (cancelled || urlRef.current !== scopeUrl || responseCount === null) return;
      initialThreadLoadResolvedRef.current = true;
      setInitialThreadLoadResolution({ responseCount, url: scopeUrl });
      if (
        shouldRevealInitialScrollbar({
          initialCacheAbsent,
          initialThreadLoadResolved: true,
          restoreCompleted: restoreCompletedRef.current,
        })
      ) {
        setInitialScrollbarPositionReady(true);
      }
    });
    return () => {
      cancelled = true;
      loadRequestRef.current += 1;
      loadAbortControllerRef.current?.abort();
      loadAbortControllerRef.current = null;
    };
  });

  /** スレッドURLが変わったときだけ初回取得を開始し、描画更新では再取得しない。 */
  useEffect(() => loadInitialThreadScope(url), [url]);

  return { loadThread };
}

export type ThreadLoader = ReturnType<typeof useThreadLoader>;
