import { NATIVE_AUTO_SCROLL_LOOKAHEAD_MS } from "@/functions/thread/virtualizedRenderRange";

type Drive = (tag: number, speed: number, end: number) => void;
// 開始・速度変更時は短く、実際に進んだら配置済みの区間だけを最大1.2秒まで使う。
const INITIAL_SECONDS = [0.48, 0.24, 0.12] as const;
const RUNNING_SECONDS = [NATIVE_AUTO_SCROLL_LOOKAHEAD_MS / 1000, 1.05, 0.8, ...INITIAL_SECONDS] as const;
const RENEW_SECONDS = 0.1;
const RESEND_MS = 80;
const INITIAL_RETRY_MS = 1000;
const MAX_RETRY_MS = 8000;
const STALL_MS = 250;

/** Androidに許可する区間を更新し、通知が止まった場合は従来の自走へ戻す。 */
export function createNativeAutoScroll(drive: Drive | undefined, getTag: () => number | null) {
  let tag: number | null = null;
  let lastOffset = 0;
  let lastProgress = 0;
  let lastCheck = 0;
  let moving = false;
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
    moving = false;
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
      const delayedCheck = moving && time - lastCheck >= STALL_MS;
      lastCheck = time;
      const physical = offset - debt;
      const continuing = tag !== null && speed === lastSpeed && (moving || physical > lastOffset);
      let distance = 0;
      for (const seconds of continuing ? RUNNING_SECONDS : INITIAL_SECONDS) {
        const candidate = speed * seconds;
        if (offset + candidate < endOffset && canAdvance(offset + candidate)) {
          distance = candidate;
          break;
        }
      }
      if (distance === 0) {
        stop();
        return false;
      }
      if (tag === null || physical !== lastOffset) {
        if (tag !== null && physical > lastOffset) {
          moving = true;
          retryDelay = INITIAL_RETRY_MS;
        }
        lastOffset = physical;
        lastProgress = time;
      } else if (delayedCheck && speed === lastSpeed && physical + distance >= limit) {
        // JS復帰直後のRAFが位置通知より先に来た場合、古い座標で自走を止めず次の通知を待つ。
        // 実際に停止した場合の待機延長は一度だけ。許可範囲の縮小と速度変更は遅らせない。
        moving = false;
        return true;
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
        // 最短区間でも許可距離の半分を残して更新する。
        renewAt = physical + Math.min(speed * RENEW_SECONDS, distance / 2);
        lastSpeed = speed;
        lastCommand = time;
        drive(tag, speed, limit);
      }
      return true;
    },
  };
}
