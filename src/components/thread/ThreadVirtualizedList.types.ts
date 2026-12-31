/** 仮想レス一覧の描画条件・完了通知・スクロール操作の型を定義する。 */
import type { ReactElement, ReactNode } from "react";
import type { ScrollViewProps } from "react-native";
import type { GestureType, LegacyComposedGesture } from "react-native-gesture-handler";
import type { PullUpResponseEndSnapshot } from "@/functions/thread/pullUpRefresh";
import type {
  ResponseEndNavigationEffect,
  ResponseEndNavigationInterruptionReason,
  ResponseEndNavigationOwner,
} from "@/functions/thread/responseEndNavigation";
import type { ThreadScrollbarPositionMetrics } from "@/functions/thread/threadScrollbar";
import type { ReadBoundaryAnchor } from "./visibleReadBoundary";

export type ThreadVirtualizedListLayout = { x: number; y: number; width: number; height: number };

/** 現在の論理スクロール位置と、上端にある項目内の相対位置。 */
export type ThreadVirtualizedListScrollAnchor = {
  index: number;
  itemKey: string;
  offset: number;
  offsetWithinItem: number;
};

/** 既読保存が参照する、レス末尾要求の現在世代。 */
export type ThreadVirtualizedListContentEndNavigationSnapshot = Readonly<{
  layoutReady: boolean;
  modelRevision: number;
  requestId: number | null;
  status: "idle" | "seeking" | "settled" | "interrupted" | "stalled";
  targetRevision: number;
  geometryRevision: number;
}>;

/** データ切替と同じcommitで適用し、実レイアウトまで維持するスクロールアンカー要求。 */
export type ThreadVirtualizedListAnchorRequest = Readonly<{
  canExpire: boolean;
  canSettle: boolean;
  fallbackOffset: number;
  id: number;
  itemKey: string | null;
  minimumViewportRevision: number;
  offsetWithinItem: number;
  suspendOnUserScroll: boolean;
}>;

/** アンカー要求を止めた理由。 */
export type ThreadVirtualizedListAnchorInterruptionReason = "budget" | "user";

/** 保留中のヘッダー実測を適用し、表示条件が変わっていればfalseを返す。 */
export type CommitResponseLayout = () => boolean;

