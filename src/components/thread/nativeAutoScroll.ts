type Drive = (tag: number, speed: number, end: number) => void;
const LOOKAHEAD_SECONDS = 0.24;
const MIN_LOOKAHEAD_SECONDS = 0.12;
const RENEW_SECONDS = 0.06;
const RESEND_MS = 80;
const INITIAL_RETRY_MS = 1000;
const MAX_RETRY_MS = 8000;
const STALL_MS = 250;

/** Androidに許可する区間を更新し、通知が止まった場合は従来の自走へ戻す。 */
export function createNativeAutoScroll(drive: Drive | undefined, getTag: () => number | null) {
  let tag: number | null = null;
  let lastOffset = 0;
  let lastProgress = 0;
  let lastSpeed = 0;
  let limit = 0;
  let renewAt = 0;
  let lastCommand = 0;
  let retryAt = 0;
  let retryDelay = INITIAL_RETRY_MS;

  /** 既に送った移動許可も取り消す。 */
  function stop() {
    if (tag !== null) drive?.(tag, 0, 0);
    tag = null;
  }

  return {
    stop,
    finish() {
      stop();
      retryAt = 0;
      retryDelay = INITIAL_RETRY_MS;
    },
    /** 画像や長文の準備でJSが遅れても、実測・配置済みの区間内で移動を続ける。 */
    advance(
      speed: number,
      time: number,
      offset: number,
      endOffset: number,
      debt: number,
      canAdvance: (offset: number) => boolean,
    ) {
      if (!drive || time < retryAt) return false;
      const physical = offset - debt;
      let distance = speed * LOOKAHEAD_SECONDS;
      if (offset + distance >= endOffset || !canAdvance(offset + distance)) {
        // 未配置のレスや末尾が近いときは従来の短い区間まで縮める。
        distance = speed * MIN_LOOKAHEAD_SECONDS;
        if (offset + distance >= endOffset || !canAdvance(offset + distance)) {
          stop();
          return false;
        }
      }
      if (tag === null || physical !== lastOffset) {
        if (tag !== null && physical > lastOffset) retryDelay = INITIAL_RETRY_MS;
        lastOffset = physical;
        lastProgress = time;
      } else if (time - lastProgress >= STALL_MS) {
        stop();
        // 通知が途絶えた間はJSで進める。失敗が続く端末では再試行による停止を減らす。
        retryAt = time + retryDelay;
        retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
        return false;
      }
      // ダイアログを閉じた直後はフォーカスが戻る前にAndroid側が停止することがある。
      // 通知がない間だけ同じ範囲を再送し、停止判定の起点は延ばさない。
      const resend = time - lastProgress >= RESEND_MS && time - lastCommand >= RESEND_MS;
      if (resend || tag === null || speed !== lastSpeed || physical >= renewAt || limit > physical + distance) {
        tag ??= getTag();
        if (tag === null) return false;
        limit = physical + distance;
        renewAt = physical + speed * RENEW_SECONDS;
        lastSpeed = speed;
        lastCommand = time;
        drive(tag, speed, limit);
      }
      return true;
    },
  };
}
