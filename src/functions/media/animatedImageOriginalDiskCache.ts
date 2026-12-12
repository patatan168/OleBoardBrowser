/** 未知のプラットフォームでは保存済み原本を持たない。 */
export function getCachedAnimatedImageOriginalFileUri(_url: string) {
  return null;
}

/** 未知のプラットフォームではストリーム保存先を作らない。 */
export function getAnimatedImageOriginalCacheTargetUri(_url: string) {
  return null;
}

/** 未知のプラットフォームではネイティブ原本キャッシュを使わない。 */
export async function getAnimatedImageOriginalFileUri(_url: string) {
  return null;
}

/** 未知のプラットフォームではビュアー用原本を取得しない。 */
export async function acquireAnimatedImageOriginalFileUri(_url: string) {
  return null;
}

/** 未知のプラットフォームではビュアー利用状態を持たない。 */
export function releaseAnimatedImageOriginalFileUri(_url: string) {}

/** 未知のプラットフォームでは静止生成を待機させない。 */
export async function waitForAnimatedImageViewerRelease(_url: string) {}

/** 未知のプラットフォームでは削除対象を持たない。 */
export async function clearAnimatedImageOriginalDiskCache() {}
