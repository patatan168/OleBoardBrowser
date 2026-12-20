/** 少数の投稿は同時に計測し、大きな投稿者一覧は通常レスと同じ高さ補正で表示する。 */
import type { ReactElement } from "react";
import { FlatList } from "react-native";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { IDENTITY_POPUP_INITIAL_RENDER_COUNT } from "./identityPopupPosition";
import { ThreadVirtualizedList } from "./ThreadVirtualizedList";
import { useIdentityPopupInitialScroll } from "./useIdentityPopupInitialScroll";

type Props = {
  items: readonly typeParseDat[];
  initialIndex: number;
  viewportHeight: number;
  scrollEnabled: boolean;
  estimatedItemHeight: (item: typeParseDat) => number;
  getItemLayoutCacheKey: (item: typeParseDat) => string;
  onViewableItemsChanged: (info: { viewableItems: readonly { index: number | null | undefined }[] }) => void;
  renderItem: (info: { item: typeParseDat; index: number; onItemLayout: () => void }) => ReactElement;
};

/** 未計測の前置きスペーサーを作るFlatListの途中開始を使わず、タップ元の位置を維持する。 */
export function IdentityPopupList({
  items,
  initialIndex,
  viewportHeight,
  scrollEnabled,
  estimatedItemHeight,
  getItemLayoutCacheKey,
  onViewableItemsChanged,
  renderItem,
}: Props) {
  const initialScroll = useIdentityPopupInitialScroll(initialIndex);
  if (items.length > IDENTITY_POPUP_INITIAL_RENDER_COUNT) {
    return (
      <ThreadVirtualizedList
        data={items}
        initialScrollIndex={initialIndex}
        initialViewportHeight={viewportHeight}
        drawDistance={viewportHeight}
        estimatedItemHeight={estimatedItemHeight}
        getItemLayoutCacheKey={getItemLayoutCacheKey}
        keyExtractor={(item) => String(item.index)}
        pullUpRefreshDistance={0}
        scrollEnabled={scrollEnabled}
        showsVerticalScrollIndicator
        onViewableItemsChanged={onViewableItemsChanged}
        renderItem={({ item, index, onContentReady }) => renderItem({ item, index, onItemLayout: onContentReady })}
      />
    );
  }
  return (
    <FlatList
      ref={initialScroll.listRef}
      data={items}
      initialNumToRender={IDENTITY_POPUP_INITIAL_RENDER_COUNT}
      removeClippedSubviews={false}
      keyExtractor={(item) => String(item.index)}
      onScrollToIndexFailed={initialScroll.onScrollToIndexFailed}
      onContentSizeChange={initialScroll.scheduleAlign}
      onLayout={initialScroll.scheduleAlign}
      onScrollBeginDrag={initialScroll.cancel}
      onViewableItemsChanged={onViewableItemsChanged}
      scrollEnabled={scrollEnabled}
      showsVerticalScrollIndicator
      renderItem={({ item, index }) =>
        renderItem({ item, index, onItemLayout: index === initialIndex ? initialScroll.onTargetLayout : () => {} })
      }
    />
  );
}
