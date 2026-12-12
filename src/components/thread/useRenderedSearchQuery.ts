/** 検索欄からレス一覧への検索語の反映時期を制御する。 */
import { useDeferredValue, useEffect, useState } from "react";
import { Platform } from "react-native";
import { resolveThreadRenderedSearchQuery } from "@/functions/thread/threadSearchPosition";

const ANDROID_SEARCH_SETTLE_DELAY = 180;

/**
 * 検索欄からレス一覧への更新を遅延し、Androidでは入力中のIME操作を優先する。
 * @param query 入力欄の現在値。
 * @returns 一覧の絞り込みに利用する反映済みの検索語。
 * @remarks 入力が変わるか画面を破棄すると、前の検索語を反映するタイマーを解除する。
 */
export function useRenderedSearchQuery(query: string) {
  const deferredQuery = useDeferredValue(query);
  const [settledQuery, setSettledQuery] = useState(deferredQuery);

  useEffect(() => {
    if (Platform.OS !== "android") return;
    if (!deferredQuery.trim()) {
      setSettledQuery(deferredQuery);
      return;
    }
    const timer = setTimeout(() => setSettledQuery(deferredQuery), ANDROID_SEARCH_SETTLE_DELAY);
    return () => clearTimeout(timer);
  }, [deferredQuery]);

  return resolveThreadRenderedSearchQuery(query, deferredQuery, settledQuery, Platform.OS === "android");
}
