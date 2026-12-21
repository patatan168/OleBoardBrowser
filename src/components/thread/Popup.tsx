/** レスの本文スタイルを通常一覧と共有し、専用ヘッダーを持つポップアップを表示する。 */
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type LayoutChangeEvent, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { getPopupVerticalMargin } from "@/components/common/usePopupLayout";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { DARK_THREAD_POPUP_SURFACE_COLOR, LIGHT_MODE_CONTRAST_COLORS } from "@/constants/contrastColors";
import type { createResponseContextModel, TreeResponse } from "@/functions/thread/createResponseTree";
import { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { type PopupResponseFlickHandlers, PopupResponseRow, type PopupResponseRowProps } from "./PopupResponseRow";
import { createPopupTreeRows, getPopupBodyWidth } from "./popupTreeLayout";
import { ThreadPopupHeader } from "./ThreadPopupHeader";
import { usePopupPanelWidth } from "./usePopupPanelWidth";
import { useResponseLongPressFlick } from "./useResponseLongPressFlick";

type PopupPosition = {
  x: number;
  y: number;
};

type PopupProps = PopupResponseRowProps &
  PopupResponseFlickHandlers & {
    contextModel: ReturnType<typeof createResponseContextModel>;
    targets: readonly number[];
    title?: string;
    initialScrollToEnd?: boolean;
    position: PopupPosition | null;
    gestureOverlay?: ReactNode;
    interactionEnabled: boolean;
    onGestureClose: () => void;
    canGoBack: boolean;
    onBack: () => void;
    onClose: () => void;
  };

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
    title: string;
    highlightedTargetResponseNumbers: ReadonlySet<number>;
    initialScrollToEnd?: boolean;
    focusedResponseNumber: number | null;
    interactionEnabled: boolean;
    canGoBack: boolean;
    onBack: () => void;
    onClose: () => void;
    onPreferredHeightChange: (height: number) => void;
  };

