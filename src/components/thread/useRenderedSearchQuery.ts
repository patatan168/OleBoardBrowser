/** 検索欄からレス一覧への検索語の反映時期を制御する。 */
import { useDeferredValue, useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

const ANDROID_SEARCH_SETTLE_DELAY = 90;
const ANDROID_SEARCH_BATCH_DELAY = 32;

/** Androidでは入力変更から直接待機し、連続入力中は最後の検索だけを実行する。 */
function useAndroidSearchQuery(query: string) {
  const [settledQuery, setSettledQuery] = useState(query);
  const previousQuery = useRef(query);
  useEffect(() => {
    const previous = previousQuery.current;
    previousQuery.current = query;
    const trimmed = query.trim();
    if (!trimmed) {
      setSettledQuery(query);
      return;
    }
    // 空欄に複数文字がまとめて入ったときだけ短縮する。サロゲートペア1組は1文字。
    const batch = !previous.trim() && trimmed.length > ((trimmed.codePointAt(0) ?? 0) > 0xffff ? 2 : 1);
    const delay = batch ? ANDROID_SEARCH_BATCH_DELAY : ANDROID_SEARCH_SETTLE_DELAY;
    const timer = setTimeout(() => setSettledQuery(query), delay);
    return () => clearTimeout(timer);
  }, [query]);
  return settledQuery;
}

const useDelayedQuery: (query: string) => string = Platform.OS === "android" ? useAndroidSearchQuery : useDeferredValue;

/**
 * 入力中は一覧の再描画を遅らせ、検索解除は即座に反映する。
 * @param query 入力欄の現在値。
 * @returns 一覧の絞り込みに利用する検索語。
 */
export function useRenderedSearchQuery(query: string) {
  const delayedQuery = useDelayedQuery(query);
  return query.trim() ? delayedQuery : query;
}
