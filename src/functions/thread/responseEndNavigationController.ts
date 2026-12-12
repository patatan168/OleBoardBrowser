/** 末尾追従の状態機械と、監視・終端通知のタイマーを同じ要求にひも付ける。 */
import {
  createResponseEndNavigationState,
  type ResponseEndNavigationEffect,
  type ResponseEndNavigationEvent,
  type ResponseEndNavigationState,
  reduceResponseEndNavigation,
} from "./responseEndNavigation";

const WATCHDOG_INTERVAL_MS = 500;

type Timer = ReturnType<typeof setTimeout>;
type TerminalEffect = Extract<ResponseEndNavigationEffect, { type: "TERMINAL" }>;
type Handlers = {
  onStateChange: (state: ResponseEndNavigationState) => void;
  onEffect: (effect: ResponseEndNavigationEffect) => void;
  onTerminal: (effect: TerminalEffect) => void;
};

/** 一覧ごとの末尾要求を管理する。ネイティブへの適用と親画面への通知は呼び出し元が渡す。 */
export function createResponseEndNavigationController() {
  let state = createResponseEndNavigationState({ maximumWatchdogs: 10 });
  let sequence = 0;
  let handlers: Handlers | undefined;
  let watchdog: { timer: Timer; requestId: number; modelRevision: number } | undefined;
  const notifications = new Set<Timer>();

  /** 要求やモデルが替わった時点で監視を付け替え、同じモデル内では再測定中も進展を監視する。 */
  const syncWatchdog = () => {
    const { requestId, modelRevision, status } = state;
    if (status === "seeking" && watchdog?.requestId === requestId && watchdog.modelRevision === modelRevision) return;
    if (watchdog) clearTimeout(watchdog.timer);
    watchdog = undefined;
    if (status !== "seeking" || requestId === null) return;
    const timer = setTimeout(() => {
      watchdog = undefined;
      dispatch({ modelRevision, requestId, type: "WATCHDOG" });
    }, WATCHDOG_INTERVAL_MS);
    watchdog = { timer, requestId, modelRevision };
  };

  /** 要求IDが呼び出し元に返るまで通知を遅らせ、再追従前の到達通知だけを破棄する。 */
  const scheduleTerminal = (effect: TerminalEffect, targetRevision: number) => {
    const timer = setTimeout(() => {
      notifications.delete(timer);
      if (
        effect.outcome === "settled" &&
        (state.requestId !== effect.requestId ||
          state.modelRevision !== effect.modelRevision ||
          state.targetRevision !== targetRevision ||
          state.status !== "settled")
      ) {
        return;
      }
      handlers?.onTerminal(effect);
    }, 0);
    notifications.add(timer);
  };

  /** 状態を確定してからビューの副作用を実行し、現在の要求の監視を更新する。 */
  const dispatch = (event: ResponseEndNavigationEvent) => {
    if (!handlers) return;
    const transition = reduceResponseEndNavigation(state, event);
    state = transition.state;
    handlers.onStateChange(state);
    for (const effect of transition.effects) {
      if (!handlers) return;
      handlers.onEffect(effect);
      if (handlers && effect.type === "TERMINAL") scheduleTerminal(effect, transition.state.targetRevision);
    }
    if (handlers) syncWatchdog();
  };

  return {
    getState: () => state,
    nextRequestId: () => ++sequence,
    dispatch,
    /** layout commitで確定したビューと親画面の処理を登録する。 */
    setHandlers(next: Handlers) {
      handlers = next;
      syncWatchdog();
    },
    /** 一覧の破棄に合わせて監視・遅延通知・新規イベントの受付を止める。 */
    clearPending() {
      if (watchdog) clearTimeout(watchdog.timer);
      watchdog = undefined;
      for (const timer of notifications) clearTimeout(timer);
      notifications.clear();
      handlers = undefined;
    },
  };
}
