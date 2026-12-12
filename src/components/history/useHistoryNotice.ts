/** 履歴画面の通知ID・表示時間と、閉じたときの通知解除を管理する。 */
import { useCallback, useEffect, useRef, useState } from "react";
export type HistoryNotice = { id: number; message: string; tone: "error" | "neutral" | "warning"; durationMs?: number };
/** 通知IDを再利用せず、表示期間が終わった通知を再表示しない。 */
export function useHistoryNotice(visible: boolean) {
  const [notice, setNotice] = useState<HistoryNotice | null>(null);
  const id = useRef(0);
  const showNotice = useCallback((message: string, tone: HistoryNotice["tone"] = "neutral", durationMs?: number) => {
    id.current += 1;
    setNotice({ id: id.current, message, tone, durationMs });
  }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);
  useEffect(() => {
    if (!visible) dismissNotice();
  }, [visible, dismissNotice]);
  return { notice, showNotice, dismissNotice };
}
