/** 本文の準備とヘッダー実測高のcommitが揃ってから、レスの表示完了を通知する。 */
import { useCallback, useLayoutEffect, useMemo } from "react";

/**
 * 本文だけ先に準備されても初回マスクを外さない。NG表示にはヘッダー実測を要求しない。
 * @param headerKey レス番号・表示幅・文字設定の識別子。
 * @param headerHeight 今回のcommitへ反映するヘッダー実測高。未計測時はundefined。
 * @param bodyIdentity 本文の描画ブロック列。同一列の再描画では準備状態を維持する。
 * @param hidden NGによる省略表示か。
 * @param onContentReady 両方の準備が揃った時に一度呼ぶ通知。
 * @returns 本文の準備完了と、初回のヘッダー自然高の実測完了を受ける通知。
 */
export function useResponseContentReady(
  headerKey: string,
  headerHeight: number | undefined,
  bodyIdentity: object,
  hidden: boolean,
  onContentReady: () => void,
) {
  const readiness = useMemo(
    () => ({ headerKey, bodyIdentity, hidden, onContentReady, bodyReady: false, headerReady: false, notified: false }),
    [headerKey, bodyIdentity, hidden, onContentReady],
  );
  const notify = useCallback(() => {
    if (readiness.notified || (!hidden && (!readiness.headerReady || !readiness.bodyReady))) return;
    readiness.notified = true;
    onContentReady();
  }, [hidden, onContentReady, readiness]);
  useLayoutEffect(() => {
    readiness.headerReady = headerHeight !== undefined;
    notify();
  }, [headerHeight, notify, readiness]);
  const onBodyReady = useCallback(() => {
    readiness.bodyReady = true;
    notify();
  }, [notify, readiness]);
  const onHeaderReady = useCallback(() => {
    readiness.headerReady = true;
    notify();
  }, [notify, readiness]);
  return { onBodyReady, onHeaderReady };
}
