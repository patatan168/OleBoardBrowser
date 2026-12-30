/** 仮想リストへ渡すレス高の推定値・実測キー・スナップショットを管理する。 */
import { useCallback, useMemo, useRef } from "react";
import { getThreadResponseHash } from "@/functions/common/getThreadResponseHash";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { getThumbnailWidth } from "@/functions/media/mediaSettings";
import { MEDIA_LAYOUT_IMAGE, MEDIA_LAYOUT_NONE, summarizeMediaLinks } from "@/functions/media/mediaUrl";
import type { NgMatch } from "@/functions/ng/ngRules";
import { getAsciiArtLayout } from "@/functions/thread/asciiArtLayout";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { getCollapsedResponseBody } from "@/functions/thread/longResponseCollapse";
import { getResponseAliasName } from "@/functions/thread/responseAliasStorage";
import { getDeferredMediaMountHeight } from "@/functions/thread/responseBodyRenderProgress";
import {
  estimateInitialResponseBodyHeight,
  estimateInitialResponseChromeHeight,
  estimateInitialResponseChromeHeightFromHint,
  estimateResponseBodyHeight,
} from "@/functions/thread/responseHeightEstimate";
import { getResponseIdentityOccurrence, type ResponseIdentityIndex } from "@/functions/thread/responseIdentity";
import {
  getOrCreateResponseLayoutCacheKey,
  getOrCreateResponseLayoutKeySequence,
  getResponseLayoutMarker,
  getSimpleResponseLayoutCacheKey,
  type ResponseLayoutKeySequence,
  withResponseTreeLayout,
} from "@/functions/thread/responseLayoutCacheKey";
import {
  createThreadLayoutEstimateSnapshotIdentity,
  getThreadLayoutEstimateSnapshot,
} from "@/functions/thread/threadLayoutEstimateSnapshot";
import { saveThreadLayoutEstimateSnapshot } from "@/functions/thread/threadLayoutEstimateStorage";
import { appendThreadLayoutKeysHashNative } from "@/functions/thread/threadLayoutKeyHashNative";
import { traceThreadLayout } from "@/functions/thread/threadLayoutTrace";
import { getAsciiArtMeasurementText, getThreadBodyTopMargin } from "./responseBodyStyle";
import { getResponseContentWidth, getResponseTreeIndent, READ_MARKER_ESTIMATED_HEIGHT } from "./responseCellLayout";
import type { ResponseDisplay } from "./responseContentTypes";
import type { ThreadPresentationRuntimeDependencies } from "./threadScreenDependencies";

/** 高さへ影響するレス外枠の変更時に、旧実測高と保存スナップショットを再利用させない世代。 */
const RESPONSE_LAYOUT_SCHEMA_VERSION = 12;
const COLLAPSE_CONTROL_ESTIMATED_HEIGHT = 44;

type ResponseLayoutRuntime = Pick<
  ThreadPresentationRuntimeDependencies,
  | "asciiArtOverrides"
  | "boardDefaultName"
  | "boardResponseAliases"
  | "ephemeral"
  | "interactionSettings"
  | "mediaSettings"
  | "rawSearchActive"
  | "readBoundaryMarkerLayoutRef"
  | "responseAliasMap"
  | "revealedNgIndexes"
  | "renderedSearchActive"
  | "treeMode"
  | "url"
  | "viewportWidth"
>;

type ResponseLayoutInput = {
  displayedDat: readonly TreeResponse[];
  ngFilteredDat: readonly typeParseDat[];
  expandedLongResponses: ReadonlySet<string>;
  ngMatchesByIndex: ReadonlyMap<number, NgMatch>;
  readMarkerAfterResponseNumber: number | null;
  readMarkerResponseNumber: number | null;
  responseIdentityIndex: ResponseIdentityIndex;
  responseReferenceCounts: ReadonlyMap<number, number>;
  getResponseAsciiArtEnabled: (item: typeParseDat) => boolean;
  getResponseDisplay: (item: typeParseDat) => ResponseDisplay;
  getResponseDisplayName: (item: typeParseDat) => string;
};

