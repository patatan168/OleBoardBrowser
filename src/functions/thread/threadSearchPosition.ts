/** レス検索開始時の位置を保存し、検索解除後に現在の表示列へ復帰する。 */
import { findResponseRestoreIndex } from "./responsePosition.ts";

/** 検索解除後に通常一覧へ戻すための、検索開始時の位置情報。 */
export type ThreadSearchReturnPosition = {
  responseNumber: number | null;
  offsetWithinResponse: number;
  fallbackOffset: number;
};

/** 検索語の変更時に適用する位置保存セッションの状態遷移。 */
export type ThreadSearchQueryTransition = {
  captureReturnPosition: boolean;
  cancelResultStart: boolean;
  discardReturnPosition: boolean;
  restorePending: boolean;
  scheduleResultStart: boolean;
};

type ResponsePositionItem = { index: number };
type ResponsePositionLayout = { y: number; height: number };

/** 通常一覧上で意味的に選んだ、検索前位置の復元対象。 */
export type ThreadSearchRestoreTarget = {
  index: number;
  offsetWithinResponse: number;
  responseNumber: number | null;
};

export type ThreadSearchAnchorInterruptionAction = "cancel-anchor" | "finish-restore" | "discard-position";

/**
 * 検索欄表示中の位置保持と、検索解除後の復元を同じ中断処理で混同しない。
 * @param searchVisible 検索欄が現在表示されているか。
 * @param reason 仮想リストがアンカー要求を止めた理由。
 * @returns 位置保持要求・復元セッションへ適用する処理。
 */
export function resolveThreadSearchAnchorInterruption(
  searchVisible: boolean,
  reason: "budget" | "user",
): ThreadSearchAnchorInterruptionAction {
  if (searchVisible) return "cancel-anchor";
  return reason === "budget" ? "finish-restore" : "discard-position";
}

/**
 * 入力欄を空にした操作だけは遅延値を待たず、通常一覧へ即座に戻す。
 * @param query 入力欄へ現在表示している検索語。
 * @param deferredQuery Reactが遅延描画へ渡した検索語。
 * @param settledQuery Androidで待機時間を終えた検索語。
 * @param android Androidの検索描画ならtrue。
 * @returns レス一覧の絞り込みへ使う検索語。
 */
export function resolveThreadRenderedSearchQuery(
  query: string,
  deferredQuery: string,
  settledQuery: string,
  android: boolean,
): string {
  if (!query.trim()) return query;
  return android ? settledQuery : deferredQuery;
}

/**
 * 描画中の検索語とAND・OR条件から、結果集合を区別する安定した識別子を作る。
 * @param orMode OR検索ならtrue、AND検索ならfalse。
 * @param searchTerms 解析済みの検索語。
 * @param regexMode 入力全体を正規表現として扱う場合はtrue。
 * @returns 有効な検索条件の識別子。検索語がなければnull。
 */
export function createThreadSearchResultIdentity(
  orMode: boolean,
  searchTerms: readonly string[],
  regexMode = false,
): string | null {
  return searchTerms.length > 0 ? JSON.stringify([regexMode ? "regex" : orMode ? "or" : "and", searchTerms]) : null;
}

/**
 * 次の検索語へ移る際に、通常位置の退避・復元・破棄のどれが必要か返す。
 *
 * @param nextSearchActive 次の検索語に解析可能な語があるか。
 * @param hasReturnPosition 検索前位置をすでに退避しているか。
 * @param restorePositionOnClear 検索解除時に退避位置へ戻すか。
 * @returns 検索セッションへ適用する遷移。
 */
export function getThreadSearchQueryTransition(
  nextSearchActive: boolean,
  hasReturnPosition: boolean,
  restorePositionOnClear: boolean,
): ThreadSearchQueryTransition {
  return {
    captureReturnPosition: nextSearchActive && !hasReturnPosition,
    cancelResultStart: !nextSearchActive,
    discardReturnPosition: !nextSearchActive && (!restorePositionOnClear || !hasReturnPosition),
    restorePending: !nextSearchActive && restorePositionOnClear && hasReturnPosition,
    scheduleResultStart: nextSearchActive && !hasReturnPosition,
  };
}

