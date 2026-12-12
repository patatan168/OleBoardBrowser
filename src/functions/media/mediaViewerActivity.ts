import { useSyncExternalStore } from "react";

const activeViewerOwners = new Set<symbol>();
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return activeViewerOwners.size > 0;
}

/**
 * メディア一覧ごとの全画面ビューア表示状態を、同じ実行環境の全一覧へ共有する。
 * @param owner 一覧インスタンスを識別する値。
 * @param active 全画面ビューアを表示している場合はtrue。
 */
export function setMediaViewerActive(owner: symbol, active: boolean) {
  const changed = active ? !activeViewerOwners.has(owner) : activeViewerOwners.has(owner);
  if (!changed) return;
  if (active) activeViewerOwners.add(owner);
  else activeViewerOwners.delete(owner);
  emitChange();
}

/** 全画面ビューアが1つでも表示中か購読し、一覧のバックグラウンド取得停止に使う。 */
export function useMediaViewerActive() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
