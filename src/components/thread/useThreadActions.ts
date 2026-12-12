/** レス・リンク・投稿メニューの操作に必要な状態を受け取る。 */
import * as Clipboard from "expo-clipboard";
import { useCallback, useMemo } from "react";
import { Alert, Dimensions, Platform, Share } from "react-native";
import { openExternalUrl } from "@/functions/common/openExternalUrl";
import { saveResponseMemo } from "@/functions/memo/responseMemo";
import { extractNgIdentityPatternsFromBody } from "@/functions/ng/ngIdentityImport";
import { setOwnPostMarked } from "@/functions/post/ownPostStorage";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import {
  formatResponseHeaderForClipboard,
  getResponseCopyText,
  type ResponseCopyTarget,
} from "@/functions/thread/formatResponseForClipboard";
import {
  appendPreviousThreadReference,
  incrementThreadTitle,
  prependWacchoiCommandForNextThread,
} from "@/functions/thread/nextThreadDraft";
import {
  getResponseActionFlickPalettePosition,
  getResponseActionFlickPointer,
  type ResponseActionFlickGesture,
  type ResponseActionFlickPointerInput,
  resolveResponseActionFlickDirectionAtPalettePosition,
} from "@/functions/thread/responseActionFlick";
import type { ResponseIdentityKind } from "@/functions/thread/responseIdentity";
import {
  type BulletinBoardDestination,
  getOrCreateKnownBoardUrlSet,
  getResponseViewUrl,
} from "@/functions/thread/responseUrl";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { isAsciiArt } from "./AsciiArtText";
import { arePopupStatesEqual, MAX_POPUP_HISTORY, type PopupState, type ResponseActionTarget } from "./threadPopupState";
import type { ThreadActionsCoreDependencies, ThreadActionsRuntimeDependencies } from "./threadScreenDependencies";

/** 移動中と離指時で、長押し開始時に固定した同じパレットの当たり判定を使う。 */
function getResponseActionDirection(event: ResponseActionFlickPointerInput, gesture: ResponseActionFlickGesture) {
  const { pageX, pageY } = getResponseActionFlickPointer(event);
  return resolveResponseActionFlickDirectionAtPalettePosition(
    pageX,
    pageY,
    gesture.paletteLeft,
    gesture.paletteTop,
    34,
  );
}

/**
 * レス、ポップアップ、リンクに対する利用者操作を構成する。
 * @param runtime この処理が利用する画面状態と参照。
 * @param core 検索・閲覧位置の基礎操作。
 * @returns 表示層から呼び出すレス・リンク操作。
 */
