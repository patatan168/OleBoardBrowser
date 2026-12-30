/** ホーム行の配置を本文から分離し、可変高のスレッド行は実測と外寸を同期する。 */
import { Fragment, memo, type ReactNode, useCallback, useLayoutEffect, useRef } from "react";
import { Platform, StyleSheet } from "react-native";
import type { HomeVirtualizedCellRenderProps, HomeVirtualizedItem } from "@/components/home/BoardVirtualizedList";
import { supportsNativeScrollCorrection } from "@/components/thread/NativeThreadScrollPlaceholder";
import { type ItemLayoutMeasurement, StabilizedItemContainer } from "@/components/thread/StabilizedItemContainer";

type Props<Item extends HomeVirtualizedItem> = {
  acknowledgeItemLayout: (index: number) => void;
  correctionDebt: number;
  expectedHeight: number;
  index: number;
  item: Item;
  layoutOffset: number;
  onItemLayout: (key: string, index: number, modelId: number, event: ItemLayoutMeasurement) => void;
  renderItem: (item: Item, cell: HomeVirtualizedCellRenderProps) => ReactNode;
  renderModelId: number;
  stableMountHeight: number | undefined;
  stabilizeItemHeight: boolean;
  naturalFlow: boolean;
};

/** 軽い板行は直接計測し、長いタイトルの行は外寸確定前に配置完了を公開しない。 */
function HomeVirtualizedCellInner<Item extends HomeVirtualizedItem>({
  acknowledgeItemLayout,
  correctionDebt,
  expectedHeight,
  index,
  item,
  layoutOffset,
  onItemLayout,
  renderItem,
  renderModelId,
  stableMountHeight,
  stabilizeItemHeight,
  naturalFlow,
}: Props<Item>) {
  const measuredLayoutRef = useRef<ItemLayoutMeasurement | null>(null);
  const measureItem = useCallback(
    (event: ItemLayoutMeasurement) => {
      onItemLayout(item.key, index, renderModelId, event);
    },
    [index, item.key, onItemLayout, renderModelId],
  );
  const acknowledgePlacement = useCallback(() => acknowledgeItemLayout(index), [acknowledgeItemLayout, index]);
  const atomicPlacement = stabilizeItemHeight && Platform.OS === "android" && supportsNativeScrollCorrection;
  // 同じ行を再利用するとonLayoutが再発しないため、新しいモデルへ実測値を引き継ぐ。
  useLayoutEffect(() => {
    if (atomicPlacement || !measuredLayoutRef.current) return;
    let cancelled = false;
    queueMicrotask(() => {
      // 親が新しいモデルと描画範囲をcommitした後で、その世代へ再通知する。
      if (cancelled || !measuredLayoutRef.current) return;
      measureItem(measuredLayoutRef.current);
      acknowledgePlacement();
    });
    return () => {
      cancelled = true;
    };
  }, [acknowledgePlacement, atomicPlacement, measureItem]);
  if (atomicPlacement) {
    return (
      <StabilizedItemContainer
        auditModelId={renderModelId}
        expectedHeight={expectedHeight}
        animatePosition={false}
        naturalFlow={naturalFlow}
        correctionDebt={correctionDebt}
        itemKey={item.key}
        minimumMountHeight={undefined}
        stableMountHeight={stableMountHeight}
        top={layoutOffset}
        onLayout={measureItem}
        onPlacementLayout={acknowledgePlacement}
      >
        <Fragment key={item.key}>
          {renderItem(item, { key: item.key, onLayout: undefined, style: styles.naturalCell })}
        </Fragment>
      </StabilizedItemContainer>
    );
  }
  const cellTop = layoutOffset - correctionDebt;
  return renderItem(item, {
    key: item.key,
    onLayout: (event) => {
      const { x, y, width, height } = event.nativeEvent.layout;
      measuredLayoutRef.current = { nativeEvent: { layout: { x, y, width, height } } };
      measureItem(measuredLayoutRef.current);
      acknowledgePlacement();
    },
    style: [
      styles.cell,
      { top: Platform.OS === "android" ? 0 : cellTop },
      Platform.OS === "android" && { transform: [{ translateY: cellTop }] },
    ],
  });
}

/** 親の範囲変更から既存の行を分離し、変化した行と配置だけを更新する。 */
export const HomeVirtualizedCell = memo(HomeVirtualizedCellInner) as typeof HomeVirtualizedCellInner;
const styles = StyleSheet.create({
  cell: { position: "absolute", left: 0, right: 0 },
  naturalCell: { position: "relative" },
});
