/** レス一覧のドラッグと慣性の通知から、スクロール操作の終了を一度だけ確定する。 */
import type { PullUpRefreshRelease } from "./pullUpRefresh";

export const SCROLL_GESTURE_IDLE_DELAY_MS = 300;

/** 1回の指スクロールを、drag開始からnative停止まで追跡する状態。 */
export type ScrollGestureLifecycleState = Readonly<{
  active: boolean;
  lastOffset: number;
  momentumActive: boolean;
  postedSessionId: number | null;
  pullUpEnabled: boolean;
  releasePending: boolean;
  sequence: number;
  /** 接触通知で確認した指の保持。drag通知だけでは接触を推定しない。 */
  touchActive: boolean;
}>;

/** スクロールジェスチャーのnative通知とidle fallback通知。 */
export type ScrollGestureLifecycleEvent =
  | Readonly<{ offset: number; postedSessionId: number | null; pullUpEnabled: boolean; type: "BEGIN" }>
  | Readonly<{ offset: number; pullUpRelease?: PullUpRefreshRelease; type: "DRAG_END" }>
  | Readonly<{ type: "TOUCH_START" }>
  | Readonly<{ type: "TOUCH_RELEASE" }>
  | Readonly<{ type: "TOUCH_CANCEL" }>
  | Readonly<{ type: "MOMENTUM_BEGIN" }>
  | Readonly<{ offset: number; type: "SCROLL" }>
  | Readonly<{ offset: number; type: "MOMENTUM_END" }>
  | Readonly<{ offset: number; sequence: number; type: "IDLE_TIMEOUT" }>
  | Readonly<{ expectedPostedSessionId?: number | null; type: "CANCEL" }>;

/** スクロール終了位置と、指を離した時点で成立した引っ張り更新。 */
export type ScrollGestureFinishEffect = Readonly<{
  cancelled?: true;
  offset: number;
  postedSessionId: number | null;
  pullUpEnabled: boolean;
  pullUpRelease?: PullUpRefreshRelease;
  type: "FINISH";
}>;

/** 状態遷移後に画面側が実行するタイマー操作と終了通知。 */
export type ScrollGestureLifecycleEffect =
  | Readonly<{ type: "CANCEL_TIMER" }>
  | Readonly<{
      delayMs: number;
      fallbackOffset: number;
      sequence: number;
      type: "SCHEDULE_IDLE";
    }>
  | ScrollGestureFinishEffect;

/** 1イベント適用後の状態と、呼び出し側が実行する副作用。 */
export type ScrollGestureLifecycleTransition = Readonly<{
  effects: readonly ScrollGestureLifecycleEffect[];
  state: ScrollGestureLifecycleState;
}>;

const normalizeOffset = (offset: number): number => (Number.isFinite(offset) ? Math.max(0, offset) : 0);

/** 指操作を持たない初期状態を作る。 */
export function createScrollGestureLifecycleState(): ScrollGestureLifecycleState {
  return {
    active: false,
    lastOffset: 0,
    momentumActive: false,
    postedSessionId: null,
    pullUpEnabled: false,
    releasePending: false,
    sequence: 0,
    touchActive: false,
  };
}

const unchanged = (state: ScrollGestureLifecycleState): ScrollGestureLifecycleTransition => ({
  effects: [],
  state,
});

const idleEffects = (state: ScrollGestureLifecycleState): readonly ScrollGestureLifecycleEffect[] => [
  { type: "CANCEL_TIMER" },
  {
    delayMs: SCROLL_GESTURE_IDLE_DELAY_MS,
    fallbackOffset: state.lastOffset,
    sequence: state.sequence,
    type: "SCHEDULE_IDLE",
  },
];

/** 終了済みに移行し、確定した更新の座標を画面側へ渡す。 */
const finish = (
  state: ScrollGestureLifecycleState,
  offset: number,
  details?: Pick<ScrollGestureFinishEffect, "cancelled" | "pullUpRelease">,
): ScrollGestureLifecycleTransition => {
  const lastOffset = normalizeOffset(offset);
  return {
    effects: [
      { type: "CANCEL_TIMER" },
      {
        offset: lastOffset,
        postedSessionId: state.postedSessionId,
        pullUpEnabled: state.pullUpEnabled,
        ...details,
        type: "FINISH",
      },
    ],
    state: {
      ...state,
      active: false,
      lastOffset,
      momentumActive: false,
      postedSessionId: null,
      pullUpEnabled: false,
      releasePending: false,
    },
  };
};

