/** 既読位置の保存、初期復元、検索解除時の復元で共有する状態を扱う。 */

import type { ThreadVirtualizedListContentEndNavigationSnapshot } from "@/components/thread/ThreadVirtualizedList";
import type { ResponseEndNavigationOwner } from "@/functions/thread/responseEndNavigation";
import { resolveThreadReadRestoreTarget, type ThreadReadPosition } from "@/functions/thread/threadReadPosition";
import type { ThreadSearchReturnPosition } from "@/functions/thread/threadSearchPosition";

/** スレッドURLと、保存済みの既読位置の読込結果。 */
export type StoredReadPosition = {
  url: string;
  position: ThreadReadPosition | null;
};

/** 閲覧中の位置を対応する末尾状態と一緒に、次の保存まで保持する。 */
export type PendingReadPosition = {
  contentEndSnapshot: ThreadVirtualizedListContentEndNavigationSnapshot;
  url: string;
  position: ThreadReadPosition;
};

/** 初回描画で位置を合わせるレス・オフセットと既読境界。 */
export type InitialListPosition = {
  url: string;
  targetResponseNumber: number;
  offsetWithinResponse: number;
  readBoundaryResponseNumber: number | null;
  readBoundaryViewportOffset: number | null;
  viewPosition: 0 | 1;
  sourceReadPosition: ThreadReadPosition | null;
};

/** 初回の末尾復元要求と、描画待ちを解除したかどうかの実行状態。 */
export type InitialEndRestoreRuntime = {
  endRequestId: number | null;
  id: number;
  overlayReleased: boolean;
  position: InitialListPosition;
  url: string;
};

/** 投稿・初期復元以外の末尾要求を、native到達通知まで既読保存から隔離する。 */
export type GenericContentEndRuntime = {
  owner: ResponseEndNavigationOwner;
  requestId: number;
};

/**
 * 初期位置の判定後にレス数が変わった場合も、保存時点より後のレスを未読のまま維持する。
 *
 * @param position 最初に解決した一覧位置と、その根拠になった保存位置。
 * @param responseCount 現在取得できているレス数。
 * @param viewportWidth 現在のレス一覧幅。
 * @returns 現在のレス数に対して再解決した初期位置。
 */
export function resolveCurrentInitialListPosition(
  position: InitialListPosition,
  responseCount: number,
  viewportWidth: number,
): InitialListPosition {
  if (position.sourceReadPosition === null) return position;
  const target = resolveThreadReadRestoreTarget(position.sourceReadPosition, responseCount, viewportWidth);
  if (
    position.targetResponseNumber === target.responseNumber &&
    position.offsetWithinResponse === target.offsetWithinResponse &&
    position.readBoundaryResponseNumber === target.readBoundaryResponseNumber &&
    position.readBoundaryViewportOffset === target.readBoundaryViewportOffset &&
    position.viewPosition === target.viewPosition
  ) {
    return position;
  }
  return {
    ...position,
    targetResponseNumber: target.responseNumber,
    offsetWithinResponse: target.offsetWithinResponse,
    readBoundaryResponseNumber: target.readBoundaryResponseNumber,
    readBoundaryViewportOffset: target.readBoundaryViewportOffset,
    viewPosition: target.viewPosition,
  };
}

/** 検索を解除した際に、元のレスと表示位置へ戻るための計測値。 */
export type StoredSearchReturnPosition = {
  url: string;
  position: ThreadSearchReturnPosition;
  lastBodyVisibleResponseNumber: number;
  lastVisibleResponseNumber: number;
  viewportHeight: number;
  viewportWidth: number;
};
