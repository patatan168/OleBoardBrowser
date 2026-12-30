/** 少数の投稿は同時に計測し、大きな投稿者一覧は通常レスと同じ高さ補正で表示する。 */
import type { ReactElement } from "react";
import { FlatList } from "react-native";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { IDENTITY_POPUP_INITIAL_RENDER_COUNT } from "./identityPopupPosition";
import type { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { popupBodyUsesChunks } from "./popupTreeLayout";
import { ThreadVirtualizedList } from "./ThreadVirtualizedList";
import { useIdentityPopupInitialScroll } from "./useIdentityPopupInitialScroll";

const getRowKey = (item: typeParseDat) => String(item.index);

type Props = {
  items: readonly typeParseDat[];
  initialIndex: number;
  decelerationRate?: number | "normal";
  viewportHeight: number;
  scrollEnabled: boolean;
  /** Androidは定数で初期化し、表示する行だけ高さを見積もる。 */
  initialRowHeight?: number;
  estimatedItemHeight: (item: typeParseDat) => number;
  getItemLayoutCacheKey: (item: typeParseDat) => string;
  mediaVisibility: Pick<PopupMediaVisibilityController, "onViewableItemsChanged" | "onVisibleRangeChanged">;
  renderItem: (info: { item: typeParseDat; index: number; onItemLayout: () => void }) => ReactElement;
};

/** 未計測の前置きスペーサーを作るFlatListの途中開始を使わず、タップ元の位置を維持する。 */
export function IdentityPopupList({
  items,
  initialIndex,
  decelerationRate,
  viewportHeight,
  scrollEnabled,
  initialRowHeight,
  estimatedItemHeight,
  getItemLayoutCacheKey,
  mediaVisibility,
  renderItem,
}: Props) {
  const initialScroll = useIdentityPopupInitialScroll(initialIndex);
  if (items.length > IDENTITY_POPUP_INITIAL_RENDER_COUNT) {
    return (
      <ThreadVirtualizedList
        decelerationRate={decelerationRate}
        data={items}
        initialScrollIndex={initialIndex}
        initialScrollAlignment="start"
        initialViewportHeight={viewportHeight}
        estimatedItemHeight={initialRowHeight ?? estimatedItemHeight}
        getPreparedItemHeight={initialRowHeight === undefined ? undefined : estimatedItemHeight}
        getItemLayoutCacheKey={getItemLayoutCacheKey}
        mayRenderItemBodyInChunks={popupBodyUsesChunks}
        keyExtractor={getRowKey}
        pullUpRefreshDistance={0}
        scrollEnabled={scrollEnabled}
        showsVerticalScrollIndicator
        persistentScrollbar
        onVisibleRangeChanged={mediaVisibility.onVisibleRangeChanged}
        renderItem={({ item, index, onContentReady }) => renderItem({ item, index, onItemLayout: onContentReady })}
      />
    );
  }
  return (
    <FlatList
      decelerationRate={decelerationRate}
      ref={initialScroll.listRef}
      data={items}
      initialNumToRender={IDENTITY_POPUP_INITIAL_RENDER_COUNT}
      removeClippedSubviews={false}
      keyExtractor={getRowKey}
      onScrollToIndexFailed={initialScroll.onScrollToIndexFailed}
      onContentSizeChange={initialScroll.onContentSizeChange}
      onLayout={initialScroll.scheduleAlign}
      onScrollBeginDrag={initialScroll.cancel}
      onViewableItemsChanged={mediaVisibility.onViewableItemsChanged}
      scrollEnabled={scrollEnabled}
      showsVerticalScrollIndicator
      renderItem={({ item, index }) =>
        renderItem({ item, index, onItemLayout: index === initialIndex ? initialScroll.onTargetLayout : () => {} })
      }
    />
  );
}