/** レスツリー本体と、履歴戻り・全体を閉じる操作を表示する。 */
function TreePanel({
  tree,
  initialWidth,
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
  const rows = useMemo(() => createPopupTreeRows(tree), [tree]);
  const scrollViewRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const focusedResponseLayoutRef = useRef<{ y: number; height: number } | null>(null);
  const viewportHeightRef = useRef(0);
  const contentHeightRef = useRef(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const initialScrollHandledRef = useRef(!initialScrollToEnd && focusedResponseNumber === null);
  const initialScrollFrameRef = useRef<number | null>(null);
  const longPressFlick = useResponseLongPressFlick({
    onStart: onResponseLongPress,
    onMove: onResponseLongPressMove,
    onEnd: onResponseLongPressEnd,
    onCancel: onResponseLongPressCancel,
  });
  const mediaVisibilityRef = useRef<PopupMediaVisibilityController | null>(null);
  if (!mediaVisibilityRef.current) {
    const focusedItemPosition = initialScrollToEnd
      ? tree.length - 1
      : tree.findIndex((item) => item.index === focusedResponseNumber);
    mediaVisibilityRef.current = new PopupMediaVisibilityController(
      tree.length,
      Math.max(0, focusedItemPosition),
      initialScrollToEnd || focusedResponseNumber !== null,
    );
  }
  const mediaVisibility = mediaVisibilityRef.current;
  const scrollRequired = viewportHeight > 0 && contentHeight > viewportHeight + 1;

  useEffect(() => mediaVisibility.setItemCount(tree.length), [mediaVisibility, tree.length]);

  useEffect(
    () => () => {
      if (initialScrollFrameRef.current !== null) cancelAnimationFrame(initialScrollFrameRef.current);
      mediaVisibility.dispose();
    },
    [mediaVisibility],
  );

  /** 安価の参照先と表示領域の最新寸法が揃った後、参照先を初回だけ見える位置へ合わせる。 */
  const scrollFocusedResponseToCenter = useCallback(() => {
    if (initialScrollHandledRef.current || (!initialScrollToEnd && focusedResponseNumber === null)) return;
    const responseLayout = focusedResponseLayoutRef.current;
    const latestViewportHeight = viewportHeightRef.current;
    const latestContentHeight = contentHeightRef.current;
    if (latestViewportHeight <= 0 || latestContentHeight <= 0) return;
    if (latestContentHeight <= latestViewportHeight + 1) {
      initialScrollHandledRef.current = true;
      mediaVisibility.resumeUpdates();
      return;
    }
    if (!initialScrollToEnd && !responseLayout) return;
    if (initialScrollFrameRef.current !== null) cancelAnimationFrame(initialScrollFrameRef.current);
    initialScrollFrameRef.current = requestAnimationFrame(() => {
      initialScrollFrameRef.current = requestAnimationFrame(() => {
        initialScrollFrameRef.current = null;
        const latestResponseLayout = focusedResponseLayoutRef.current;
        const settledViewportHeight = viewportHeightRef.current;
        const settledContentHeight = contentHeightRef.current;
        if (
          (!initialScrollToEnd && !latestResponseLayout) ||
          settledViewportHeight <= 0 ||
          settledContentHeight <= settledViewportHeight + 1
        ) {
          return;
        }
        const centeredY = initialScrollToEnd
          ? settledContentHeight - settledViewportHeight
          : latestResponseLayout && latestResponseLayout.height > settledViewportHeight
            ? latestResponseLayout.y
            : (latestResponseLayout?.y ?? 0) + (latestResponseLayout?.height ?? 0) / 2 - settledViewportHeight / 2;
        const targetY = Math.min(settledContentHeight - settledViewportHeight, Math.max(0, centeredY));
        scrollViewRef.current?.scrollTo({ y: targetY, animated: false });
        mediaVisibility.resumeUpdates();
        mediaVisibility.setScrollOffset(targetY);
        initialScrollHandledRef.current = true;
      });
    });
  }, [focusedResponseNumber, initialScrollToEnd, mediaVisibility]);

  useEffect(() => {
    scrollFocusedResponseToCenter();
  }, [scrollFocusedResponseToCenter]);

  useEffect(() => {
    if (headerHeight <= 0 || contentHeight <= 0) return;
    onPreferredHeightChange(Math.ceil(headerHeight + contentHeight));
  }, [contentHeight, headerHeight, onPreferredHeightChange]);

  /** 見出しの実寸を保持し、ポップアップ外枠の適正高を算出できるようにする。 */
  const handleHeaderLayout = useCallback((event: LayoutChangeEvent) => {
    const nextHeight = event.nativeEvent.layout.height;
    setHeaderHeight((currentHeight) => (currentHeight === nextHeight ? currentHeight : nextHeight));
  }, []);

  /** 行の計測処理を共有し、パネルの高さだけが変わっても各行の操作を作り直さない。 */
  const handleRowLayout = useCallback(
    (event: LayoutChangeEvent, position: number, number: number) => {
      const { y, height } = event.nativeEvent.layout;
      mediaVisibility.setRowLayout(position, y, height);
      if (number !== focusedResponseNumber) return;
      focusedResponseLayoutRef.current = { y, height };
      scrollFocusedResponseToCenter();
    },
    [focusedResponseNumber, mediaVisibility, scrollFocusedResponseToCenter],
  );

  /** ポップアップの表示領域高を保持し、レス配置済みなら中央へ移動する。 */
  const handleViewportLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      onPanelLayout?.(event);
      viewportHeightRef.current = nextHeight;
      mediaVisibility.setViewportHeight(nextHeight);
      if (nextHeight === viewportHeight) {
        scrollFocusedResponseToCenter();
        return;
      }
      setViewportHeight(nextHeight);
      scrollFocusedResponseToCenter();
    },
    [mediaVisibility, onPanelLayout, scrollFocusedResponseToCenter, viewportHeight],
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
      <ScrollView
        ref={scrollViewRef}
        onLayout={handleViewportLayout}
        onScroll={(event) => mediaVisibility.setScrollOffset(event.nativeEvent.contentOffset.y)}
        scrollEventThrottle={48}
        scrollEnabled={interactionEnabled && scrollRequired}
        showsVerticalScrollIndicator={scrollRequired}
        style={styles.treeScroll}
      >
        <View onLayout={handleContentLayout} style={styles.treeItems}>
          {rows.map(({ item, indent }, itemPosition) => (
            <PopupResponseRow
              key={item.index}
              {...rowProps}
              item={item}
              variant="anchor"
              isDark={isDark}
              sourceResponseNumber={sourceResponseNumber}
              indent={indent}
              bodyWidth={getPopupBodyWidth(panelWidth, indent, density)}
              highlightedAnchorTarget={highlightedTargetResponseNumbers.has(item.index)}
              flick={longPressFlick}
              mediaRowIndex={itemPosition}
              mediaVisibility={mediaVisibility}
              onLayout={handleRowLayout}
            />
          ))}
        </View>
      </ScrollView>
    </>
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
  contextModel,
  targets,
  title: titleOverride,
  sourceResponseNumber,
  initialScrollToEnd = false,
  position,
  responseAnchorTargetIndexes,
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
  const focusedResponseNumber = useMemo(
    () =>
      sourceResponseNumber !== undefined && tree.some((item) => item.index === sourceResponseNumber)
        ? sourceResponseNumber
        : (availableTargets[0] ?? null),
    [availableTargets, sourceResponseNumber, tree],
  );
  const panelKey = [
    "tree",
    availableTargets.join("-"),
    "focus",
    focusedResponseNumber ?? 0,
    initialScrollToEnd ? "end" : "focus",
  ].join("-");
  /** 表示中パネルの実寸だけを保持し、切り替え直後に前の高さを流用しないようにする。 */
  const handlePreferredHeightChange = useCallback(
    (height: number) => {
      setPanelMeasurement((currentMeasurement) => {
        if (currentMeasurement?.key === panelKey && currentMeasurement.height === height) return currentMeasurement;
        return { key: panelKey, height };
      });
    },
    [panelKey],
  );
  if (availableTargets.length === 0 || tree.length === 0) return null;
  const title = titleOverride ?? formatPopupTitle(availableTargets, resolvedTargets.length);
  const preferredPanelHeight = panelMeasurement?.key === panelKey ? panelMeasurement.height : null;

  const panel = (
    <TreePanel
      key={panelKey}
      {...panelProps}
      tree={tree}
      initialWidth={windowWidth - insets.left - insets.right}
      title={title}
      highlightedTargetResponseNumbers={highlightedTargetResponseNumbers}
      sourceResponseNumber={sourceResponseNumber}
      focusedResponseNumber={focusedResponseNumber}
      initialScrollToEnd={initialScrollToEnd}
      responseAnchorTargetIndexes={responseAnchorTargetIndexes}
      interactionEnabled={interactionEnabled}
      onBack={onBack}
      onClose={onClose}
      onPreferredHeightChange={handlePreferredHeightChange}
    />
  );

  if (Platform.OS !== "web") {
    const maxDialogHeight = Math.max(1, windowHeight - insets.top - insets.bottom - verticalMargin * 2);
    const dialogHeight = Math.min(maxDialogHeight, preferredPanelHeight ?? maxDialogHeight);
    return (
      <Modal visible transparent animationType="fade" onRequestClose={interactionEnabled ? onBack : onGestureClose}>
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
              pointerEvents={preferredPanelHeight === null ? "none" : "auto"}
              style={[
                styles.dialog,
                isDark && styles.surfaceDark,
                { height: dialogHeight, opacity: preferredPanelHeight === null ? 0 : 1 },
              ]}
            >
              {panel}
            </View>
            {gestureOverlay}
          </GestureHandlerRootView>
        </SafeAreaView>
      </Modal>
    );
  }

  const popupWidth = Math.min(POPUP_MAX_WIDTH, Math.max(240, windowWidth - POPUP_MARGIN * 2));
  const maxPopupHeight = Math.min(POPUP_MAX_HEIGHT, Math.max(1, windowHeight - POPUP_MARGIN * 2));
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
  dialog: {
    width: "100%",
    alignSelf: "center",
    overflow: "hidden",
    backgroundColor: "#fff",
    elevation: 12,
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
  treeItems: { alignSelf: "stretch" },
});
