type Drive = (tag: number, speed: number, end: number) => void;
const LOOKAHEAD_SECONDS = 0.12;
const STALL_MS = 250;

/** Androidに許可する区間を更新し、通知が止まった場合は従来の自走へ戻す。 */
export function createNativeAutoScroll(drive: Drive | undefined, getTag: () => number | null) {
  let tag: number | null = null;
  let lastOffset = 0;
  let lastProgress = 0;
  let lastSpeed = 0;
  let limit = 0;
  let stalled = false;

  /** 既に送った移動許可も取り消す。 */
  function stop() {
    if (tag !== null) drive?.(tag, 0, 0);
    tag = null;
  }

  return {
    stop,
    finish() {
      stop();
      stalled = false;
    },
    /** 実測と配置を確認できる範囲に限り、半分進むごとに上限を更新する。 */
    advance(
      speed: number,
      time: number,
      offset: number,
      endOffset: number,
      debt: number,
      canAdvance: (offset: number) => boolean,
    ) {
      if (!drive || stalled) return false;
      const distance = speed * LOOKAHEAD_SECONDS;
      const ahead = offset + distance;
      const physical = offset - debt;
      if (ahead >= endOffset || !canAdvance(ahead)) {
        stop();
        return false;
      }
      if (tag === null || physical !== lastOffset) {
        lastOffset = physical;
        lastProgress = time;
      } else if (time - lastProgress >= STALL_MS) {
        stop();
        stalled = true;
        return false;
      }
      if (tag === null || speed !== lastSpeed || limit - physical <= distance / 2) {
        tag ??= getTag();
        if (tag === null) return false;
        limit = physical + distance;
        lastSpeed = speed;
        drive(tag, speed, limit);
      }
      return true;
    },
  };
}
