/** レスデータ・表示派生キャッシュ・スレッド識別子を画面インスタンス内で所有する。 */

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { getBoardUrlKey } from "@/functions/board/boardDisplay";
import { getCachedBoardDefaultName } from "@/functions/board/fetchBoardDefaultName";
import type { ThreadDefaultNameChange } from "@/functions/board/puniThreadDefaultName";
import { registerRuntimeMemoryCleanup } from "@/functions/common/runtimeMemoryCleanup";
import type { typeParseDat } from "@/functions/dat/parseDat";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { createResponseAliasMap } from "@/functions/thread/responseAliasStorage";
import type { ThreadViewMode } from "@/functions/thread/threadReadPosition";
import type { AsciiArtDetectionCache, BodyTokenCache, MediaLinkCache, SearchTextCache } from "./responseContentTypes";
import type { ThreadScreenProps } from "./ThreadScreen.types";
import {
  clearThreadPresentationLazyCaches,
  getThreadPresentationLazyCache,
  releaseLazyEntries,
} from "./threadPresentationLazyCache";

registerRuntimeMemoryCleanup("thread-presentation-lazy", clearThreadPresentationLazyCaches);

/** レスデータ・表示派生キャッシュ・スレッド識別子を初期化し、再描画間で同じrefを保持する。 */
export function useThreadContentState(
  { url, boardUrl, title, responseAliases }: Pick<ThreadScreenProps, "url" | "boardUrl" | "title" | "responseAliases">,
  offline: boolean,
) {
  // 解析済みキャッシュの反映は読込処理へ集約し、初回のスコープ初期化と競合させない。
  const [parsedDat, setparsedDat] = useState<typeParseDat[]>([]);
  const [datTitleResolution, setDatTitleResolution] = useState<{
    url: string;
    title: string;
    nameChanges?: readonly ThreadDefaultNameChange[];
  } | null>(null);
  const resolvedTitle = !offline && datTitleResolution?.url === url ? datTitleResolution.title : title;
  const [boardDefaultNameResolution, setBoardDefaultNameResolution] = useState<{
    boardUrl: string;
    value: string | null;
  } | null>(null);
  const settingDefaultName = offline
    ? null
    : boardDefaultNameResolution?.boardUrl === boardUrl
      ? boardDefaultNameResolution.value
      : getCachedBoardDefaultName(boardUrl);
  const changes = datTitleResolution?.url === url ? datTitleResolution.nameChanges : undefined;
  const boardDefaultName = useMemo(
    () => (changes?.length ? { board: settingDefaultName, changes } : settingDefaultName),
    [changes, settingDefaultName],
  );
  const boardResponseAliases = useMemo(() => {
    const boardKey = getBoardUrlKey(boardUrl);
    return responseAliases.filter((alias) => alias.boardUrl === boardKey);
  }, [boardUrl, responseAliases]);
  const responseAliasMap = useMemo(() => createResponseAliasMap(boardResponseAliases), [boardResponseAliases]);
  const [asciiArtOverrides, setAsciiArtOverrides] = useState<Map<string, boolean>>(() => new Map());
  const [revealedNgIndexes, setRevealedNgIndexes] = useState<Set<number>>(() => new Set());
  const [revealedWarningMediaUrls, setRevealedWarningMediaUrls] = useState<Set<string>>(() => new Set());
  const [ownPostHashes, setOwnPostHashes] = useState<Set<string>>(() => new Set());
  const [treeMode, setTreeMode] = useState(false);
  const parsedDatRef = useRef(parsedDat);
  const displayedResponseCacheRef = useRef(new Map<string, TreeResponse>());
  const normalDisplayedDatCacheRef = useRef<{
    items: readonly TreeResponse[];
    source: readonly typeParseDat[];
    treeMode: boolean;
  } | null>(null);
  const displayedDatRef = useRef<readonly TreeResponse[]>([]);
  const lazyPresentationCache = useMemo(() => getThreadPresentationLazyCache(url), [url]);
  const lazyPresentationCacheUrlRef = useRef(url);
  const bodyTokenCacheRef = useRef<BodyTokenCache>(lazyPresentationCache.bodyTokens);
  const mediaLinkCacheRef = useRef<MediaLinkCache>(lazyPresentationCache.mediaLinks);
  if (lazyPresentationCacheUrlRef.current !== url) {
    lazyPresentationCacheUrlRef.current = url;
    bodyTokenCacheRef.current = lazyPresentationCache.bodyTokens;
    mediaLinkCacheRef.current = lazyPresentationCache.mediaLinks;
  }
  const searchTextCacheRef = useRef<SearchTextCache | null>(null);
  const asciiArtDetectionCacheRef = useRef<AsciiArtDetectionCache>(new Map());
  const screenId = useId();
  // LRUから外れた後も、表示中の画面が再利用するMapは警告ごとに空にする。
  useEffect(
    () =>
      registerRuntimeMemoryCleanup(`thread-screen:${screenId}`, () => {
        releaseLazyEntries(lazyPresentationCache);
        asciiArtDetectionCacheRef.current.clear();
        searchTextCacheRef.current = null;
      }),
    [lazyPresentationCache, screenId],
  );
  const boardUrlRef = useRef(boardUrl);
  const titleRef = useRef(title);
  const urlRef = useRef(url);
  const ownPostMutationTokensRef = useRef(new Map<string, object>());
  const viewModeRef = useRef<ThreadViewMode>(treeMode ? "tree" : "normal");
  boardUrlRef.current = boardUrl;
  titleRef.current = resolvedTitle;
  urlRef.current = url;
  parsedDatRef.current = parsedDat;
  return {
    resolvedTitle,
    setDatTitleResolution,
    parsedDat,
    setparsedDat,
    boardDefaultNameResolution,
    setBoardDefaultNameResolution,
    boardDefaultName,
    boardResponseAliases,
    responseAliasMap,
    asciiArtOverrides,
    setAsciiArtOverrides,
    revealedNgIndexes,
    setRevealedNgIndexes,
    revealedWarningMediaUrls,
    setRevealedWarningMediaUrls,
    ownPostHashes,
    setOwnPostHashes,
    treeMode,
    setTreeMode,
    parsedDatRef,
    displayedResponseCacheRef,
    normalDisplayedDatCacheRef,
    displayedDatRef,
    bodyTokenCacheRef,
    mediaLinkCacheRef,
    searchTextCacheRef,
    asciiArtDetectionCacheRef,
    boardUrlRef,
    titleRef,
    urlRef,
    ownPostMutationTokensRef,
    viewModeRef,
  };
}