/** スレッド画面から仮想リストを操作するための公開ハンドル。 */
export type ThreadVirtualizedListHandle = {
  /** ハンドルの再生成をまたいで同じ一覧を識別する。 */
  readonly listId: symbol;
  /** 同じセル内の本文開始位置が変わったとき、表示中の本文を実測差分で固定する。 */
  preserveVisibleItemContentPosition: (
    itemKey: string,
    previousOffset: number,
    nextOffset: number,
    previousContentHeight: number,
    applyLayout?: CommitResponseLayout,
  ) => void;
  getContentEndNavigationSnapshot: () => ThreadVirtualizedListContentEndNavigationSnapshot;
  /** 現在の高さモデルで、指定した論理offsetを含む項目indexを返す。 */
  getIndexAtOffset: (offset: number) => number;
  /** 現在の一覧から行キーの位置を取得する。存在しないキーは -1。 */
  getIndexForItemKey: (key: string) => number;
  getLayout: (index: number) => ThreadVirtualizedListLayout | undefined;
  /** バーの中心位置を計算する前に、移動先の未実測AAと近傍の高さを準備する。 */
  prepareScrollTarget?: (position: number) => void;
  /** 既読線の付け替えとレスの差し替えに備えて、現在の画面下端を記録する。 */
  preserveViewportEndOnRefresh: () => void;
  /** 現在の既読線の実測高を一覧の座標へ反映する。別の線の通知ならfalseを返す。 */
  reportReadBoundaryHeight: (marker: ReadBoundaryAnchor) => boolean;
  /** 引っ張り領域が収納されたことをnative座標で確認する。中断時はfalseを返す。 */
  settlePullUpRefresh: () => Promise<boolean>;
  /** 余白だけを収納する。実測または移動完了を再確認する必要があればtrue。 */
  restorePullUpFooter: () => boolean;
  getResponseEndSnapshot: () => PullUpResponseEndSnapshot;
  /** 実測の到達可否を確認せず、現在のモデル上のレス末尾位置を返す。 */
  getResponseEndOffset: () => number;
  /** スクロール中の論理座標と、引っ張り更新領域を除いた本文末尾を返す。 */
  advanceNativeAutoScroll?: (speed: number, time: number, offset: number, endOffset: number) => boolean;
  getResponseScrollPosition: () => { offset: number; endOffset: number };
  /** 自動スクロールから通常の描画範囲と高さ補正に戻す。 */
  finishAutoScroll: () => void;
  /** 同じ高さモデルと補正済み座標から、つまみ用の位置・寸法を一括取得する。 */
  getScrollbarMetrics: () => ThreadScrollbarPositionMetrics;
  getScrollAnchor: () => ThreadVirtualizedListScrollAnchor | null;
  getViewportRevision: () => number;
  finishUserScroll: () => void;
  /** Androidの慣性停止を要求し、対応するネイティブ実装に送れたかを返す。 */
  stopScrollbarMomentum: () => boolean;
  interruptAnchorRequest: () => void;
  interruptContentEndRequest: (reason: ResponseEndNavigationInterruptionReason, expectedRequestId?: number) => void;
  /** 指定セルの本文が段階描画を終え、初回表示可能かを返す。 */
  isContentReady: (index: number) => boolean;
  isContentEndNavigationPending: () => boolean;
  isLayoutMeasured: (index: number) => boolean;
  recomputeViewableItems: () => void;
  scrollToEnd: (owner: ResponseEndNavigationOwner) => number;
  /** バー操作の先頭確定ではcontinuousを指定し、移動先の配置と同時に座標0を適用する。 */
  scrollToStart: (params?: { animated?: boolean; continuous?: boolean }) => void;
  scrollToIndex: (params: {
    index: number;
    animated?: boolean;
    /** つまみ追従など連続する移動では、直前座標から速度と進行方向を維持する。 */
    continuous?: boolean;
    viewPosition?: number;
    viewOffset?: number;
  }) => Promise<void>;
  scrollToOffset: (params: {
    offset: number;
    animated?: boolean;
    continuous?: boolean;
    /** 自走時だけ、実配置済みの範囲内で直接移動できる。 */
    source?: "navigation" | "autoScroll";
  }) => void;
  /** 子の長押し成立時に、同じタッチ列を追跡中の親ジェスチャーを中断する。 */
  cancelCompetingTouchGesture: () => void;
};

/** 表示順の両端（含む）と、その範囲を算出した同じ世代のデータを渡す。 */
export type ThreadVisibleRangeHandler<T> = (start: number, end: number, items: readonly T[]) => void;

export type ThreadVirtualizedRenderItemInfo<T> = {
  item: T;
  index: number;
  /** 実viewportに接するセルだけ、高コストな本文の段階描画を進める。 */
  contentActive: boolean;
  /** 長文の共通描画キューが、現在の高さモデルで位置を照合するキー。 */
  bodyRenderKey?: string;
  /** 可視部分を埋める本文描画高。画面外の準備では0。 */
  initialBodyRenderHeight?: number;
  /** 初回viewport内の本文と遅延要素が表示可能になったことを一覧へ通知する。 */
  onContentReady: () => void;
};

export type ThreadVirtualizedListProps<T> = Pick<
  ScrollViewProps,
  | "onMomentumScrollBegin"
  | "onMomentumScrollEnd"
  | "onScroll"
  | "onScrollBeginDrag"
  | "onScrollEndDrag"
  | "decelerationRate"
  | "scrollEnabled"
  | "scrollEventThrottle"
  | "showsVerticalScrollIndicator"
  | "persistentScrollbar"
