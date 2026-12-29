/** 履歴の初回読込と、保存後の一覧反映を順序付きで管理する。 */
import { type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
/** 遅い初回読み込みが、追加・編集・削除後の新しい一覧を上書きすることを防ぐ。 */
export function useHistoryCollection<T>(
  visible: boolean,
  load: () => Promise<T[]>,
  failureMessage: string | ((reason: unknown) => string),
  showNotice: (message: string, tone: "error") => void,
) {
  const [entries, setEntries] = useState<T[]>([]);
  const [loading, setLoading] = useState(visible);
  const revision = useRef(0);
  const commitEntries = useCallback((next: SetStateAction<T[]>) => {
    revision.current += 1;
    setEntries(next);
  }, []);
  useEffect(() => {
    if (!visible) {
      setLoading(false);
      return;
    }
    let active = true;
    const started = revision.current;
    setLoading(true);
    load()
      .then((next) => {
        if (active && started === revision.current) setEntries(next);
      })
      .catch((reason: unknown) => {
        if (active && started === revision.current) {
          showNotice(typeof failureMessage === "function" ? failureMessage(reason) : failureMessage, "error");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [visible, load, failureMessage, showNotice]);
  return { entries, loading, commitEntries };
}