/**
 * platformごとに異なるdrag・momentum通知を、必ず一度だけ完了するgestureへ正規化する。
 * @param state 現在のgesture状態。
 * @param event nativeイベント、idle timeout、または明示的な取消。
 * @returns 次状態と、タイマー操作・終了通知。
 */
export function reduceScrollGestureLifecycle(
  state: ScrollGestureLifecycleState,
  event: ScrollGestureLifecycleEvent,
): ScrollGestureLifecycleTransition {
  switch (event.type) {
    case "BEGIN":
      return {
        effects: [{ type: "CANCEL_TIMER" }],
        state: {
          active: true,
          lastOffset: normalizeOffset(event.offset),
          momentumActive: false,
          postedSessionId: event.postedSessionId,
          pullUpEnabled: event.pullUpEnabled,
          releasePending: false,
          sequence: state.sequence + 1,
          touchActive: state.touchActive,
        },
      };

    case "TOUCH_START":
      return {
        effects: [{ type: "CANCEL_TIMER" }],
        state: {
          ...state,
          momentumActive: false,
          releasePending: false,
          sequence: state.sequence + 1,
          touchActive: true,
        },
      };

    case "TOUCH_RELEASE": {
      if (!state.active || state.releasePending) {
        return state.touchActive ? { effects: [], state: { ...state, touchActive: false } } : unchanged(state);
      }
      const nextState = { ...state, releasePending: true, touchActive: false };
      return { effects: idleEffects(nextState), state: nextState };
    }

    case "TOUCH_CANCEL": {
      const releasedState = state.touchActive ? { ...state, touchActive: false } : state;
      return state.active ? finish(releasedState, state.lastOffset, { cancelled: true }) : unchanged(releasedState);
    }

    case "DRAG_END": {
      if (!state.active) return unchanged(state);
      const nextState = {
        ...state,
        lastOffset: normalizeOffset(event.offset),
        momentumActive: false,
        releasePending: true,
        touchActive: false,
      };
      // 更新距離に達した操作は、慣性中に指を置き直しても取り消さない。
      // 投稿追従の継続可否は、終了処理が現在のセッションを参照して決める。
      if (state.pullUpEnabled && event.pullUpRelease?.outcome === "refresh") {
        return finish(nextState, event.offset, { pullUpRelease: event.pullUpRelease });
      }
      return { effects: idleEffects(nextState), state: nextState };
    }

    case "MOMENTUM_BEGIN": {
      if (!state.active || state.touchActive) return unchanged(state);
      const nextState = { ...state, momentumActive: true, releasePending: true };
      // nativeが慣性開始を通知した後は、JSイベントの一時的な停滞を停止と誤認しない。
      return { effects: [{ type: "CANCEL_TIMER" }], state: nextState };
    }

    case "SCROLL": {
      if (!state.active) return unchanged(state);
      const nextState = { ...state, lastOffset: normalizeOffset(event.offset) };
      return {
        effects: state.momentumActive ? [{ type: "CANCEL_TIMER" }] : state.releasePending ? idleEffects(nextState) : [],
        state: nextState,
      };
    }

    case "MOMENTUM_END":
      return state.active && state.releasePending ? finish(state, event.offset) : unchanged(state);

    case "IDLE_TIMEOUT":
      return state.active && state.releasePending && !state.momentumActive && event.sequence === state.sequence
        ? finish(state, event.offset)
        : unchanged(state);

    case "CANCEL": {
      if (
        !state.active ||
        (event.expectedPostedSessionId !== undefined && event.expectedPostedSessionId !== state.postedSessionId)
      ) {
        return unchanged(state);
      }
      return {
        effects: [{ type: "CANCEL_TIMER" }],
        state: {
          ...state,
          active: false,
          momentumActive: false,
          postedSessionId: null,
          pullUpEnabled: false,
          releasePending: false,
        },
      };
    }
  }
}