> & {
  /** 縦スクロールを待たせず、同じDetector内で同時に認識する画面固有ジェスチャー。 */
  simultaneousGesture?: GestureType | LegacyComposedGesture;
  /** 指の置き直しで、前の慣性スクロールの終了待ちを取り消す。 */
  onScrollTouchStart?: () => void;
  /** 最後の指が離れた通知。nativeのdrag終了通知が欠けた場合も終了待ちへ進める。 */
  onScrollTouchRelease?: () => void;
  /** システムや競合ジェスチャーによって接触が取り消された通知。 */
  onScrollTouchCancel?: () => void;
  /** 画面内にある既読線は、上端の本文より優先して位置を維持する。 */
  readBoundaryAnchor?: ReadBoundaryAnchor;
  data: readonly T[];
  /** 省略時は初期表示高を使い、Androidではスレッド本体と同じ端末RAM別の距離を適用する。 */
  drawDistance?: number;
  /** 長いAAを含む返信ツリーで、距離の先読みを越えて前後の行も準備する。 */
  preparePopupTree?: boolean;
  /** 全行で共通の推定高は数値で渡し、行ごとの推定値キャッシュを使わない。 */
  estimatedItemHeight?: number | ((item: T, index: number) => number);
  /** 本文解析を行わずに取得できる、先読み1件の相対生成コスト。 */
  getItemMountCost?: (item: T, index: number) => number;
  /** 段階描画の可能性がない項目には、本文先読み範囲の変化を伝えない。 */
  mayRenderItemBodyInChunks?: (item: T) => boolean;
  /** 画像先読み対象の行を指定する。省略時は一覧側で画像の可視範囲を管理しない。 */
  mayRenderItemMedia?: (item: T) => boolean;
  /** 実表示する未実測セルだけ、AAなどの表示条件を反映した推定高へ更新する。 */
  getPreparedItemHeight?: (item: T, index: number) => number | undefined;
  /** 項目本体とは独立して増減する固定高。モデル切替時のアンカー補正へ先行反映する。 */
  getItemFixedHeightAdjustment?: (item: T, index: number) => number;
  getItemLayoutCacheKey: (item: T, index: number) => string;
  /** 現在データと厳密に照合済みのレイアウトキー列。 */
  itemLayoutCacheKeys?: readonly string[];
  /** 現在データと厳密に照合済みの初期高さ列。 */
  initialEstimatedItemHeights?: readonly number[];
  /** 部分プレビューの間はfalseとし、初回のヘッダー件数が揃うまで完了通知を保留する。 */
  initialDataReady?: boolean;
  initialScrollIndex?: number;
  /** 可変高のポップアップで、初回から対象行の前後を描画する。 */
  initialScrollAlignment?: "start" | "center" | "end";
  onPositionTimeout?: () => void;
  /** 親レイアウトで先に確定した初回表示領域高。初回描画範囲の算出だけに使う。 */
  initialViewportHeight?: number;
  /** 保存レス内の位置。既読境界アンカーがなければ初期座標へ直接加算する。 */
  initialScrollOffsetWithinItem?: number;
  /** 保存時の「ここまで読んだ」に対応する現在モデル上の項目。 */
  initialScrollReferenceIndex?: number;
  /** 保存時の画面上端から「ここまで読んだ」までの距離。 */
  initialScrollReferenceViewportOffset?: number;
  keyExtractor: (item: T, index: number) => string;
  /** 並び順の構造が変わる世代。変更時は旧配置由来の保持セルを破棄する。 */
  retainedItemsResetKey?: string | number;
  /** 有効な検索条件が変わったcommitで、先頭の描画範囲とスクロール位置を同時に確定する。 */
  scrollToStartKey?: string | null;
  ListFooterComponent?: ReactNode;
  onContentSizeChange?: (width: number, height: number) => void;
  onContentEndNavigationSnapshotChange?: (snapshot: ThreadVirtualizedListContentEndNavigationSnapshot) => void;
  onItemLayoutMeasured?: (index: number) => void;
  onLoad?: () => void;
  /** 初期高さモデルを次回起動用に保存する。 */
  onInitialEstimatedItemHeightsReady?: (heights: readonly number[]) => void;
  onResponseContentSizeChange?: (height: number) => void;
  onWebUserScrollStart?: () => void;
  onVisibleRangeChanged?: ThreadVisibleRangeHandler<T>;
  pullUpRefreshDistance: number;
  renderItem: (info: ThreadVirtualizedRenderItemInfo<T>) => ReactElement | null;
  anchorRequest?: ThreadVirtualizedListAnchorRequest | null;
  onAnchorInterrupted?: (requestId: number, reason: ThreadVirtualizedListAnchorInterruptionReason) => void;
  onAnchorSettled?: (requestId: number) => void;
  onContentEndStateChange?: (event: Extract<ResponseEndNavigationEffect, { type: "TERMINAL" }>) => void;
};