/**
 * 新しい検索条件が描画へ反映され、入力も有効な場合だけ結果先頭への移動を許可する。
 * @param positionPending 新しい検索セッションの先頭移動が未実行か。
 * @param rawSearchActive 入力中の検索語が有効か。
 * @param renderedResultIdentity 描画中の検索条件識別子。
 * @param positionedResultIdentity 最後に先頭へ揃えた検索条件識別子。
 * @returns 現在の結果を先頭へ揃える必要がある場合はtrue。
 */
export function shouldPositionThreadSearchResultAtStart(
  positionPending: boolean,
  rawSearchActive: boolean,
  renderedResultIdentity: string | null,
  positionedResultIdentity: string | null,
): boolean {
  return (
    rawSearchActive &&
    renderedResultIdentity !== null &&
    (positionPending || renderedResultIdentity !== positionedResultIdentity)
  );
}

/** raw入力と遅延描画の検索がともに外れた場合だけ、通常位置の復元を許可する。 */
export function shouldRestoreThreadSearchPosition(
  restorePending: boolean,
  rawSearchActive: boolean,
  renderedSearchActive: boolean,
): boolean {
  return restorePending && !rawSearchActive && !renderedSearchActive;
}

/** 入力は解除済みだが遅延描画が検索結果を保持している間、明示移動を待機させる。 */
export function shouldDeferThreadSearchNavigationUntilRelease(
  rawSearchActive: boolean,
  renderedSearchActive: boolean,
): boolean {
  return !rawSearchActive && renderedSearchActive;
}

/**
 * 保存レスが消えた場合も含め、通常一覧上の復元対象とレス内位置を決める。
 *
 * @param position 検索開始時のレス番号とレス内位置。
 * @param items 検索解除後に表示するレス一覧。
 * @returns 復元対象。対象を選べない場合はindex=-1。
 */
export function resolveThreadSearchRestoreTarget(
  position: ThreadSearchReturnPosition,
  items: readonly ResponsePositionItem[],
): ThreadSearchRestoreTarget {
  if (position.responseNumber === null || items.length === 0) {
    return { index: -1, offsetWithinResponse: 0, responseNumber: null };
  }
  const index = findResponseRestoreIndex(items, position.responseNumber);
  const responseNumber = items[index]?.index ?? null;
  return {
    index,
    offsetWithinResponse: responseNumber === position.responseNumber ? Math.max(0, position.offsetWithinResponse) : 0,
    responseNumber,
  };
}

/**
 * 検索前に退避したレス位置を、通常一覧の最新レイアウト上のoffsetへ変換する。
 *
 * @param position 検索開始時のレス番号、レス内位置、予備の絶対位置。
 * @param items 検索解除後に表示するレス一覧。
 * @param getLayout 指定indexの現在レイアウトを返す関数。
 * @returns 復元先のスクロールoffset。
 */
export function resolveThreadSearchRestoreOffset(
  position: ThreadSearchReturnPosition,
  items: readonly ResponsePositionItem[],
  getLayout: (index: number) => ResponsePositionLayout | undefined,
): number {
  const fallbackOffset = Number.isFinite(position.fallbackOffset) ? Math.max(0, position.fallbackOffset) : 0;
  const target = resolveThreadSearchRestoreTarget(position, items);
  if (target.index < 0) return fallbackOffset;
  const layout = getLayout(target.index);
  if (!layout) return fallbackOffset;

  const offsetWithinResponse = Math.min(target.offsetWithinResponse, Math.max(0, layout.height - 0.5));
  return Math.max(0, layout.y + offsetWithinResponse);
}
