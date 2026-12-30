/** 少数の投稿は同時に計測し、大きな投稿者一覧は通常レスと同じ高さ補正で表示する。 */
import type { ReactElement } from "react";
import type { LayoutChangeEvent } from "react-native";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { IDENTITY_POPUP_INITIAL_RENDER_COUNT } from "./identityPopupPosition";
import { MeasuredPopupList } from "./MeasuredPopupList";
import type { PopupMediaVisibilityController } from "./PopupMediaVisibility";
import { popupBodyUsesChunks } from "./popupTreeLayout";
import { ThreadVirtualizedList } from "./ThreadVirtualizedList";
import { usePopupPositionRecovery } from "./usePopupPositionRecovery";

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
  mediaVisibility: PopupMediaVisibilityController;
  renderItem: (info: {
    item: typeParseDat;
    index: number;
    onItemLayout: (event: LayoutChangeEvent, position: number, number: number) => void;
  }) => ReactElement;
};

/** 返信一覧と同じ実測処理で、タップ元の位置を維持する。 */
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
  const { attempt, onPositionTimeout, retry } = usePopupPositionRecovery();
  if (retry) return retry;
  if (items.length > IDENTITY_POPUP_INITIAL_RENDER_COUNT) {
    return (
      <ThreadVirtualizedList
        key={attempt}
        onPositionTimeout={onPositionTimeout}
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
    <MeasuredPopupList
      key={attempt}
      onPositionTimeout={onPositionTimeout}
      items={items}
      initialIndex={initialIndex}
      alignment="start"
      focusedResponseNumber={items[initialIndex]?.index ?? null}
      interactionEnabled={scrollEnabled}
      mediaVisibility={mediaVisibility}
      decelerationRate={decelerationRate}
      renderRow={(item, index, onItemLayout) => renderItem({ item, index, onItemLayout })}
    />
  );
}
