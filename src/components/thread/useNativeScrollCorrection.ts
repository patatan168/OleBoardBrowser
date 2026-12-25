import { type RefObject, useCallback, useState, useSyncExternalStore } from "react";

type Correction = {
  sequence: number;
  rebase: boolean;
  offset: number;
  stopsMomentum: boolean;
};

const INITIAL: Correction = { sequence: 0, rebase: false, offset: 0, stopsMomentum: false };

/** つまみ操作の移動先を一覧ごとに保持し、次の可視セルの配置を同期更新として要求する。 */
function createThumbTarget() {
  let current = INITIAL;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    publish(value: Correction) {
      current = value;
      for (const notify of listeners) notify();
    },
  };
}

/**
 * Androidの連続ジャンプだけを優先する。通常の補正や取消は従来どおり他の配置変更とまとめる。
 * 異なる優先度の更新が前後しても、最新の命令だけをセルと同じcommitで反映する。
 */
export function useNativeScrollCorrection(source: RefObject<false | "navigation" | "autoScroll">) {
  const [scheduled, setScheduled] = useState(INITIAL);
  const [target] = useState(createThumbTarget);
  const thumb = useSyncExternalStore(target.subscribe, target.read, target.read);
  const submit = useCallback(
    (value: Correction) => {
      if (value.rebase && source.current === "navigation") target.publish(value);
      else setScheduled(value);
    },
    [source, target],
  );
  return [thumb.sequence > scheduled.sequence ? thumb : scheduled, submit] as const;
}
