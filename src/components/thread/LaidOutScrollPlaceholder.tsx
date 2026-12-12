/** 配置通知を仮表示の解除に閉じ、レス・行の親一覧へ再描画を波及させない。 */
import { type ComponentProps, useSyncExternalStore } from "react";
import type { ScrollPlaceholderCoverage } from "@/functions/thread/scrollPlaceholderGeometry";
import type { VirtualizedRenderRange } from "@/functions/thread/virtualizedRenderRange";
import { NativeThreadScrollPlaceholder, supportsNativeMountedCellCoverage } from "./NativeThreadScrollPlaceholder";
import type { LaidOutCoverageSource } from "./usePrioritizedMountRanges";

type Props = Omit<ComponentProps<typeof NativeThreadScrollPlaceholder>, "coverage"> & {
  source: LaidOutCoverageSource;
  resolveCoverage: (ranges: VirtualizedRenderRange[]) => ScrollPlaceholderCoverage;
};

const EMPTY_RANGES: VirtualizedRenderRange[] = [];
const ignoreCoverageUpdates = () => () => {};
const getEmptyCoverage = () => EMPTY_RANGES;

/** 配置済み範囲と親から渡された最新の高さ・補正から、解除領域だけを更新する。 */
export function LaidOutScrollPlaceholder({ source, resolveCoverage, ...props }: Props) {
  // native側が実配置を確認する間は、解除通知で描画コンポーネントを更新する必要がない。
  const nativeCoverage = props.useMountedCellCoverage === true && supportsNativeMountedCellCoverage;
  const ranges = useSyncExternalStore(
    nativeCoverage ? ignoreCoverageUpdates : source.subscribe,
    nativeCoverage ? getEmptyCoverage : source.getSnapshot,
    source.getSnapshot,
  );
  return <NativeThreadScrollPlaceholder {...props} coverage={resolveCoverage(ranges)} />;
}
