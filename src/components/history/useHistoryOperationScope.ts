/** 履歴画面の表示期間を非同期操作へ接続する。 */
import { useEffect, useState } from "react";
import { createHistoryOperationScope } from "./historyOperationScope";
/** 非表示への描画時点で古い完了を遮断し、アンマウントでも無効化する。 */
export function useHistoryOperationScope(visible: boolean) {
  const [scope] = useState(createHistoryOperationScope);
  scope.setVisible(visible);
  useEffect(() => {
    scope.setVisible(visible);
    return () => scope.dispose();
  }, [scope, visible]);
  return scope;
}
