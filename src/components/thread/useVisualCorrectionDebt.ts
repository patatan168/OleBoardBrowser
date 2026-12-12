/** 仮想リストの表示用補正をReactへ接続し、破棄時にフレーム予約を回収する。 */
import { useEffect, useState } from "react";
import { createVisualCorrectionScheduler } from "@/functions/thread/visualCorrectionScheduler";

/** スケジューラーの同一性を保ち、表示値と読取専用の現在値・目標値を返す。 */
export function useVisualCorrectionDebt() {
  const [correctionDebt, setCorrectionDebt] = useState(0);
  const [scheduler] = useState(() =>
    createVisualCorrectionScheduler({
      requestFrame: (callback) => requestAnimationFrame(callback),
      cancelFrame: (id) => cancelAnimationFrame(id),
      commit: setCorrectionDebt,
    }),
  );
  useEffect(() => () => scheduler.cancel(), [scheduler]);
  return {
    correctionDebt,
    correctionDebtVisualRef: scheduler.value,
    correctionDebtVisualTargetRef: scheduler.target,
    scheduleVisualCorrectionDebt: scheduler.schedule,
  };
}
