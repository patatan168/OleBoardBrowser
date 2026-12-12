/** 型検査で、担当外の状態や操作へ再びアクセスできるようになっていないことを確認する。 */
import type { useThreadActions } from "./useThreadActions";
import type { useThreadLoader } from "./useThreadLoader";
import type { useThreadMediaGesture } from "./useThreadMediaGesture";
import type { useThreadNavigation } from "./useThreadNavigation";
import type { useThreadPresentation } from "./useThreadPresentation";

type ThreadActionsRuntimeDependencies = Parameters<typeof useThreadActions>[0];
type ThreadActionsCoreDependencies = Parameters<typeof useThreadActions>[1];
type ThreadLoaderRuntimeDependencies = Parameters<typeof useThreadLoader>[0];
type ThreadLoaderCoreDependencies = Parameters<typeof useThreadLoader>[1];
type ThreadMediaGestureRuntimeDependencies = Parameters<typeof useThreadMediaGesture>[0];
type ThreadNavigationLoaderDependencies = Parameters<typeof useThreadNavigation>[2];
type ThreadPresentationActionsDependencies = Parameters<typeof useThreadPresentation>[2];

/** アクションから取得状態やスクロール補正を変更できないことを型検査する。実行しない。 */
export function checkActionBoundary(runtime: ThreadActionsRuntimeDependencies, core: ThreadActionsCoreDependencies) {
  runtime.setComposerVisible(true);
  core.reportError("確認", "確認");
  // @ts-expect-error 取得の所有者を経ずにloadingを変更しない。
  runtime.setLoading(false);
  // @ts-expect-error 検索復帰位置をレスメニューから変更しない。
  runtime.searchReturnPositionRef.current = null;
  // @ts-expect-error アクションから末尾復帰を直接開始しない。
  core.scrollToLatestResponse();
}

/** ローダーとメディア操作に、無関係な画面状態を公開しない。実行しない。 */
export function checkLoadAndGestureBoundary(
  runtime: ThreadLoaderRuntimeDependencies,
  core: ThreadLoaderCoreDependencies,
  media: ThreadMediaGestureRuntimeDependencies,
) {
  runtime.setLoading(true);
  // @ts-expect-error 検索文字列は検索操作が所有する。
  runtime.setQuery("changed");
  // @ts-expect-error ローダーから検索モードを切り替えない。
  core.changeSearchRegexMode(true);
  // @ts-expect-error メディアジェスチャーからDATを書き換えない。
  media.setparsedDat([]);
}

/** 表示・ナビゲーション間でも公開した操作だけを利用する。実行しない。 */
export function checkOperationBoundary(
  loader: ThreadNavigationLoaderDependencies,
  actions: ThreadPresentationActionsDependencies,
) {
  void loader.loadThread();
  // @ts-expect-error 表示層は投稿準備を直接開始しない。
  actions.handlePrepareNextThread();
}
