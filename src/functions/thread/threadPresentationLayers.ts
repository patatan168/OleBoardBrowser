export type ThreadPresentationLayers = Readonly<{
  showRetainedList: boolean;
  showThreadOverlay: boolean;
}>;

/**
 * スレッド準備中と表示後のどちらでも、一覧かスレッドの一方を必ず表示する。
 * @param threadOpen スレッド画面がマウントされているか。
 * @param threadReady スレッドの可変ヘッダー計測が完了したか。
 * @returns 保持中一覧とスレッドレイヤーの表示状態。
 */
export function resolveThreadPresentationLayers(threadOpen: boolean, threadReady: boolean): ThreadPresentationLayers {
  const showThreadOverlay = threadOpen && threadReady;
  return {
    showRetainedList: !showThreadOverlay,
    showThreadOverlay,
  };
}
