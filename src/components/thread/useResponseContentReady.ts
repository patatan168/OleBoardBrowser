/** 本文の準備とヘッダー実測高のcommitが揃ってから、レスの表示完了を通知する。 */
import { useLayoutEffect, useMemo } from "react";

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
  // 同一世代の完了通知をまとめ、本文とヘッダーごとのHookと依存配列を省く。
  // biome-ignore lint/correctness/useExhaustiveDependencies: ヘッダーまたは本文の変更時は完了状態をリセットする。
  const readiness = useMemo(() => {
    let bodyReady = false;
    let headerReady = false;
    let notified = false;
    const notify = () => {
      if (notified || (!hidden && (!headerReady || !bodyReady))) return;
      notified = true;
      onContentReady();
    };
    return {
      onBodyReady() {
        bodyReady = true;
        notify();
      },
      onHeaderReady() {
        headerReady = true;
        notify();
      },
      commitHeader(measured: boolean) {
        headerReady = measured;
        notify();
      },
    };
  }, [headerKey, bodyIdentity, hidden, onContentReady]);
  useLayoutEffect(() => {
    readiness.commitHeader(headerHeight !== undefined);
  }, [headerHeight, readiness]);
  return readiness;
}
