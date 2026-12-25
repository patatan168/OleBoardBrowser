/** ホームで並行する掲示板・板・履歴取得の寿命を管理する。 */
import { useCallback, useEffect, useState } from "react";

export type CatalogRequest = {
  signal: AbortSignal;
  isCurrent: () => boolean;
  finish: () => void;
};

export type CatalogRequestScope = {
  start: () => CatalogRequest;
  cancel: () => void;
};

/** 同じ対象の新しい取得で、前の通信と遅れて戻る結果を無効にする。 */
function createCatalogRequestScope(): CatalogRequestScope {
  let active: AbortController | null = null;
  let generation = 0;

  /** 通信完了後に遅れて実行される通知も含めて無効にする。 */
  const cancel = () => {
    generation += 1;
    const previous = active;
    active = null;
    previous?.abort();
  };

  return {
    cancel,
    start() {
      cancel();
      const controller = new AbortController();
      const requestGeneration = generation;
      active = controller;
      return {
        signal: controller.signal,
        isCurrent: () => requestGeneration === generation,
        // 一覧反映後に鳴る更新音などは、次の開始か中断まで許可する。
        finish: () => {
          if (active === controller) active = null;
        },
      };
    },
  };
}

/** 一覧遷移では掲示板と板を、ホーム破棄時は履歴も中断する。 */
export function useHomeCatalogRequests() {
  const [sourceRequest] = useState(createCatalogRequestScope);
  const [boardRequest] = useState(createCatalogRequestScope);
  const [historyRequest] = useState(createCatalogRequestScope);

  /** 一覧を離れる際に両方の取得を中断する。 */
  const cancelCatalogLoads = useCallback(() => {
    sourceRequest.cancel();
    boardRequest.cancel();
  }, [sourceRequest, boardRequest]);

  useEffect(
    () => () => {
      cancelCatalogLoads();
      historyRequest.cancel();
    },
    [cancelCatalogLoads, historyRequest],
  );

  return { sourceRequest, boardRequest, historyRequest, cancelCatalogLoads };
}
