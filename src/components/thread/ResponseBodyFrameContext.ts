/** 長文本文だけがリスト共通の描画キューを参照し、位置変更ではContextを更新しない。 */
import { createContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  createResponseBodyFrameScheduler,
  type ResponseBodyFrameScheduler,
  type ResponseBodyTaskPriority,
} from "@/functions/thread/responseBodyFrameScheduler";

export const ResponseBodyFrameContext = createContext<ResponseBodyFrameScheduler | null>(null);

/** commit済みモデルから優先度を取得し、リスト破棄時に全追加予約を取り消す。 */
export function useResponseBodyFrameScheduler(getPriority: (key: string) => ResponseBodyTaskPriority) {
  const priorityRef = useRef(getPriority);
  useLayoutEffect(() => {
    priorityRef.current = getPriority;
  });
  const scheduler = useMemo(
    () =>
      createResponseBodyFrameScheduler({
        requestFrame: requestAnimationFrame,
        cancelFrame: cancelAnimationFrame,
        getPriority: (key) => priorityRef.current(key),
      }),
    [],
  );
  useEffect(() => () => scheduler.dispose(), [scheduler]);
  return scheduler;
}
