/** 表示用の高さ補正と、その反映に必要なフレーム予約を一緒に所有する。 */
import { getNextVisualCorrectionDebt } from "./visualCorrectionDebt.ts";

type FrameDriver = {
  requestFrame: (callback: () => void) => number;
  cancelFrame: (id: number) => void;
  commit: (value: number) => void;
};

/** 論理座標には触れず、表示値の即時反映・追従・予約取消を管理する。 */
export function createVisualCorrectionScheduler(driver: FrameDriver) {
  let current = 0;
  let target = 0;
  let frame: number | null = null;

  /** 画面破棄または即時反映時に、古いフレーム予約を取り消す。 */
  const cancel = () => {
    if (frame !== null) driver.cancelFrame(frame);
    frame = null;
  };
  /** 読取値とReactへ渡す値を同じタイミングで更新する。 */
  const commit = (value: number) => {
    current = value;
    driver.commit(value);
  };
  /** 最新の目標へ1フレーム進め、未到達の間だけ次を予約する。 */
  const step = () => {
    const next = getNextVisualCorrectionDebt(current, target);
    commit(next);
    frame = next === target ? null : driver.requestFrame(step);
  };
  /** 連続要求を集約する。即時指定では保留分を取り消して同じ呼出し内で確定する。 */
  const schedule = (nextDebt: number, immediate = false) => {
    target = Number.isFinite(nextDebt) ? nextDebt : 0;
    if (!immediate && target === current && frame === null) return;
    if (immediate) {
      cancel();
      commit(target);
      return;
    }
    if (frame === null) frame = driver.requestFrame(step);
  };
  return {
    value: {
      get current() {
        return current;
      },
    },
    target: {
      get current() {
        return target;
      },
    },
    schedule,
    cancel,
  };
}
