import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from "expo-network";
import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";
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
  const [deferState, setDeferState] = useState(() => ({
    deferred: shouldDeferMediaPreviewsOnCellular(enabled, Platform.OS, undefined),
    enabled,
  }));

  useEffect(() => {
    const simulatedType = resolveMediaPreviewNetworkType(undefined, simulateCellularNetwork);
    const apply = (type?: string) => {
      setDeferState((current) => reduceMediaPreviewDeferState(current, enabled, Platform.OS, type));
    };
    if (!enabled || simulateCellularNetwork) {
      apply(simulatedType);
      return;
    }

    const web = Platform.OS === "web";
    let active = false;
    let disposed = false;
    type Check = { notification?: NetworkState };
    let pending: Check | undefined;

    /** 復帰中の通知と照会結果が食い違う場合だけ一度再確認し、再度の不一致では保留する。 */
    const refresh = async (retry = true) => {
      const check: Check = {};
      pending = check;
      let state: NetworkState;
      try {
        state = await getNetworkStateAsync();
      } catch {
        state = {};
      }
      if (pending !== check) return;
      pending = undefined;
      if (
        check.notification &&
        shouldDeferMediaPreviewsOnCellular(true, Platform.OS, state.type) !==
          shouldDeferMediaPreviewsOnCellular(true, Platform.OS, check.notification.type)
      ) {
        if (retry) void refresh(false);
        return;
      }
      apply(state.type);
    };

    const handleAppStateChange = (appState: typeof AppState.currentState) => {
      const nextActive = appState === "active";
      if (disposed || nextActive === active) return;
      active = nextActive;
      if (active) void refresh();
      else {
        pending = undefined;
        apply();
      }
    };

    const networkSubscription = addNetworkStateListener((state) => {
      if (!active) return;
      if (pending && !web) {
        pending.notification = state;
        return;
      }
      // Webでは初回問い合わせより後に届いた通知を優先する。
      pending = undefined;
      apply(state.type);
    });
    const subscription = web ? undefined : AppState.addEventListener("change", handleAppStateChange);
    apply();
    handleAppStateChange(web ? "active" : AppState.currentState);
    return () => {
      active = false;
      disposed = true;
      pending = undefined;
      networkSubscription.remove();
      subscription?.remove();
    };
  }, [enabled, simulateCellularNetwork]);

  if (simulateCellularNetwork) {
    return shouldDeferMediaPreviewsOnCellular(enabled, Platform.OS, resolveMediaPreviewNetworkType(undefined, true));
  }
  return deferState.enabled === enabled
    ? deferState.deferred
    : shouldDeferMediaPreviewsOnCellular(enabled, Platform.OS, undefined);
}
