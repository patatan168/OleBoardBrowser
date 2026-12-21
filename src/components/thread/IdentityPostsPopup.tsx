/** レスの本文スタイルを通常一覧と共有し、専用ヘッダーを持つポップアップを表示する。 */
import { type ReactNode, useCallback, useEffect, useMemo, useRef } from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { getPopupVerticalMargin } from "@/components/common/usePopupLayout";
import { useWindowDimensions } from "@/components/common/useWindowDimensions";
import { useAppTheme } from "@/components/theme/AppThemeProvider";
import { DARK_THREAD_POPUP_SURFACE_COLOR } from "@/constants/contrastColors";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { estimateInitialResponseBodyHeight } from "@/functions/thread/responseHeightEstimate";
import { getResponseIdentityOccurrence, type ResponseIdentityKind } from "@/functions/thread/responseIdentity";
import { IdentityPopupList } from "./IdentityPopupList";
import { IDENTITY_POPUP_INITIAL_RENDER_COUNT, resolveIdentityPopupPosition } from "./identityPopupPosition";
import { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { type PopupResponseFlickHandlers, PopupResponseRow, type PopupResponseRowProps } from "./PopupResponseRow";
import { getPopupBodyWidth, POPUP_ROW_BORDER, POPUP_ROW_PADDING } from "./popupTreeLayout";
import { IDENTITY_POPUP_HEADER_HEIGHT, ThreadPopupHeader } from "./ThreadPopupHeader";
import { usePopupPanelWidth } from "./usePopupPanelWidth";
import { useResponseLongPressFlick } from "./useResponseLongPressFlick";

type Props = PopupResponseRowProps &
  PopupResponseFlickHandlers & {
    kind: ResponseIdentityKind;
    value: string;
    items: readonly typeParseDat[];
    gestureOverlay?: ReactNode;
    interactionEnabled: boolean;
    onGestureClose: () => void;
    canGoBack: boolean;
    onBack: () => void;
    onClose: () => void;
  };

const NATIVE_POPUP_VERTICAL_MARGIN = 64;

/** 同じ名前・ID・ワッチョイのレスを、端末中央の一覧ダイアログへ表示する。 */
export function IdentityPostsPopup({
  kind,
  value,
  sourceResponseNumber,
  items,
  mediaSettings,
  getResponseDisplay,
  responseBodyStyle,
  responseHeaderFontSize,
  responseHeaderLineHeight,
  responseIdentityIndex,
  onResponseLongPress,
  onResponseLongPressMove,
  onResponseLongPressEnd,
  onResponseLongPressCancel,
  gestureOverlay,
  interactionEnabled,
  onGestureClose,
  canGoBack,
  onBack,
  onClose,
  ...rowProps
}: Props) {
  const { isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { panelWidth, density, onPanelLayout } = usePopupPanelWidth(windowWidth - insets.left - insets.right);
  const bodyWidth = getPopupBodyWidth(panelWidth, 0, density);
  const estimatedWidth = bodyWidth ?? Math.max(1, panelWidth - POPUP_ROW_PADDING * 2 - POPUP_ROW_BORDER);
  const verticalMargin = getPopupVerticalMargin(windowWidth, windowHeight, NATIVE_POPUP_VERTICAL_MARGIN);
  const maxDialogHeight = Math.max(1, windowHeight - insets.top - insets.bottom - verticalMargin * 2);
  const identityLabel = kind === "name" ? `名前:${value}` : kind === "wacchoi" ? `ﾜｯﾁｮｲ:${value}` : `ID:${value}`;
  const initialIndex = useMemo(
    () =>
      resolveIdentityPopupPosition(
        items,
        sourceResponseNumber,
        sourceResponseNumber === undefined
          ? undefined
          : getResponseIdentityOccurrence(responseIdentityIndex, kind, sourceResponseNumber)?.ordinal,
      ),
    [items, kind, responseIdentityIndex, sourceResponseNumber],
  );
  const mediaVisibilityRef = useRef<PopupMediaVisibilityController | null>(null);
  const longPressFlick = useResponseLongPressFlick({
    onStart: onResponseLongPress,
    onMove: onResponseLongPressMove,
    onEnd: onResponseLongPressEnd,
    onCancel: onResponseLongPressCancel,
  });
  if (!mediaVisibilityRef.current)
    mediaVisibilityRef.current = new PopupMediaVisibilityController(items.length, initialIndex);
  const mediaVisibility = mediaVisibilityRef.current;
  useEffect(() => mediaVisibility.setItemCount(items.length), [items.length, mediaVisibility]);
  useEffect(() => () => mediaVisibility.dispose(), [mediaVisibility]);
  const handleViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: readonly { index: number | null | undefined }[] }) => {
      mediaVisibility.setVisibleIndexes(
        viewableItems.flatMap((token) => (typeof token.index === "number" ? [token.index] : [])),
      );
    },
    [mediaVisibility],
  );

  const layoutKey = useMemo(
    () =>
      JSON.stringify([
        estimatedWidth,
        responseHeaderFontSize,
        responseHeaderLineHeight,
        responseBodyStyle,
        mediaSettings,
      ]),
    [estimatedWidth, responseHeaderFontSize, responseHeaderLineHeight, responseBodyStyle, mediaSettings],
  );
  const getItemLayoutCacheKey = useCallback(
    (item: typeParseDat) => {
      const display = getResponseDisplay(item);
      return `identity-popup-pixel-width:${layoutKey}:${item.hash}:${display.body.length}:${display.asciiArtEnabled}:${item.index === sourceResponseNumber}`;
    },
    [getResponseDisplay, layoutKey, sourceResponseNumber],
  );
  const bodyFontSize = responseBodyStyle.fontSize;
  const bodyLineHeight = responseBodyStyle.lineHeight;
  const bodyTopMargin = Number(responseBodyStyle.marginTop) || 0;
  const estimatedItemHeight = useCallback(
    (item: typeParseDat) => {
      const display = getResponseDisplay(item);
      return (
        20 +
        responseHeaderLineHeight * 3 +
        estimateInitialResponseBodyHeight(
          display.body,
          estimatedWidth,
          bodyFontSize,
          bodyLineHeight,
          bodyTopMargin,
          display.body === item.body ? item.bodyLayoutHint : undefined,
        )
      );
    },
    [bodyFontSize, bodyLineHeight, bodyTopMargin, getResponseDisplay, estimatedWidth, responseHeaderLineHeight],
  );

  return (
    <Modal visible transparent animationType="fade" onRequestClose={interactionEnabled ? onBack : onGestureClose}>
      <SafeAreaView style={styles.safeArea}>
        <GestureHandlerRootView style={[styles.overlay, { paddingVertical: verticalMargin }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="同じ投稿者のレス一覧を閉じる"
            onPress={onClose}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            onLayout={onPanelLayout}
            style={[
              styles.dialog,
              isDark && styles.dialogDark,
              { maxHeight: maxDialogHeight },
              items.length > IDENTITY_POPUP_INITIAL_RENDER_COUNT && { height: maxDialogHeight },
            ]}
          >
            <ThreadPopupHeader
              appearance="identity"
              title={identityLabel}
              caption={`${items.length}件`}
              closeLabel="同じ投稿者のレス一覧を閉じる"
              onBack={canGoBack ? onBack : undefined}
              onClose={onClose}
            />
            <IdentityPopupList
              items={items}
              initialIndex={initialIndex}
              viewportHeight={Math.max(1, maxDialogHeight - IDENTITY_POPUP_HEADER_HEIGHT)}
              estimatedItemHeight={estimatedItemHeight}
              getItemLayoutCacheKey={getItemLayoutCacheKey}
              onViewableItemsChanged={handleViewableItemsChanged}
              scrollEnabled={interactionEnabled}
              renderItem={({ item, index, onItemLayout }) => (
                <PopupResponseRow
                  key={item.index}
                  {...rowProps}
                  item={item}
                  variant="identity"
                  bodyWidth={bodyWidth}
                  isDark={isDark}
                  sourceResponseNumber={sourceResponseNumber}
                  mediaSettings={mediaSettings}
                  getResponseDisplay={getResponseDisplay}
                  responseBodyStyle={responseBodyStyle}
                  responseHeaderFontSize={responseHeaderFontSize}
                  responseHeaderLineHeight={responseHeaderLineHeight}
                  responseIdentityIndex={responseIdentityIndex}
                  flick={longPressFlick}
                  mediaRowIndex={index}
                  mediaVisibility={mediaVisibility}
                  onLayout={onItemLayout}
                />
              )}
            />
          </View>
          {gestureOverlay}
        </GestureHandlerRootView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "rgba(15, 23, 42, 0.48)" },
  overlay: { flex: 1, justifyContent: "center", paddingVertical: NATIVE_POPUP_VERTICAL_MARGIN },
  dialog: {
    width: "100%",
    alignSelf: "center",
    overflow: "hidden",
    backgroundColor: "#fff",
    elevation: 12,
  },
  dialogDark: { backgroundColor: DARK_THREAD_POPUP_SURFACE_COLOR },
});
