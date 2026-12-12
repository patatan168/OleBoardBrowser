/** 端末RAMに応じたスレッドの実行時キャッシュ上限を決める。 */
const GIBIBYTE = 1024 ** 3;

/** RAMが不明な端末では控えめな上限を使い、最大4スレッドまで保持する。 */
export function getThreadMemoryCacheLimit(memoryBytes: number | null): number {
  if (memoryBytes === null || !Number.isFinite(memoryBytes)) return 2;
  if (memoryBytes < 4 * GIBIBYTE) return 1;
  if (memoryBytes < 6 * GIBIBYTE) return 2;
  if (memoryBytes < 8 * GIBIBYTE) return 3;
  return 4;
}

let configuredThreadMemoryCacheLimit = 4;

/** アプリ起動時に端末RAMから共通上限を設定する。 */
export function configureThreadMemoryCacheLimit(memoryBytes: number | null): void {
  configuredThreadMemoryCacheLimit = getThreadMemoryCacheLimit(memoryBytes);
}

/** 現在の端末に設定されたキャッシュ上限を返す。 */
export function getConfiguredThreadMemoryCacheLimit(): number {
  return configuredThreadMemoryCacheLimit;
}
