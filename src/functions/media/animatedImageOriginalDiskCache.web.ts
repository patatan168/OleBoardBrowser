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

/** Webではネイティブビュアー用原本を取得しない。 */
export async function acquireAnimatedImageOriginalFileUri(_url: string) {
  return null;
}

/** Webではネイティブビュアー利用状態を持たない。 */
export function releaseAnimatedImageOriginalFileUri(_url: string) {}

/** Webではブラウザ側のサムネイル生成を待機させない。 */
export async function waitForAnimatedImageViewerRelease(_url: string) {}

/** Webではネイティブ原本キャッシュを持たない。 */
export async function clearAnimatedImageOriginalDiskCache() {}
