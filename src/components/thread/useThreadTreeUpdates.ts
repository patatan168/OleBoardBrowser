import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import { arrangeTreeUpdates, nextTreeUpdate } from "@/functions/thread/treeUpdates";
import type { ThreadPresentationRuntimeDependencies } from "./threadScreenDependencies";

/** スクロール中は並びを固定し、更新成功時だけその瞬間の可視範囲で再掲を整理する。 */
export function useThreadTreeUpdates(
  runtime: ThreadPresentationRuntimeDependencies,
  tree: readonly TreeResponse[],
  visibleContent: readonly TreeResponse[],
) {
  const { treeMode, searchVisible, parsedDat, listRef, firstVisibleListIndexRef, lastVisibleListIndexRef } = runtime;
  const [update, setUpdate] = useState<ReturnType<typeof nextTreeUpdate>>(null);
  const active = treeMode && !searchVisible;
  const layout = useMemo(
    () => arrangeTreeUpdates(tree, parsedDat, active ? update : null, visibleContent),
    [tree, parsedDat, active, update, visibleContent],
  );
  const current = useRef({ active, branches: layout.branches, update });
  useLayoutEffect(() => {
    current.current = { active, branches: layout.branches, update };
  }, [active, layout.branches, update]);
  const applyTreeUpdate = useCallback(
    (before: number, after: number) => {
      const { active, branches, update } = current.current;
      if (!active) {
        setUpdate(null);
        return;
      }
      const metrics = branches.length ? listRef.current?.getScrollbarMetrics() : undefined;
      setUpdate(
        nextTreeUpdate(
          branches,
          metrics?.firstVisibleIndex ?? firstVisibleListIndexRef.current,
          metrics?.lastVisibleIndex ?? lastVisibleListIndexRef.current,
          before,
          after,
          update,
        ),
      );
    },
    [listRef, firstVisibleListIndexRef, lastVisibleListIndexRef],
  );
  return { displayedDat: layout.items, applyTreeUpdate };
}
