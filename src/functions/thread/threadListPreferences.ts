import AsyncStorage from "@react-native-async-storage/async-storage";

const THREAD_SORT_MODE_STORAGE_KEY = "thread-sort-mode-v1";
const THREAD_LIST_VIEW_STORAGE_KEY = "thread-list-view-v1";

export type ThreadSortMode = "default" | "newest" | "momentum";
export type ThreadListView = "board" | "history";

/**
 * 保存済みのスレッド並び順を読み込む。
 * @returns スレ順、新着順、勢い順。不正値と未保存時はスレ順。
 */
export async function loadThreadSortMode(): Promise<ThreadSortMode> {
  const value = await AsyncStorage.getItem(THREAD_SORT_MODE_STORAGE_KEY);
  return value === "newest" || value === "momentum" ? value : "default";
}

/**
 * 選択されたスレッド並び順を端末へ保存する。
 * @param mode 保存するスレ順、新着順、勢い順。
 */
export async function saveThreadSortMode(mode: ThreadSortMode): Promise<void> {
  await AsyncStorage.setItem(THREAD_SORT_MODE_STORAGE_KEY, mode);
}

/**
 * 前回選択したスレッド一覧の表示種別を読み込む。
 * @returns 現在の板または閲覧履歴。不正値と未保存時は現在の板。
 */
export async function loadThreadListView(): Promise<ThreadListView> {
  const value = await AsyncStorage.getItem(THREAD_LIST_VIEW_STORAGE_KEY);
  return value === "history" ? "history" : "board";
}

/**
 * スレッド一覧で選択された表示種別を端末へ保存する。
 * @param view 保存する現在の板または閲覧履歴。
 */
export async function saveThreadListView(view: ThreadListView): Promise<void> {
  await AsyncStorage.setItem(THREAD_LIST_VIEW_STORAGE_KEY, view);
}
