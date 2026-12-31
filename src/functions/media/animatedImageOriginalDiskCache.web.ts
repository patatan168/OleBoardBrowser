/** Webでは保存済みネイティブ原本を持たない。 */
export function getCachedAnimatedImageOriginalFileUri(_url: string) {
  return null;
}

/** Webではネイティブストリームの保存先を作らない。 */
export function getAnimatedImageOriginalCacheTargetUri(_url: string) {
  return null;
}

/** Webではブラウザの取得・キャッシュ経路を維持する。 */
export async function getAnimatedImageOriginalFileUri(_url: string) {
  return null;
}

/** Webではネイティブ原本キャッシュを持たない。 */
export async function clearAnimatedImageOriginalDiskCache() {}
