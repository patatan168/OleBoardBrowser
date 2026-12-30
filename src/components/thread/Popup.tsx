/** レスの本文スタイルを通常一覧と共有し、専用ヘッダーを持つポップアップを表示する。 */
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type LayoutChangeEvent, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { getPopupVerticalMargin } from "@/components/common/usePopupLayout";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { DARK_THREAD_POPUP_SURFACE_COLOR, LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import { createResponseContextModel, type TreeResponse } from "@/functions/thread/createResponseTree";
import { getInitialItemViewPosition } from "@/functions/thread/virtualizedRenderRange";
import { type PopupMediaVisibilityController, usePopupMediaVisibility } from "./PopupMediaVisibility";
import { type PopupResponseFlickHandlers, PopupResponseRow, type PopupResponseRowProps } from "./PopupResponseRow";
import {
  estimatePopupRowHeight,
  getPopupBodyWidth,
  getPopupInitialRowHeight,
  getPopupTreeIndent,
  popupLayoutKey,
  popupModalPresentation,
} from "./popupTreeLayout";
import { ThreadPopupHeader, TREE_POPUP_HEADER_HEIGHT } from "./ThreadPopupHeader";
import { usePopupPanelWidth } from "./usePopupPanelWidth";
import { useResponseLongPressFlick } from "./useResponseLongPressFlick";
import { VirtualPopupTree } from "./VirtualPopupTree";

type PopupPosition = {
  x: number;
  y: number;
};

type PopupProps = PopupResponseRowProps &
  PopupResponseFlickHandlers & {
    items: readonly TreeResponse[];
    targets: readonly number[];
    title?: string;
    initialScrollToEnd?: boolean;
    position: PopupPosition | null;
    embedded?: boolean;
    gestureOverlay?: ReactNode;
    decelerationRate?: number | "normal";
    interactionEnabled: boolean;
    onGestureClose: () => void;
    canGoBack: boolean;
    onBack: () => void;
    onClose: () => void;
  };

// 短い会話だけ全行を測り、長い会話は初回から最大高を割り当てる。
const MAX_MEASURED_TREE_ROWS = 16;
const POPUP_MAX_WIDTH = 400;
const POPUP_MAX_HEIGHT = 420;
const POPUP_MARGIN = 12;
const CURSOR_GAP = 16;
const MAX_MULTI_ANCHOR_RESPONSES = 100;
const NATIVE_POPUP_VERTICAL_MARGIN = 64;

type TreePanelProps = PopupResponseRowProps &
  PopupResponseFlickHandlers & {
    tree: TreeResponse[];
    initialWidth: number;
    maxHeight: number;
    virtualized: boolean;
    initialIndex: number;
    title: string;
    highlightedTargetResponseNumbers: ReadonlySet<number>;
    initialScrollToEnd?: boolean;
    focusedResponseNumber: number | null;
    decelerationRate?: number | "normal";
    interactionEnabled: boolean;
    canGoBack: boolean;
    onBack: () => void;
    onClose: () => void;
    onPreferredHeightChange?: (height: number) => void;
  };

/** レスツリー本体と、履歴戻り・全体を閉じる操作を表示する。 */
function TreePanel({
  tree,
  initialWidth,
  maxHeight,
  virtualized,
  decelerationRate,
  initialIndex,
  title,
  highlightedTargetResponseNumbers,
  sourceResponseNumber,
  initialScrollToEnd = false,
  focusedResponseNumber,
  onResponseLongPress,
  onResponseLongPressMove,
  onResponseLongPressEnd,
  onResponseLongPressCancel,
  interactionEnabled,
  canGoBack,
  onBack,
  onClose,
  onPreferredHeightChange,
  ...rowProps
}: TreePanelProps) {
  const { isDark } = useAppTheme();
  const { panelWidth, density, onPanelLayout } = usePopupPanelWidth(initialWidth);
  // 全高が決まる仮想一覧では、見出しが標準高なら初回計測で再描画しない。
  const [headerHeight, setHeaderHeight] = useState(virtualized ? TREE_POPUP_HEADER_HEIGHT : 0);
  const longPressFlick = useResponseLongPressFlick({
    onStart: onResponseLongPress,
    onMove: onResponseLongPressMove,
    onEnd: onResponseLongPressEnd,
    onCancel: onResponseLongPressCancel,
  });
  const mediaVisibility = usePopupMediaVisibility(
    tree.length,
    initialIndex,
    !virtualized && (initialScrollToEnd || focusedResponseNumber !== null),
  );
  /** 見出しの実寸を保持し、ポップアップ外枠の適正高を算出できるようにする。 */
  const handleHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = event.nativeEvent.layout.height;
    setHeaderHeight((currentHeight) => (currentHeight === nextHeight ? currentHeight : nextHeight));
  }, []);

  // 全件の高さは定数で初期化し、実際に画面へ入る未計測行だけを字下げ後の幅で補正する。
  const { responseBodyStyle, responseHeaderLineHeight } = rowProps;
  const prepareRowHeight = useCallback(
    (item: TreeResponse) => {
      const width = getPopupBodyWidth(panelWidth, getPopupTreeIndent(item), density);
      if (!width) return undefined;
      return estimatePopupRowHeight(
        item,
        width,
        responseHeaderLineHeight,
        responseBodyStyle.fontSize,
        responseBodyStyle.lineHeight,
        Number(responseBodyStyle.marginTop) || 0,
      );
    },
    [density, panelWidth, responseBodyStyle, responseHeaderLineHeight],
  );

  /** 実測一覧と仮想一覧でレスの操作・強調・字下げを揃える。 */
  const renderRow: TreeRowRenderer = (item, itemPosition, onLayout) => {
    const indent = getPopupTreeIndent(item);
    return (
      <PopupResponseRow
        key={item.index}
        {...rowProps}
        item={item}
        variant="anchor"
        isDark={isDark}
        sourceResponseNumber={item.index === sourceResponseNumber ? sourceResponseNumber : undefined}
        indent={indent}
        bodyWidth={getPopupBodyWidth(panelWidth, indent, density)}
        highlightedAnchorTarget={highlightedTargetResponseNumbers.has(item.index)}
        flick={longPressFlick}
        mediaRowIndex={itemPosition}
        mediaVisibility={mediaVisibility}
        onLayout={onLayout}
      />
    );
  };
  return (
    <>
      <ThreadPopupHeader
        appearance="tree"
        title={title}
        caption={sourceResponseNumber === undefined ? undefined : `レス ${sourceResponseNumber} から表示`}
        closeLabel="レスツリーを閉じる"
        onBack={canGoBack ? onBack : undefined}
        onClose={onClose}
        onLayout={handleHeaderLayout}
      />
      {virtualized ? (
        <View style={styles.treeScroll} onLayout={onPanelLayout}>
          <VirtualPopupTree
            tree={tree}
            decelerationRate={decelerationRate}
            initialIndex={initialIndex}
            initialScrollToEnd={initialScrollToEnd}
            viewportHeight={Math.max(1, maxHeight - headerHeight)}
            interactionEnabled={interactionEnabled}
            mediaVisibility={mediaVisibility}
            renderRow={renderRow}
            layoutKey={popupLayoutKey(panelWidth, rowProps)}
            getPreparedItemHeight={prepareRowHeight}
            estimatedHeight={getPopupInitialRowHeight(
              responseHeaderLineHeight,
              responseBodyStyle.lineHeight,
              Number(responseBodyStyle.marginTop) || 0,
            )}
          />
        </View>
      ) : (
        <MeasuredPopupTree
          tree={tree}
          renderRow={renderRow}
          headerHeight={headerHeight}
          decelerationRate={decelerationRate}
          initialIndex={initialIndex}
          mediaVisibility={mediaVisibility}
          initialScrollToEnd={initialScrollToEnd}
          focusedResponseNumber={focusedResponseNumber}
          interactionEnabled={interactionEnabled}
          onPreferredHeightChange={onPreferredHeightChange}
          onPanelLayout={onPanelLayout}
        />
      )}
    </>
  );
}

