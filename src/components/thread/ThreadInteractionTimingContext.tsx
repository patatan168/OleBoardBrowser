import { createContext, type ReactNode, useContext } from "react";
import { DEFAULT_THREAD_ACTION_LONG_PRESS_DELAY_MS } from "@/functions/thread/threadInteractionTiming";

const ThreadActionLongPressDelayContext = createContext(DEFAULT_THREAD_ACTION_LONG_PRESS_DELAY_MS);

type Props = {
  children: ReactNode;
  delayMs: number;
};

/** レスとURLの長押し時間をスレッド画面の子要素へ共有する。 */
export function ThreadInteractionTimingProvider({ children, delayMs }: Props) {
  return (
    <ThreadActionLongPressDelayContext.Provider value={delayMs}>{children}</ThreadActionLongPressDelayContext.Provider>
  );
}

/** 現在設定されているレスとURLの長押し時間を返す。 */
export function useThreadActionLongPressDelay() {
  return useContext(ThreadActionLongPressDelayContext);
}
