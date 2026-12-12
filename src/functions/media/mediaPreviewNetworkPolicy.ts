const NATIVE_DEFERRED_NETWORK_TYPES = new Set<string | undefined>([undefined, "CELLULAR", "NONE", "UNKNOWN"]);

export type MediaPreviewDeferState = {
  deferred: boolean;
  enabled: boolean;
};

/**
 * 開発者検証中だけ、実際の接続種別を携帯回線へ置き換える。
 * @param networkType Expo Networkが返した実際の回線種別。
 * @param simulateCellularNetwork 疑似携帯回線を有効にする場合はtrue。
 * @returns メディア取得方針へ渡す回線種別。
 */
export function resolveMediaPreviewNetworkType(networkType: string | undefined, simulateCellularNetwork: boolean) {
  return simulateCellularNetwork ? "CELLULAR" : networkType;
}

/**
 * 携帯回線での自動取得を止めるため、現在の回線種別からプレビュー保留要否を返す。
 * ネイティブでは起動直後・バックグラウンド遷移中の未確定値も安全側で保留する。
 * @param enabled 携帯回線でサムネイルを取得しない設定。
 * @param platform 実行プラットフォーム。
 * @param networkType Expo Networkが返した回線種別。
 * @returns 自動プレビュー取得を保留する場合はtrue。
 */
export function shouldDeferMediaPreviewsOnCellular(
  enabled: boolean,
  platform: string,
  networkType: string | undefined,
) {
  if (!enabled) return false;
  // Webは接続中もUNKNOWNになるため、未確定値を保留対象に含めない。
  if (platform === "web") return networkType === "CELLULAR";
  return NATIVE_DEFERRED_NETWORK_TYPES.has(networkType);
}

/**
 * 回線種別を取得保留状態へ畳み込み、意味が変わらない通知では同じ参照を返す。
 * @param current 現在の取得保留状態。
 * @param enabled 携帯回線でサムネイルを取得しない設定。
 * @param platform 実行プラットフォーム。
 * @param networkType Expo Networkが返した回線種別。
 * @returns 次の取得保留状態。同値ならcurrentそのもの。
 */
export function reduceMediaPreviewDeferState(
  current: MediaPreviewDeferState,
  enabled: boolean,
  platform: string,
  networkType: string | undefined,
): MediaPreviewDeferState {
  const deferred = shouldDeferMediaPreviewsOnCellular(enabled, platform, networkType);
  return current.enabled === enabled && current.deferred === deferred ? current : { deferred, enabled };
}
