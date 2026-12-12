/** レスの長押しが成立したとき、同じタッチを追跡している親の操作を中断する。 */
import { createContext, type ReactNode, useCallback, useContext, useRef } from "react";
import { disallowAndroidAncestorTouchInterception } from "@/functions/thread/androidTouchInterception";

const CancelCompetingGestureContext = createContext<() => void>(() => undefined);

type ProviderProps = {
  cancelCompetingGesture: () => void;
  children: ReactNode;
};

/** 親のジェスチャーを中断する処理を、一覧内の長押し対象に渡す。 */
export function ThreadCompetingGestureProvider({ cancelCompetingGesture, children }: ProviderProps) {
  return (
    <CancelCompetingGestureContext.Provider value={cancelCompetingGesture}>
      {children}
    </CancelCompetingGestureContext.Provider>
  );
}

/** 接触開始時の対象を記録し、長押し成立時に親ビューによるタッチの横取りを止める。 */
export function useLongPressGesturePreemption() {
  const cancelCompetingGesture = useContext(CancelCompetingGestureContext);
  const touchTargetRef = useRef<unknown>(null);

  const cancelPreemption = useCallback(() => {
    touchTargetRef.current = null;
  }, []);

  const beginPreemption = useCallback((event?: { currentTarget?: unknown }) => {
    touchTargetRef.current = event?.currentTarget ?? null;
  }, []);

  const commitPreemption = useCallback(() => {
    disallowAndroidAncestorTouchInterception(touchTargetRef.current);
    touchTargetRef.current = null;
    cancelCompetingGesture();
  }, [cancelCompetingGesture]);

  return { beginPreemption, cancelPreemption, commitPreemption };
}