type TreeRowRenderer = React.ComponentProps<typeof VirtualPopupTree>["renderRow"];
type MeasuredTreeProps = Pick<
  TreePanelProps,
  | "tree"
  | "initialIndex"
  | "focusedResponseNumber"
  | "decelerationRate"
  | "interactionEnabled"
  | "initialScrollToEnd"
  | "onPreferredHeightChange"
> & {
  headerHeight: number;
  mediaVisibility: PopupMediaVisibilityController;
  renderRow: TreeRowRenderer;
  onPanelLayout?: (event: LayoutChangeEvent) => void;
};

/** 短い会話では全行を実測し、内容に合わせて外枠を縮める。 */
function MeasuredPopupTree({
  tree,
  renderRow,
  headerHeight,
  decelerationRate,
  initialIndex,
  mediaVisibility,
  initialScrollToEnd,
  focusedResponseNumber,
  interactionEnabled,
  onPreferredHeightChange,
  onPanelLayout,
}: MeasuredTreeProps) {
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const [viewportHeight, setViewportHeight] = useState(0);

  const [contentHeight, setContentHeight] = useState(0);
  const alignmentInterruptedRef = useRef(!initialScrollToEnd && focusedResponseNumber === null);
  const lastOffsetRef = useRef<number | null>(null);
  const initialScrollFrameRef = useRef<number | null>(null);
  const scrollRequired = viewportHeight > 0 && contentHeight > viewportHeight + 1;

  /** 安価の参照先と表示領域の最新寸法が揃った後、参照先をユーザー操作まで追従させる。 */
  const scrollFocusedResponseToCenter = useCallback(() => {
    if (alignmentInterruptedRef.current || (!initialScrollToEnd && focusedResponseNumber === null)) return;
    if (initialScrollFrameRef.current !== null) return;
    if (viewportHeightRef.current <= 0 || contentHeightRef.current <= 0) return;
    initialScrollFrameRef.current = requestAnimationFrame(() => {
      initialScrollFrameRef.current = null;
      if (alignmentInterruptedRef.current) return;
      const latestResponseLayout = initialScrollToEnd ? undefined : mediaVisibility.getRowLayout(initialIndex);
      const settledViewportHeight = viewportHeightRef.current;
      const settledContentHeight = contentHeightRef.current;
      if (settledViewportHeight <= 0 || settledContentHeight <= 0) return;
      if (settledContentHeight <= settledViewportHeight + 1) {
        lastOffsetRef.current = null;
        mediaVisibility.resumeUpdates();
        return;
      }
      if (!initialScrollToEnd && !latestResponseLayout) return;
      const height = latestResponseLayout?.height ?? 0;
      const centeredY = initialScrollToEnd
        ? settledContentHeight - settledViewportHeight
        : (latestResponseLayout?.y ?? 0) -
          (settledViewportHeight - height) * getInitialItemViewPosition("center", height, settledViewportHeight);
      const targetY = Math.min(settledContentHeight - settledViewportHeight, Math.max(0, centeredY));
      if (lastOffsetRef.current === targetY) return;
      lastOffsetRef.current = targetY;
      scrollViewRef.current?.scrollTo({ y: targetY, animated: false });
      mediaVisibility.resumeUpdates();
      mediaVisibility.setScrollOffset(targetY);
    });
  }, [focusedResponseNumber, initialIndex, initialScrollToEnd, mediaVisibility]);

  const focusRef = useRef({ focusedResponseNumber, scrollFocusedResponseToCenter });
  // 再利用した行では onLayout が再発火しない。保存済みの実寸で新しい参照元に合わせる。
  useLayoutEffect(() => {
    focusRef.current = { focusedResponseNumber, scrollFocusedResponseToCenter };
    lastOffsetRef.current = null;
    alignmentInterruptedRef.current = !initialScrollToEnd && focusedResponseNumber === null;
    scrollFocusedResponseToCenter();
    return () => {
      if (initialScrollFrameRef.current !== null) cancelAnimationFrame(initialScrollFrameRef.current);
      initialScrollFrameRef.current = null;
    };
  }, [focusedResponseNumber, initialScrollToEnd, scrollFocusedResponseToCenter]);

  useEffect(() => {
    if (headerHeight <= 0 || contentHeight <= 0) return;
    onPreferredHeightChange?.(Math.ceil(headerHeight + contentHeight));
  }, [contentHeight, headerHeight, onPreferredHeightChange]);

  /** 行の計測処理を共有し、パネルの高さだけが変わっても各行の操作を作り直さない。 */
  const handleRowLayout = useCallback(
    (event: LayoutChangeEvent, position: number, number: number) => {
      const { y, height } = event.nativeEvent.layout;
      mediaVisibility.setRowLayout(position, y, height);
      if (number === focusRef.current.focusedResponseNumber) focusRef.current.scrollFocusedResponseToCenter();
    },
    [mediaVisibility],
  );

  /** ポップアップの表示領域高を保持し、レス配置済みなら中央へ移動する。 */
  const handleViewportLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      onPanelLayout?.(event);
      viewportHeightRef.current = nextHeight;
      mediaVisibility.setViewportHeight(nextHeight);
      setViewportHeight(nextHeight);
      scrollFocusedResponseToCenter();
    },
    [mediaVisibility, onPanelLayout, scrollFocusedResponseToCenter],
  );

  /** 余白を含まないレス一覧の実寸を保持し、スクロールの必要性を判定する。 */
  const handleContentLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      contentHeightRef.current = nextHeight;
      setContentHeight((currentHeight) => (currentHeight === nextHeight ? currentHeight : nextHeight));
      scrollFocusedResponseToCenter();
    },
    [scrollFocusedResponseToCenter],
  );

  const interruptAlignment = () => {
    alignmentInterruptedRef.current = true;
    mediaVisibility.resumeUpdates();
  };

  return (
    <ScrollView
      decelerationRate={decelerationRate}
      ref={scrollViewRef}
      onLayout={handleViewportLayout}
      onScrollBeginDrag={interruptAlignment}
      {...(Platform.OS === "web"
        ? { onWheel: interruptAlignment, onTouchStart: interruptAlignment, onPointerDown: interruptAlignment }
        : {})}
      onScroll={(event) => mediaVisibility.setScrollOffset(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={48}
      scrollEnabled={interactionEnabled && scrollRequired}
      showsVerticalScrollIndicator={scrollRequired}
      style={Platform.OS === "web" ? styles.treeScroll : styles.measuredScroll}
    >
      <View onLayout={handleContentLayout} style={styles.treeItems}>
        {tree.map((item, index) => renderRow(item, index, handleRowLayout))}
      </View>
    </ScrollView>
  );
}

/** 複数・範囲安価のポップアップ見出しを短く整形する。 */
function formatPopupTitle(targets: readonly number[], totalCount: number) {
  if (targets.length === 1) return `レス ${targets[0]} のツリー`;
  const consecutive = targets.every((target, index) => index === 0 || target === (targets[index - 1] ?? 0) + 1);
  const countLabel = totalCount > targets.length ? `${targets.length}/${totalCount}件表示` : `${totalCount}件`;
  if (consecutive) return `レス ${targets[0]}-${targets.at(-1)}（${countLabel}）`;
  const preview = targets.slice(0, 5).join(", ");
  const suffix = targets.length > 5 ? `ほか・${countLabel}` : countLabel;
  return `レス ${preview}（${suffix}）`;
}

/**
 * 単一・複数・範囲アンカーを、それぞれの返信関係を統合したツリーとしてポップアップ表示する。
 *
 * @param props - 返信索引、参照先レス番号群、Webのカーソル座標、閉じる処理。
 * @returns 操作可能な参照先ポップアップ。参照先がない場合はnull。
 */
export function Popup({
  items,
  targets,
  title: titleOverride,
  sourceResponseNumber,
  initialScrollToEnd = false,
  position,
  responseAnchorTargetIndexes,
  embedded = false,
  gestureOverlay,
  interactionEnabled,
  onGestureClose,
  onBack,
  onClose,
  ...panelProps
}: PopupProps) {
  const { isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const verticalMargin = getPopupVerticalMargin(windowWidth, windowHeight, NATIVE_POPUP_VERTICAL_MARGIN);
  const [panelMeasurement, setPanelMeasurement] = useState<{ key: string; height: number } | null>(null);
  // 会話の索引と直前の表示列はこのポップアップだけで保持し、閉じたら解放する。
  const contextModel = useMemo(
    () => createResponseContextModel(items, responseAnchorTargetIndexes),
    [items, responseAnchorTargetIndexes],
  );
  const resolvedTargets = useMemo(
    () => [...new Set(targets)].filter(contextModel.hasResponse),
    [contextModel, targets],
  );
  const availableTargets = useMemo(
    () =>
      initialScrollToEnd
        ? resolvedTargets.slice(-MAX_MULTI_ANCHOR_RESPONSES)
        : resolvedTargets.slice(0, MAX_MULTI_ANCHOR_RESPONSES),
    [initialScrollToEnd, resolvedTargets],
  );
  const highlightedTargetResponseNumbers = useMemo(() => new Set(availableTargets), [availableTargets]);
  const tree = useMemo(() => contextModel.createTree(availableTargets), [availableTargets, contextModel]);
  const focusIndex = useMemo(() => {
    // 自分の最終投稿より後ろに、その投稿への返信が並ぶことがある。
    if (initialScrollToEnd) {
      const latest = availableTargets.at(-1);
      return tree.findIndex((item) => item.index === latest);
    }
    const sourceIndex =
      sourceResponseNumber === undefined ? -1 : tree.findIndex((item) => item.index === sourceResponseNumber);
    return sourceIndex >= 0 ? sourceIndex : tree.findIndex((item) => item.index === availableTargets[0]);
  }, [tree, sourceResponseNumber, availableTargets, initialScrollToEnd]);
  const focusedResponseNumber = tree[focusIndex]?.index ?? null;
  const virtualized = tree.length > MAX_MEASURED_TREE_ROWS;
  // 同じ表示列への安価・戻る操作では、外枠の実測高とマウント済みの行を維持する。
  const panelKey = useMemo(() => tree.map((item) => item.index).join(","), [tree]);
  /** Webのカーソル位置から上下どちらへ開くかを決めるために実寸を保持する。 */
  const handlePreferredHeightChange = useCallback(
    (height: number) => {
      setPanelMeasurement((currentMeasurement) => {
        if (currentMeasurement?.key === panelKey && currentMeasurement.height === height) return currentMeasurement;
        return { key: panelKey, height };
      });
    },
    [panelKey],
  );
  const empty = availableTargets.length === 0 || tree.length === 0;
  // 更新で表示対象が消えても、透明な共通モーダルがスレッド操作を遮らないようにする。
  useEffect(() => {
    if (embedded && empty) onClose();
  }, [embedded, empty, onClose]);
  if (empty) return null;
  const title = titleOverride ?? formatPopupTitle(availableTargets, resolvedTargets.length);
  const maxDialogHeight = Math.max(1, windowHeight - insets.top - insets.bottom - verticalMargin * 2);
  const maxPopupHeight = Math.min(POPUP_MAX_HEIGHT, Math.max(1, windowHeight - POPUP_MARGIN * 2));
  const maxHeight = Platform.OS === "web" ? maxPopupHeight - 2 : maxDialogHeight;
  const preferredPanelHeight = virtualized
    ? maxHeight
    : panelMeasurement?.key === panelKey
      ? panelMeasurement.height
      : null;

  const panel = (
    <TreePanel
      key={panelKey}
      {...panelProps}
      tree={tree}
      maxHeight={maxHeight}
      virtualized={virtualized}
      initialIndex={Math.max(0, focusIndex)}
      initialWidth={windowWidth - insets.left - insets.right}
      title={title}
      highlightedTargetResponseNumbers={highlightedTargetResponseNumbers}
      sourceResponseNumber={sourceResponseNumber}
      focusedResponseNumber={focusedResponseNumber}
      initialScrollToEnd={initialScrollToEnd && focusIndex === tree.length - 1}
      responseAnchorTargetIndexes={responseAnchorTargetIndexes}
      interactionEnabled={interactionEnabled}
      onBack={onBack}
      onClose={onClose}
      onPreferredHeightChange={Platform.OS === "web" ? handlePreferredHeightChange : undefined}
    />
  );

  if (Platform.OS !== "web") {
    // 短いツリーは見出しと本文の自然高で配置し、計測待ちでパネルを透明にしない。
    const content = (
      <SafeAreaView style={styles.modalSafeArea}>
        <GestureHandlerRootView style={[styles.modalOverlay, { paddingVertical: verticalMargin }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="レスツリーを閉じる"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.dialog,
              !(virtualized && Platform.OS === "android") && styles.dialogShadow,
              isDark && styles.surfaceDark,
              virtualized ? { height: maxDialogHeight } : { maxHeight: maxDialogHeight },
            ]}
          >
            {panel}
          </View>
          {gestureOverlay}
        </GestureHandlerRootView>
      </SafeAreaView>
    );
    if (embedded) return content;
    return (
      <Modal
        visible
        transparent
        {...popupModalPresentation(Platform.OS === "android", virtualized)}
        onRequestClose={interactionEnabled ? onBack : onGestureClose}
      >
        {content}
      </Modal>
    );
  }

  const popupWidth = Math.min(POPUP_MAX_WIDTH, Math.max(240, windowWidth - POPUP_MARGIN * 2));
  const popupHeight = Math.min(
    maxPopupHeight,
    preferredPanelHeight === null ? maxPopupHeight : preferredPanelHeight + 2,
  );
  const preferredLeft = (position?.x ?? POPUP_MARGIN) + CURSOR_GAP;
  const left = Math.max(POPUP_MARGIN, Math.min(preferredLeft, windowWidth - popupWidth - POPUP_MARGIN));
  const cursorY = position?.y ?? 64;
  const fitsBelow = cursorY + CURSOR_GAP + popupHeight <= windowHeight - POPUP_MARGIN;
  const top = fitsBelow
    ? cursorY + CURSOR_GAP
    : Math.max(POPUP_MARGIN, Math.min(cursorY - popupHeight - CURSOR_GAP, windowHeight - popupHeight - POPUP_MARGIN));

  return (
    <>
      <View style={[styles.popup, isDark && styles.surfaceDark, { left, top, width: popupWidth, height: popupHeight }]}>
        {panel}
      </View>
      {gestureOverlay}
    </>
  );
}

const styles = StyleSheet.create({
  modalSafeArea: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.48)" },
  modalOverlay: { flex: 1, justifyContent: "center", paddingVertical: NATIVE_POPUP_VERTICAL_MARGIN },
  dialogShadow: { elevation: 12 },
  dialog: {
    width: "100%",
    alignSelf: "center",
    overflow: "hidden",
    backgroundColor: "#fff",
  },
  surfaceDark: { borderColor: "#566577", backgroundColor: DARK_THREAD_POPUP_SURFACE_COLOR },
  popup: {
    position: "absolute",
    zIndex: 999,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: LIGHT_MODE_CONTRAST_COLORS.controlBorder,
    borderRadius: 10,
    backgroundColor: "#fff",
    ...Platform.select({
      android: { elevation: 8 },
      default: { boxShadow: "0 4px 12px rgba(15, 23, 42, 0.18)" },
    }),
  },
  treeScroll: { flex: 1 },
  measuredScroll: { flexGrow: 0, flexShrink: 1 },
  treeItems: { alignSelf: "stretch" },
});
