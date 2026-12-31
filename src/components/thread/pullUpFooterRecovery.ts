/** 引っ張り更新の余白を収納する再確認と、指操作・画面遷移による取り消しを管理する。 */
import type { RefObject } from "react";
import type { ScrollGestureLifecycleState } from "@/functions/thread/scrollGestureLifecycle";
import type { ThreadVirtualizedListHandle } from "./ThreadVirtualizedList.types";

const RECHECK_DELAY_MS = 220;
const MAX_CHECKS = 5;
type FooterList = Pick<
  ThreadVirtualizedListHandle,
  "listId" | "getContentEndNavigationSnapshot" | "restorePullUpFooter"
>;

/** 一覧ごとに再確認を一つにまとめ、古いタイマーから新しい操作に干渉させない。 */
export function createPullUpFooterRecovery() {
  let timer: { handle: ReturnType<typeof setTimeout>; listId: symbol } | null = null;

  const cancel = () => {
    if (timer !== null) clearTimeout(timer.handle);
    timer = null;
  };

  /** 離指時は即時に収納し、遅い位置通知では同じバッチのドラッグ開始を先に処理する。 */
  const schedule = (
    listRef: RefObject<FooterList | null>,
    gestureRef: RefObject<ScrollGestureLifecycleState>,
    immediate = false,
  ) => {
    if (immediate || timer?.listId !== listRef.current?.listId) cancel();
    else if (timer !== null) return;
    const list = listRef.current;
    const gesture = gestureRef.current;
    if (!list || gesture.active || gesture.touchActive) return;
    if (immediate && !list.restorePullUpFooter()) return;

    const { listId } = list;
    const { requestId } = list.getContentEndNavigationSnapshot();
    let remaining = MAX_CHECKS;
    const enqueue = (delay: number) => {
      const handle = setTimeout(() => {
        if (timer?.handle !== handle) return;
        timer = null;
        const current = gestureRef.current;
        const target = listRef.current;
        if (target?.listId !== listId || current.active || current.touchActive || current.sequence !== gesture.sequence)
          return;
        if (target.getContentEndNavigationSnapshot().requestId !== requestId) return;
        if (target.restorePullUpFooter() && --remaining > 0) enqueue(RECHECK_DELAY_MS);
      }, delay);
      timer = { handle, listId };
    };
    enqueue(immediate ? RECHECK_DELAY_MS : 0);
  };

  return { cancel, schedule };
}