/**
 * 未実測レスの高さ、実測再利用キー、通常一覧の保存済み高さを仮想リスト用に組み立てる。
 * @param runtime 幅、表示設定、NG公開状態と既読線の実測参照。
 * @param input 表示順、既読線の位置、必要なときだけ本文を準備する操作。
 * @returns 初期配置・スクロール補正に使う寸法と、推定完了時の保存処理。
 */
export function useThreadResponseLayout(runtime: ResponseLayoutRuntime, input: ResponseLayoutInput) {
  const {
    asciiArtOverrides,
    boardDefaultName,
    boardResponseAliases,
    ephemeral,
    interactionSettings,
    mediaSettings,
    rawSearchActive,
    readBoundaryMarkerLayoutRef,
    responseAliasMap,
    revealedNgIndexes,
    renderedSearchActive,
    treeMode,
    url,
    viewportWidth,
  } = runtime;
  const {
    displayedDat,
    ngFilteredDat,
    expandedLongResponses,
    ngMatchesByIndex,
    readMarkerAfterResponseNumber,
    readMarkerResponseNumber,
    responseIdentityIndex: allIdentities,
    responseReferenceCounts: allReferences,
    getResponseAsciiArtEnabled,
    getResponseDisplay,
    getResponseDisplayName,
  } = input;
  const responseIdentityIndex = interactionSettings.simpleResponseDisplay ? null : allIdentities;
  const responseReferenceCounts = interactionSettings.simpleResponseDisplay ? null : allReferences;
  const bodyTopMargin = getThreadBodyTopMargin(interactionSettings);
  const normalResponseBodyWidth = getResponseContentWidth(
    viewportWidth,
    0,
    interactionSettings.responseHorizontalPadding,
  );
  /**
   * 未実測レスの初期外寸を、生本文とメディア種別の要約から軽量に概算する。
   * 生本文のヒントと種別だけを使い、実表示後の onLayout で実測高を得る。
   * @param item 一覧上のレス。
   * @returns 既読線と未展開時の操作ボタンを含む初期高（dp）。
   */
  const estimateRow = useCallback(
    (item: TreeResponse, quoted: boolean) => {
      if (ngMatchesByIndex.get(item.index)?.displayMode === "tap-to-reveal" && !revealedNgIndexes.has(item.index)) {
        return 48;
      }
      const responseBodyWidth = item.treeIndentLevel
        ? getResponseContentWidth(
            viewportWidth,
            getResponseTreeIndent(item),
            interactionSettings.responseHorizontalPadding,
          )
        : normalResponseBodyWidth;
      let chromeHeight: number;
      if (!responseIdentityIndex || !responseReferenceCounts) {
        chromeHeight =
          interactionSettings.responseSeparatorTopPadding + interactionSettings.responseSeparatorBottomPadding;
      } else {
        const referenceCount = responseReferenceCounts.get(item.index) ?? 0;
        const treeParent = item.treeParent ?? null;
        const displayAlias = getResponseAliasName(responseAliasMap, item);
        const displayName = getResponseDisplayName(item);
        const headerDisplayName = displayAlias
          ? `［${displayAlias}］ ${displayName}`
          : displayName === ""
            ? ""
            : undefined;
        const idOccurrence = getResponseIdentityOccurrence(responseIdentityIndex, "id", item.index);
        const secondaryIdOccurrence = getResponseIdentityOccurrence(responseIdentityIndex, "secondaryId", item.index);
        const wacchoiOccurrence = getResponseIdentityOccurrence(responseIdentityIndex, "wacchoi", item.index);
        if (item.headerLayoutHint && !displayAlias) {
          // 解析済みの文字幅で計算できる全レスへ、未使用のヘッダー複製を作らない。
          chromeHeight = estimateInitialResponseChromeHeightFromHint(
            item,
            item.headerLayoutHint,
            referenceCount,
            treeParent,
            responseBodyWidth,
            interactionSettings.responseVerticalPadding,
            interactionSettings.responseHeaderFontSize,
            interactionSettings.responseHeaderLineHeight,
            idOccurrence,
            secondaryIdOccurrence,
            wacchoiOccurrence,
            headerDisplayName,
          );
        } else {
          chromeHeight = estimateInitialResponseChromeHeight(
            {
              ...item,
              displayName: headerDisplayName,
              referenceCount,
              treeParent,
              idOccurrence,
              secondaryIdOccurrence,
              wacchoiOccurrence,
            },
            responseBodyWidth,
            interactionSettings.responseVerticalPadding,
            interactionSettings.responseHeaderFontSize,
            interactionSettings.responseHeaderLineHeight,
          );
        }
        // 描画と同じ上下個別余白へ置き換える。本文・メディアの推定は変えない。
        chromeHeight +=
          interactionSettings.responseSeparatorTopPadding +
          interactionSettings.responseSeparatorBottomPadding -
          interactionSettings.responseVerticalPadding * 2;
      }
      const collapsedBody =
        interactionSettings.longResponseCollapseEnabled && !expandedLongResponses.has(item.hash)
          ? getCollapsedResponseBody(item.body, interactionSettings.longResponseThreshold)
          : null;
      let estimate =
        chromeHeight +
        estimateInitialResponseBodyHeight(
          collapsedBody ?? item.body,
          responseBodyWidth,
          interactionSettings.responseBodyFontSize,
          interactionSettings.responseBodyLineHeight,
          bodyTopMargin,
          collapsedBody === null ? item.bodyLayoutHint : undefined,
        );
      if (collapsedBody !== null) estimate += COLLAPSE_CONTROL_ESTIMATED_HEIGHT;
      if (!quoted && (item.index === readMarkerResponseNumber || item.index === readMarkerAfterResponseNumber)) {
        estimate += READ_MARKER_ESTIMATED_HEIGHT;
      }
      const mediaLayoutHint = item.mediaLayoutHint;
      const mediaSummary =
        collapsedBody === null && mediaLayoutHint === undefined && item.bodyHasUrlScheme !== false
          ? summarizeMediaLinks(item.body)
          : null;
      const hasMedia =
        mediaLayoutHint === undefined ? mediaSummary?.hasMedia === true : mediaLayoutHint !== MEDIA_LAYOUT_NONE;
      if (hasMedia && collapsedBody === null) {
        const hasImage =
          mediaLayoutHint === undefined ? mediaSummary?.hasImage === true : mediaLayoutHint === MEDIA_LAYOUT_IMAGE;
        estimate += getDeferredMediaMountHeight(getThumbnailWidth(mediaSettings.thumbnailSize), hasImage);
      }
      return estimate;
    },
    [
      interactionSettings.responseBodyFontSize,
      interactionSettings.longResponseCollapseEnabled,
      interactionSettings.longResponseThreshold,
      expandedLongResponses,
      interactionSettings.responseBodyLineHeight,
      bodyTopMargin,
      interactionSettings.responseHorizontalPadding,
      interactionSettings.responseHeaderFontSize,
      interactionSettings.responseHeaderLineHeight,
      interactionSettings.responseVerticalPadding,
      interactionSettings.responseSeparatorTopPadding,
      interactionSettings.responseSeparatorBottomPadding,
      mediaSettings.thumbnailSize,
      ngMatchesByIndex,
      normalResponseBodyWidth,
      readMarkerAfterResponseNumber,
      readMarkerResponseNumber,
      revealedNgIndexes,
      responseReferenceCounts,
      responseAliasMap,
      getResponseDisplayName,
      responseIdentityIndex,
      viewportWidth,
    ],
  );

  /** 引用を伴うセルだけ親の高さを足す。既読線は新着側に一度だけ含める。 */
  const estimateResponseHeight = useCallback(
    (item: TreeResponse) => estimateRow(item, false) + (item.treeRepost ? estimateRow(item.treeRepost, true) : 0),
    [estimateRow],
  );

  /**
   * 表示用のAA本文から、トークン化やメディア抽出を挟まずセル高を求める。
   * @param item 表示直前のレス。
   * @returns AA準備後のセル高（dp）。非AA・非表示・折りたたみ中は undefined。
   */
  const getPreparedItemHeight = useCallback(
    (item: TreeResponse) => {
      if (ngMatchesByIndex.get(item.index)?.displayMode === "tap-to-reveal" && !revealedNgIndexes.has(item.index))
        return undefined;
      if (!getResponseAsciiArtEnabled(item)) return undefined;
      const { body } = getResponseDisplay(item);
      if (
        interactionSettings.longResponseCollapseEnabled &&
        !expandedLongResponses.has(item.hash) &&
        getCollapsedResponseBody(body, interactionSettings.longResponseThreshold) !== null
      ) {
        return undefined;
      }
      const treeIndent = getResponseTreeIndent(item);
      const width = getResponseContentWidth(viewportWidth, treeIndent, interactionSettings.responseHorizontalPadding);
      return (
        estimateResponseHeight(item) -
        estimateInitialResponseBodyHeight(
          item.body,
          width,
          interactionSettings.responseBodyFontSize,
          interactionSettings.responseBodyLineHeight,
          bodyTopMargin,
          item.bodyLayoutHint,
        ) +
        estimateResponseBodyHeight(
          body,
          width,
          true,
          getAsciiArtLayout(
            getAsciiArtMeasurementText(body, item.index, interactionSettings.simpleResponseDisplay),
            width,
            interactionSettings.responseBodyFontSize,
          ).lineHeight,
          interactionSettings.responseBodyFontSize,
          interactionSettings.responseBodyLineHeight,
          bodyTopMargin,
        )
      );
    },
    [
      estimateResponseHeight,
      expandedLongResponses,
      getResponseAsciiArtEnabled,
      getResponseDisplay,
      interactionSettings.simpleResponseDisplay,
      interactionSettings.longResponseCollapseEnabled,
      interactionSettings.longResponseThreshold,
      interactionSettings.responseBodyFontSize,
      interactionSettings.responseBodyLineHeight,
      bodyTopMargin,
      interactionSettings.responseHorizontalPadding,
      ngMatchesByIndex,
      revealedNgIndexes,
      viewportWidth,
    ],
  );

  const measuredReadMarkerHeight =
    readBoundaryMarkerLayoutRef.current?.url === url
      ? readBoundaryMarkerLayoutRef.current.height
      : READ_MARKER_ESTIMATED_HEIGHT;
  const readBoundaryAnchor = useMemo(
    () =>
      readMarkerResponseNumber !== null
        ? { itemKey: String(readMarkerResponseNumber), edge: "start" as const, height: measuredReadMarkerHeight }
        : readMarkerAfterResponseNumber !== null
          ? { itemKey: String(readMarkerAfterResponseNumber), edge: "end" as const, height: measuredReadMarkerHeight }
          : undefined,
    [measuredReadMarkerHeight, readMarkerAfterResponseNumber, readMarkerResponseNumber],
  );
  /** 既読線の移動分だけを、レス本体の実測高とは分けてモデル切替へ伝える。 */
  const getResponseFixedHeightAdjustment = useCallback(
    (item: TreeResponse) =>
      item.index === readMarkerResponseNumber || item.index === readMarkerAfterResponseNumber
        ? measuredReadMarkerHeight
        : 0,
    [measuredReadMarkerHeight, readMarkerAfterResponseNumber, readMarkerResponseNumber],
  );

  /** 全レスで共通する高さキャッシュ条件を一度だけ文字列化する。 */
  const responseLayoutContextKey = useMemo(
    () =>
      getThreadResponseHash(
        [
          interactionSettings.simpleResponseDisplay
            ? `simple-v${RESPONSE_LAYOUT_SCHEMA_VERSION}`
            : `layout-v${RESPONSE_LAYOUT_SCHEMA_VERSION}`,
          url,
          viewportWidth,
          mediaSettings.thumbnailSize,
          interactionSettings.collapseLargeResponseBlankLineRuns ? "collapse-blank" : "keep-blank",
          interactionSettings.trimResponseTrailingBlankLines ? "trim-tail" : "keep-tail",
          interactionSettings.trimResponseLineEndWhitespace ? "trim-line-end" : "keep-line-end",
          `long-collapse-${interactionSettings.longResponseCollapseEnabled ? interactionSettings.longResponseThreshold : "off"}`,
          `body-font-${interactionSettings.responseBodyFontSize}`,
          `body-line-${interactionSettings.responseBodyLineHeight}`,
          `body-top-${bodyTopMargin}`,
          `padding-x-${interactionSettings.responseHorizontalPadding}`,
          `padding-y-${interactionSettings.responseVerticalPadding}`,
          `separator-top-${interactionSettings.responseSeparatorTopPadding}`,
          `separator-bottom-${interactionSettings.responseSeparatorBottomPadding}`,
          ...(interactionSettings.simpleResponseDisplay
            ? []
            : [
                `hidden-name-${interactionSettings.hideDefaultResponseName ? JSON.stringify(boardDefaultName ?? null) : "off"}`,
                `header-font-${interactionSettings.responseHeaderFontSize}`,
                `header-line-${interactionSettings.responseHeaderLineHeight}`,
                `aliases-${JSON.stringify(boardResponseAliases)}`,
              ]),
        ].join(":"),
      ),
    [
      interactionSettings.collapseLargeResponseBlankLineRuns,
      interactionSettings.longResponseCollapseEnabled,
      interactionSettings.longResponseThreshold,
      interactionSettings.responseBodyFontSize,
      interactionSettings.responseBodyLineHeight,
      bodyTopMargin,
      interactionSettings.responseHeaderFontSize,
      interactionSettings.responseHeaderLineHeight,
      interactionSettings.simpleResponseDisplay,
      interactionSettings.responseHorizontalPadding,
      interactionSettings.responseVerticalPadding,
      interactionSettings.responseSeparatorTopPadding,
      interactionSettings.responseSeparatorBottomPadding,
      interactionSettings.trimResponseLineEndWhitespace,
      interactionSettings.trimResponseTrailingBlankLines,
      mediaSettings.thumbnailSize,
      boardResponseAliases,
      boardDefaultName,
      interactionSettings.hideDefaultResponseName,
      url,
      viewportWidth,
    ],
  );

  /** 幅と表示形態が一致する場合だけ、過去に実測したレス高を再利用する。 */
  const getResponseLayoutCacheKey = useCallback(
    (item: TreeResponse) => {
      const common = {
        asciiArtOverride: asciiArtOverrides.get(item.hash),
        contextKey: responseLayoutContextKey,
        item,
        marker: getResponseLayoutMarker(item.index, readMarkerResponseNumber, readMarkerAfterResponseNumber),
        expanded: interactionSettings.longResponseCollapseEnabled && expandedLongResponses.has(item.hash),
        ngHidden:
          ngMatchesByIndex.get(item.index)?.displayMode === "tap-to-reveal" && !revealedNgIndexes.has(item.index),
      };
      if (!responseIdentityIndex || !responseReferenceCounts) return getSimpleResponseLayoutCacheKey(common);
      return getOrCreateResponseLayoutCacheKey({
        ...common,
        idOccurrence: getResponseIdentityOccurrence(responseIdentityIndex, "id", item.index),
        referenceCount: responseReferenceCounts.get(item.index) ?? 0,
        secondaryIdOccurrence: getResponseIdentityOccurrence(responseIdentityIndex, "secondaryId", item.index),
        wacchoiOccurrence: getResponseIdentityOccurrence(responseIdentityIndex, "wacchoi", item.index),
      });
    },
    [
      asciiArtOverrides,
      expandedLongResponses,
      interactionSettings.longResponseCollapseEnabled,
      ngMatchesByIndex,
      readMarkerAfterResponseNumber,
      readMarkerResponseNumber,
      responseIdentityIndex,
      responseLayoutContextKey,
      responseReferenceCounts,
      revealedNgIndexes,
    ],
  );
  const layoutEstimateSnapshotEligible = !ephemeral && !treeMode && !rawSearchActive && !renderedSearchActive;
  const normalLayoutKeySequenceRef = useRef<ResponseLayoutKeySequence | null>(null);
  const treeLayoutKeySequenceRef = useRef<ResponseLayoutKeySequence | null>(null);
  const normalKeyBuilderRef = useRef<typeof getResponseLayoutCacheKey | null>(null);
  // 非表示側のキー列と計算関数が以前のスレッドの本文・ID索引を保持しないようにする。
  const layoutUrlRef = useRef(url);
  if (layoutUrlRef.current !== url) {
    layoutUrlRef.current = url;
    normalLayoutKeySequenceRef.current = null;
    treeLayoutKeySequenceRef.current = null;
    normalKeyBuilderRef.current = null;
  }
  // 検索中も更新後の通常一覧から照合キーを準備し、検索解除に全件計算を集中させない。
  // 並びも字下げも同じツリーでは通常表示のキー列を共有する。
  const treeLayout = treeMode && displayedDat !== ngFilteredDat;
  const layoutDat = treeLayout ? (renderedSearchActive ? null : displayedDat) : ngFilteredDat;
  const sequenceRef = treeLayout ? treeLayoutKeySequenceRef : normalLayoutKeySequenceRef;
  const layoutKeys = useMemo(() => {
    if (!layoutDat || layoutDat.length === 0) return undefined;
    const startedAt = performance.now();
    const previous = sequenceRef.current;
    // 文字サイズ・NG・既読線などが変わるとキー生成関数も変わる。連番でない位置は通常の算出へ戻す。
    const normal = normalLayoutKeySequenceRef.current;
    const baseKeys =
      treeLayout && normalKeyBuilderRef.current === getResponseLayoutCacheKey && normal?.input.items === ngFilteredDat
        ? normal.keys
        : undefined;
    const sequence = getOrCreateResponseLayoutKeySequence(
      previous,
      {
        items: layoutDat,
        expandedLongResponses,
        asciiArtOverrides,
        ngMatchesByIndex,
        readMarkerAfterResponseNumber,
        readMarkerResponseNumber,
        responseIdentityIndex,
        contextKey: responseLayoutContextKey,
        responseReferenceCounts,
        revealedNgIndexes,
      },
      baseKeys
        ? (item) => {
            const position = item.index - 1;
            const source = ngFilteredDat[position];
            return source?.index === item.index && source.hash === item.hash
              ? withResponseTreeLayout(baseKeys[position], item)
              : getResponseLayoutCacheKey(item);
          }
        : getResponseLayoutCacheKey,
    );
    if (!treeLayout) normalKeyBuilderRef.current = getResponseLayoutCacheKey;
    sequenceRef.current = sequence;
    traceThreadLayout("layout-cache-key-build", {
      durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
      itemCount: sequence.keys.length,
      reused: sequence === previous,
    });
    return sequence.keys;
  }, [
    asciiArtOverrides,
    expandedLongResponses,
    layoutDat,
    ngFilteredDat,
    treeLayout,
    sequenceRef,
    getResponseLayoutCacheKey,
    ngMatchesByIndex,
    readMarkerAfterResponseNumber,
    readMarkerResponseNumber,
    responseIdentityIndex,
    responseLayoutContextKey,
    responseReferenceCounts,
    revealedNgIndexes,
  ]);
  // 両モードで直近のキー列を再利用する。永続化する初期高は従来どおり通常表示だけ。
  const itemLayoutCacheKeys = useMemo(() => {
    if (layoutDat === displayedDat) return layoutKeys;
    if (treeMode || !layoutKeys || !layoutDat) return undefined;
    // NG除外で連番が崩れた位置や元のレスと異なる行だけ個別に算出する。
    return displayedDat.map((item) => {
      const position = item.index - 1;
      return layoutDat[position] === item ? layoutKeys[position] : getResponseLayoutCacheKey(item);
    });
  }, [displayedDat, getResponseLayoutCacheKey, layoutDat, layoutKeys, treeMode]);
  const snapshotKeys = layoutEstimateSnapshotEligible ? itemLayoutCacheKeys : undefined;
  /** 照合または保存時に、既読線を正規化した高さの識別子を求める。 */
  const buildLayoutEstimateSnapshotIdentity = useCallback(
    (cacheKeys: readonly string[]) => {
      const startedAt = performance.now();
      const identity = createThreadLayoutEstimateSnapshotIdentity(cacheKeys, url, appendThreadLayoutKeysHashNative);
      traceThreadLayout("layout-snapshot-identity-build", {
        durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
        itemCount: cacheKeys.length,
      });
      return identity;
    },
    [url],
  );
  const storedLayoutEstimateSnapshot = useMemo(
    () =>
      snapshotKeys
        ? getThreadLayoutEstimateSnapshot(
            url,
            () => buildLayoutEstimateSnapshotIdentity(snapshotKeys),
            displayedDat.length,
          )
        : null,
    [buildLayoutEstimateSnapshotIdentity, displayedDat.length, snapshotKeys, url],
  );
  const initialEstimatedItemHeights = useMemo(() => {
    if (!storedLayoutEstimateSnapshot) return undefined;
    traceThreadLayout("layout-estimate-snapshot-hit", { itemCount: storedLayoutEstimateSnapshot.heights.length });
    return storedLayoutEstimateSnapshot.heights.map((height, index) => {
      const responseNumber = displayedDat[index]?.index;
      return responseNumber === readMarkerResponseNumber || responseNumber === readMarkerAfterResponseNumber
        ? height + READ_MARKER_ESTIMATED_HEIGHT
        : height;
    });
  }, [displayedDat, readMarkerAfterResponseNumber, readMarkerResponseNumber, storedLayoutEstimateSnapshot]);
  /**
   * 通常一覧の初期高さから移動可能な既読線の高さを除き、次回の初期配置用に保存する。
   * @param heights 一覧の表示順に並んだ初期推定高（dp）。
   * @remarks 保存失敗時は、次回も推定高を再計算する。
   */
  const handleInitialEstimatedItemHeightsReady = useCallback(
    (heights: readonly number[]) => {
      if (!snapshotKeys || storedLayoutEstimateSnapshot || heights.length !== displayedDat.length) {
        return;
      }
      const normalizedHeights = heights.map((height, index) => {
        const responseNumber = displayedDat[index]?.index;
        return responseNumber === readMarkerResponseNumber || responseNumber === readMarkerAfterResponseNumber
          ? Math.max(1, height - READ_MARKER_ESTIMATED_HEIGHT)
          : height;
      });
      void saveThreadLayoutEstimateSnapshot(url, {
        heights: normalizedHeights,
        identity: buildLayoutEstimateSnapshotIdentity(snapshotKeys),
      }).catch(() => undefined);
    },
    [
      displayedDat,
      buildLayoutEstimateSnapshotIdentity,
      snapshotKeys,
      readMarkerAfterResponseNumber,
      readMarkerResponseNumber,
      storedLayoutEstimateSnapshot,
      url,
    ],
  );
  return {
    estimateResponseHeight,
    getPreparedItemHeight,
    getResponseFixedHeightAdjustment,
    readBoundaryAnchor,
    getResponseLayoutCacheKey,
    itemLayoutCacheKeys,
    initialEstimatedItemHeights,
    // 保存対象外のツリー・検索結果・復元済み一覧で全件分の高さ配列を複製しない。
    handleInitialEstimatedItemHeightsReady:
      snapshotKeys && !storedLayoutEstimateSnapshot ? handleInitialEstimatedItemHeightsReady : undefined,
  };
}
