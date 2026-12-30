/** 配置通知が欠けたときだけ一覧を作り直し、同じ失敗で再生成を繰り返さない。 */
import { useCallback, useState } from "react";
import { Button } from "react-native";

/** 対象レスとポップアップの見出しを維持し、計測を担当する子だけを再マウントする。 */
export function usePopupPositionRecovery() {
  const [attempt, setAttempt] = useState(0);
  const onPositionTimeout = useCallback(() => {
    setAttempt((current) => (current === attempt ? current + 1 : current));
  }, [attempt]);
  const retry =
    attempt >= 2 ? <Button title="表示位置を取得できませんでした。再試行" onPress={() => setAttempt(0)} /> : null;
  return { attempt, onPositionTimeout, retry };
}