export function useThreadActions(runtime: ThreadActionsRuntimeDependencies, core: ThreadActionsCoreDependencies) {
  const {
    title,
    url,
    boardUrl,
    boardName,
    knownBoardUrls,
    onOpenBoardUrl,
    onOpenNgSettings,
    onOpenAliasSettings,
    setPopupHistory,
    setComposerVisible,
    setComposerMessageInsertion,
    setNextThreadDraft,
    responseActionTarget,
    setResponseActionTarget,
    setResponseActionFlickGesture,
    responseActionFlickGestureRef,
    responseActionFlickCommitIdRef,
    listRef,
    linkActionTarget,
    setLinkActionTarget,
    setAsciiArtOverrides,
    setRefreshNotice,
    ownPostHashes,
    setOwnPostHashes,
    parsedDatRef,
    asciiArtDetectionCacheRef,
    composerInsertionIdRef,
    ownPostMutationTokensRef,
  } = runtime;
  const { reportError } = core;
  /**
   * 押下したレスアンカーの参照先をポップアップ対象にする。
   *
   * @param targets - 参照先のレス番号。複数・範囲安価は展開済みの配列。
   * @param sourceResponseNumber - ポップアップを開いた元のレス番号。
   */
  const handlePress = useCallback(
    (targets: readonly number[], sourceResponseNumber: number) => {
      setPopupHistory([{ type: "tree", targets, sourceResponseNumber }]);
    },
    [setPopupHistory],
  );

  /** 現在のポップアップを履歴へ積み、既存モーダルを増やさず内容だけ切り替える。 */
  const pushPopup = useCallback(
    (nextPopup: PopupState) => {
      setPopupHistory((current) =>
        arePopupStatesEqual(current.at(-1), nextPopup) ? current : [...current, nextPopup].slice(-MAX_POPUP_HISTORY),
      );
    },
    [setPopupHistory],
  );

  /** ポップアップ内の安価先を、戻れる次の表示として開く。 */
  const handlePopupAnchorPress = useCallback(
    (targets: readonly number[], sourceResponseNumber: number) => {
      pushPopup({ type: "tree", targets, sourceResponseNumber });
    },
    [pushPopup],
  );

  /** 表示中のポップアップをすべて閉じる。 */
  const handlePopupClose = useCallback(() => setPopupHistory([]), [setPopupHistory]);

  /** ポップアップ履歴を1段戻し、先頭なら閉じる。 */
  const handlePopupBack = useCallback(() => setPopupHistory((current) => current.slice(0, -1)), [setPopupHistory]);

  /** 同じIDまたはワッチョイの複数レスを一覧表示する。 */
  const handleIdentityPress = useCallback(
    (kind: ResponseIdentityKind, key: string, value: string, sourceResponseNumber?: number) => {
      setPopupHistory([{ type: "identity", identityKind: kind, key, value, sourceResponseNumber }]);
    },
    [setPopupHistory],
  );

  /** ポップアップ内のID・ワッチョイ一覧を、戻れる次の表示として開く。 */
  const handlePopupIdentityPress = useCallback(
    (kind: ResponseIdentityKind, key: string, value: string, sourceResponseNumber?: number) => {
      pushPopup({ type: "identity", identityKind: kind, key, value, sourceResponseNumber });
    },
    [pushPopup],
  );

  /** 長押ししたレスと指の開始位置を操作メニューへ渡す。 */
  const handleResponseLongPress = useCallback(
    (item: ResponseActionTarget, event?: ResponseActionFlickPointerInput, presentation: "flick" | "menu" = "flick") => {
      listRef.current?.cancelCompetingTouchGesture();
      if (responseActionFlickGestureRef.current?.phase === "active") return;
      setResponseActionTarget({
        index: item.index,
        name: item.name,
        donguri: item.donguri,
        wacchoi: item.wacchoi,
        date: item.date,
        id: item.id,
        secondaryId: item.secondaryId,
        hash: item.hash,
        body: item.body,
      });
      if (!event || Platform.OS === "web") {
        responseActionFlickGestureRef.current = null;
        setResponseActionFlickGesture(null);
        return;
      }
      const pointer = getResponseActionFlickPointer(event);
      const window = Dimensions.get("window");
      const palettePosition = getResponseActionFlickPalettePosition(
        pointer.pageX,
        pointer.pageY,
        window.width,
        window.height,
      );
      const gesture = {
        originX: pointer.pageX,
        originY: pointer.pageY,
        paletteLeft: palettePosition.left,
        paletteTop: palettePosition.top,
        direction: null,
        phase: presentation === "flick" ? ("active" as const) : ("menu" as const),
        commitId: responseActionFlickCommitIdRef.current,
      };
      responseActionFlickGestureRef.current = gesture.phase === "active" ? gesture : null;
      setResponseActionFlickGesture(gesture);
    },
    [
      setResponseActionTarget,
      setResponseActionFlickGesture,
      responseActionFlickGestureRef,
      responseActionFlickCommitIdRef,
      listRef,
    ],
  );

  /** ポップアップ内でも同じ指の移動を追跡できるフリック操作を開始する。 */
  const handlePopupResponseLongPress = useCallback(
    (item: ResponseActionTarget, event: ResponseActionFlickPointerInput) =>
      handleResponseLongPress(item, event, "flick"),
    [handleResponseLongPress],
  );

  /** 長押し成立後の同じ指を追跡し、移動量がしきい値を超えた方向だけ表示へ反映する。 */
  const handleResponseLongPressMove = useCallback(
    (_item: ResponseActionTarget, event: ResponseActionFlickPointerInput) => {
      const current = responseActionFlickGestureRef.current;
      if (current?.phase !== "active") return;
      const direction = getResponseActionDirection(event, current);
      if (direction === current.direction) return;
      const next = { ...current, direction };
      responseActionFlickGestureRef.current = next;
      setResponseActionFlickGesture(next);
    },
    [responseActionFlickGestureRef, setResponseActionFlickGesture],
  );

  /** 指を離した最終座標を再判定し、ボタン外ならレス操作メニューを閉じる。 */
  const handleResponseLongPressEnd = useCallback(
    (_item: ResponseActionTarget, event: ResponseActionFlickPointerInput) => {
      const current = responseActionFlickGestureRef.current;
      if (current?.phase !== "active") return;
      const direction = getResponseActionDirection(event, current);
      responseActionFlickGestureRef.current = null;
      if (!direction) {
        setResponseActionFlickGesture(null);
        setResponseActionTarget(null);
        return;
      }
      responseActionFlickCommitIdRef.current += 1;
      const next = {
        ...current,
        direction,
        phase: "committed" as const,
        commitId: responseActionFlickCommitIdRef.current,
      };
      setResponseActionFlickGesture(next);
    },
    [
      responseActionFlickCommitIdRef,
      responseActionFlickGestureRef,
      setResponseActionFlickGesture,
      setResponseActionTarget,
    ],
  );

  /** OSにタッチ列を中断された場合は、途中のフリックとレスメニューを破棄する。 */
  const handleResponseLongPressCancel = useCallback(() => {
    if (!responseActionFlickGestureRef.current) return;
    responseActionFlickGestureRef.current = null;
    setResponseActionFlickGesture(null);
    setResponseActionTarget(null);
  }, [responseActionFlickGestureRef, setResponseActionFlickGesture, setResponseActionTarget]);

  /** AA自動判定をレス単位で保持し、測定用・表示用セル間の再判定を避ける。 */
  const getDetectedAsciiArt = useCallback(
    (item: Pick<TreeResponse, "hash" | "body">) => {
      const cached = asciiArtDetectionCacheRef.current.get(item.hash);
      if (cached?.body === item.body) return cached.detected;
      const detected = isAsciiArt(item.body);
      asciiArtDetectionCacheRef.current.set(item.hash, { body: item.body, detected });
      return detected;
    },
    [asciiArtDetectionCacheRef.current.set, asciiArtDetectionCacheRef.current.get],
  );

  /** 選択したレスへの安価を下書き末尾へ追加して投稿画面を開く。 */
  const handleReplyToResponse = useCallback(() => {
    if (!responseActionTarget) return;
    composerInsertionIdRef.current += 1;
    setComposerMessageInsertion({ id: composerInsertionIdRef.current, text: `>>${responseActionTarget.index}\n` });
    setNextThreadDraft(null);
    setResponseActionTarget(null);
    setComposerVisible(true);
  }, [
    responseActionTarget,
    setComposerVisible,
    setNextThreadDraft,
    setResponseActionTarget,
    setComposerMessageInsertion,
    composerInsertionIdRef.current,
    composerInsertionIdRef,
  ]);

  /** 現在のタイトル、レス1本文、前スレ情報を次スレ作成フォームの下書きへ設定する。 */
  const handlePrepareNextThread = useCallback(() => {
    const firstResponse = parsedDatRef.current.find((item) => item.index === 1);
    if (!firstResponse) return;
    composerInsertionIdRef.current += 1;
    setComposerMessageInsertion(null);
    setNextThreadDraft({
      id: composerInsertionIdRef.current,
      subject: incrementThreadTitle(title),
      message: appendPreviousThreadReference(prependWacchoiCommandForNextThread(firstResponse.body), title, url),
    });
    setComposerVisible(true);
  }, [
    title,
    url,
    setComposerMessageInsertion,
    setComposerVisible,
    setNextThreadDraft,
    parsedDatRef.current.find,
    composerInsertionIdRef.current,
    composerInsertionIdRef,
  ]);

  /** 選択したレスから指定項目を取り出し、端末のクリップボードへコピーする。 */
  const handleCopyResponse = useCallback(
    (target: ResponseCopyTarget) => {
      if (!responseActionTarget) return;
      const responseUrl = target === "url" ? getResponseViewUrl(url, responseActionTarget.index) : undefined;
      const copyText = getResponseCopyText(responseActionTarget, target, responseUrl);
      if (!copyText) return;
      void Clipboard.setStringAsync(copyText).catch(() => undefined);
      setResponseActionTarget(null);
    },
    [responseActionTarget, setResponseActionTarget, url],
  );

  /** 長押ししたレス本文と保存元のヘッダー・レスURLを端末内のメモ帳へ保存する。 */
  const handleSaveResponseMemo = useCallback(() => {
    if (!responseActionTarget) return;
    const target = responseActionTarget;
    setResponseActionTarget(null);
    void saveResponseMemo({
      body: target.body,
      responseHeader: formatResponseHeaderForClipboard(target),
      responseNumber: target.index,
      responseUrl: getResponseViewUrl(url, target.index),
      threadTitle: title,
      threadUrl: url,
      boardName,
    })
      .then(() => setRefreshNotice({ id: Date.now(), message: "メモ帳に保存しました" }))
      .catch((reason) => {
        reportError(
          "メモ帳に保存できませんでした",
          reason instanceof Error ? reason.message : "メモ帳に保存できませんでした",
        );
      });
  }, [boardName, reportError, responseActionTarget, setRefreshNotice, setResponseActionTarget, title, url]);

  /** 長押ししたレスを初期値として独立したNG設定画面を開く。 */
  const handleAddNgRule = useCallback(() => {
    if (!responseActionTarget) return;
    onOpenNgSettings(responseActionTarget);
    setResponseActionTarget(null);
  }, [onOpenNgSettings, responseActionTarget, setResponseActionTarget]);

  /** 長押ししたレスを初期値として独立した名前付け設定画面を開く。 */
  const handleOpenResponseAliasSettings = useCallback(() => {
    if (!responseActionTarget) return;
    onOpenAliasSettings({
      ...responseActionTarget,
      boardUrl,
      secondaryIdAvailable: parsedDatRef.current.some(
        (response) => Boolean(response.secondaryId) && response.secondaryId !== "???",
      ),
    });
    setResponseActionTarget(null);
  }, [boardUrl, onOpenAliasSettings, parsedDatRef, responseActionTarget, setResponseActionTarget]);

  /** 本文中の有効なワッチョイとIDを抽出し、一括登録の確認画面へ渡す。 */
  const handleImportBodyIdentities = useCallback(() => {
    if (!responseActionTarget) return;
    const knownIds = parsedDatRef.current.flatMap((response) => [response.id, response.secondaryId]);
    const patterns = extractNgIdentityPatternsFromBody(responseActionTarget.body, knownIds);
    if (patterns.wacchoi.length + patterns.id.length === 0) return;
    const preferredField = patterns.wacchoi.length > 0 ? "wacchoi" : "id";
    onOpenNgSettings({
      ...responseActionTarget,
      preferredField,
      preferredPattern: patterns[preferredField][0],
      sourceLabel: `レス ${responseActionTarget.index} の本文`,
      bulkIdentityPatterns: patterns,
    });
    setResponseActionTarget(null);
  }, [onOpenNgSettings, parsedDatRef.current, responseActionTarget, setResponseActionTarget]);

  /** 選択したレスのAA自動判定を、現在と反対の表示へ上書きする。 */
  const handleToggleResponseAsciiArt = useCallback(() => {
    if (!responseActionTarget) return;
    setAsciiArtOverrides((current) => {
      const next = new Map(current);
      const enabled = current.get(responseActionTarget.hash) ?? getDetectedAsciiArt(responseActionTarget);
      next.set(responseActionTarget.hash, !enabled);
      return next;
    });
    setResponseActionTarget(null);
  }, [getDetectedAsciiArt, responseActionTarget, setResponseActionTarget, setAsciiArtOverrides]);

  /** 選択したレスの自分レス状態を即時反映し、スレッド単位で端末へ保存する。 */
  const handleToggleOwnPost = useCallback(() => {
    if (!responseActionTarget) return;
    const targetHash = responseActionTarget.hash;
    const marked = !ownPostHashes.has(targetHash);
    const operationToken = {};
    ownPostMutationTokensRef.current.set(targetHash, operationToken);
    setOwnPostHashes((current) => {
      const next = new Set(current);
      if (marked) next.add(targetHash);
      else next.delete(targetHash);
      return next;
    });
    setResponseActionTarget(null);
    void setOwnPostMarked(url, targetHash, marked)
      .then((savedHashes) => {
        if (ownPostMutationTokensRef.current.get(targetHash) !== operationToken) return;
        ownPostMutationTokensRef.current.delete(targetHash);
        setOwnPostHashes((current) => {
          const next = new Set(current);
          if (savedHashes.has(targetHash)) next.add(targetHash);
          else next.delete(targetHash);
          return next;
        });
      })
      .catch((reason) => {
        if (ownPostMutationTokensRef.current.get(targetHash) === operationToken) {
          ownPostMutationTokensRef.current.delete(targetHash);
          setOwnPostHashes((current) => {
            const next = new Set(current);
            if (marked) next.delete(targetHash);
            else next.add(targetHash);
            return next;
          });
        }
        reportError(
          "自分のレス設定を保存できませんでした",
          reason instanceof Error ? reason.message : "自分のレス設定を保存できませんでした",
        );
      });
  }, [
    ownPostHashes,
    reportError,
    responseActionTarget,
    url,
    setOwnPostHashes,
    setResponseActionTarget,
    ownPostMutationTokensRef.current.set,
    ownPostMutationTokensRef.current.get,
    ownPostMutationTokensRef.current.delete,
  ]);

  const knownBoardUrlSet = useMemo(() => {
    const startedAt = performance.now();
    const urls = getOrCreateKnownBoardUrlSet(knownBoardUrls);
    traceThreadLayout("known-board-urls-ready", {
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      itemCount: knownBoardUrls.length,
    });
    return urls;
  }, [knownBoardUrls]);

  /** 掲示板URLはアプリ内、それ以外のURLは端末のブラウザで開く。 */
  const handleUrlPress = useCallback(
    (targetUrl: string, boardDestination: BulletinBoardDestination | null) => {
      if (boardDestination) {
        onOpenBoardUrl(boardDestination);
        return;
      }
      void openExternalUrl(targetUrl).catch((reason) => {
        reportError("リンクを開けませんでした", reason instanceof Error ? reason.message : "URLを開けませんでした");
      });
    },
    [onOpenBoardUrl, reportError],
  );

  /** URLの長押し操作を開き、レス全体の長押しメニューとは排他的に表示する。 */
  const handleUrlLongPress = useCallback(
    (targetUrl: string, responseNumber: number) => {
      setResponseActionTarget(null);
      setLinkActionTarget({ url: targetUrl, responseNumber });
    },
    [setLinkActionTarget, setResponseActionTarget],
  );

  /** 選択したURLをクリップボードへコピーする。 */
  const handleCopyUrl = useCallback(() => {
    if (!linkActionTarget) return;
    void Clipboard.setStringAsync(linkActionTarget.url).catch(() => undefined);
    setLinkActionTarget(null);
  }, [linkActionTarget, setLinkActionTarget]);

  /** 選択したURLを本文の部分一致NG候補として設定画面へ渡す。 */
  const handleAddUrlNgRule = useCallback(() => {
    if (!linkActionTarget) return;
    onOpenNgSettings({
      index: linkActionTarget.responseNumber,
      name: "",
      wacchoi: "",
      id: "",
      secondaryId: "",
      body: linkActionTarget.url,
      preferredField: "body",
      preferredPattern: linkActionTarget.url,
      sourceLabel: "リンク",
    });
    setLinkActionTarget(null);
  }, [linkActionTarget, onOpenNgSettings, setLinkActionTarget]);

  /** 選択したURLを現在のプラットフォームの共有画面へ渡す。 */
  const handleShareUrl = useCallback(() => {
    if (!linkActionTarget) return;
    const targetUrl = linkActionTarget.url;
    setLinkActionTarget(null);
    const request =
      Platform.OS === "android"
        ? Share.share({ title: "リンクを共有", message: targetUrl }, { dialogTitle: "リンクを共有" })
        : Share.share({ title: "リンクを共有", url: targetUrl });
    void request.catch(() => Alert.alert("共有できません", "この端末ではリンクの共有機能を利用できません。"));
  }, [linkActionTarget, setLinkActionTarget]);

  return {
    handlePress,
    handlePopupAnchorPress,
    handlePopupClose,
    handlePopupBack,
    handleIdentityPress,
    handlePopupIdentityPress,
    handleResponseLongPress,
    handlePopupResponseLongPress,
    handleResponseLongPressMove,
    handleResponseLongPressEnd,
    handleResponseLongPressCancel,
    getDetectedAsciiArt,
    handleReplyToResponse,
    handlePrepareNextThread,
    handleCopyResponse,
    handleSaveResponseMemo,
    handleAddNgRule,
    handleOpenResponseAliasSettings,
    handleImportBodyIdentities,
    handleToggleResponseAsciiArt,
    handleToggleOwnPost,
    knownBoardUrlSet,
    handleUrlPress,
    handleUrlLongPress,
    handleCopyUrl,
    handleAddUrlNgRule,
    handleShareUrl,
  };
}

export type ThreadActions = ReturnType<typeof useThreadActions>;
