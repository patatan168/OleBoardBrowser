/** WebのAA用フォントはグローバルCSSで配信する。 */

/** CSSがフォントを適用するため、静的描画とブラウザーの初回描画を同じ状態で開始する。 */
export function useAppFontReady(): boolean {
  return true;
}
