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

/** 未知のプラットフォームでは削除対象を持たない。 */
export async function clearAnimatedImageOriginalDiskCache() {}
