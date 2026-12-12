import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from "expo-network";
import { useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus, Platform } from "react-native";
import {
  reduceMediaPreviewDeferState,
  resolveMediaPreviewNetworkType,
  shouldDeferMediaPreviewsOnCellular,
} from "@/functions/media/mediaPreviewNetworkPolicy";

/**
 * 携帯回線での自動プレビュー取得を保留する。
 * バックグラウンド移行時に回線状態を未確定へ戻し、復帰後の再確認が終わるまで取得を許可しない。
 * @param enabled 携帯回線でサムネイルを取得しない設定。
 * @param simulateCellularNetwork 開発者検証で実回線を携帯回線として扱う場合はtrue。
 * @returns 現在プレビュー取得を保留すべき場合はtrue。
 */
export function useDeferMediaPreviewsOnCellular(enabled: boolean, simulateCellularNetwork = false) {
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const foregroundRefreshRevisionRef = useRef(0);
  const foregroundRefreshPendingRef = useRef(false);
  const [deferState, setDeferState] = useState(() => ({
    deferred: shouldDeferMediaPreviewsOnCellular(enabled, Platform.OS, undefined),
    enabled,
  }));

  useEffect(() => {
    let mounted = true;

    /** 同じ取得保留状態の回線通知では、レス一覧を再描画しない。 */
    const applyNetworkState = (networkState: NetworkState) => {
      setDeferState((current) => reduceMediaPreviewDeferState(current, enabled, Platform.OS, networkState.type));
    };

    if (simulateCellularNetwork) {
      setDeferState((current) =>
        reduceMediaPreviewDeferState(current, enabled, Platform.OS, resolveMediaPreviewNetworkType(undefined, true)),
      );
      return () => {
        mounted = false;
        foregroundRefreshRevisionRef.current += 1;
      };
    }

    /** 現在の回線を取得し、より新しい復帰処理が始まっていなければ反映する。 */
    const refreshNetworkState = (refreshRevision: number) => {
      void getNetworkStateAsync()
        .then((networkState) => {
          if (!mounted || foregroundRefreshRevisionRef.current !== refreshRevision) return;
          foregroundRefreshPendingRef.current = false;
          applyNetworkState(networkState);
        })
        .catch(() => {
          if (!mounted || foregroundRefreshRevisionRef.current !== refreshRevision) return;
          foregroundRefreshPendingRef.current = false;
        });
    };

    const networkSubscription = addNetworkStateListener((networkState) => {
      if (Platform.OS !== "web" && (appStateRef.current !== "active" || foregroundRefreshPendingRef.current)) return;
      applyNetworkState(networkState);
    });

    if (Platform.OS === "web") {
      foregroundRefreshRevisionRef.current += 1;
      refreshNetworkState(foregroundRefreshRevisionRef.current);
      return () => {
        mounted = false;
        foregroundRefreshRevisionRef.current += 1;
        networkSubscription.remove();
      };
    }

    /** 復帰ごとに古い回線判定を破棄し、現在の回線種別を明示的に再取得する。 */
    const handleAppStateChange = (appState: AppStateStatus) => {
      appStateRef.current = appState;
      foregroundRefreshRevisionRef.current += 1;
      const refreshRevision = foregroundRefreshRevisionRef.current;
      foregroundRefreshPendingRef.current = true;
      applyNetworkState({});
      if (appState !== "active") return;
      refreshNetworkState(refreshRevision);
    };

    const subscription = AppState.addEventListener("change", handleAppStateChange);
    handleAppStateChange(AppState.currentState);
    return () => {
      mounted = false;
      foregroundRefreshRevisionRef.current += 1;
      networkSubscription.remove();
      subscription.remove();
    };
  }, [enabled, simulateCellularNetwork]);

  if (simulateCellularNetwork) {
    return shouldDeferMediaPreviewsOnCellular(enabled, Platform.OS, resolveMediaPreviewNetworkType(undefined, true));
  }
  return deferState.enabled === enabled
    ? deferState.deferred
    : shouldDeferMediaPreviewsOnCellular(enabled, Platform.OS, undefined);
}
