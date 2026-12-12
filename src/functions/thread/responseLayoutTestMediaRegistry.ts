type TestMedia = Readonly<{ uri: string; byteLength: number }>;
const registeredMedia = new Map<string, TestMedia>();

/** 検証中の架空URLだけを自作の端末内素材へ対応付け、解除処理を返す。 */
export function registerResponseLayoutTestMedia(entries: readonly (readonly [string, TestMedia])[]) {
  registeredMedia.clear();
  for (const [url, media] of entries) registeredMedia.set(url, media);
  return () => registeredMedia.clear();
}

/** 通常の通信先は変更せず、現在の検証素材だけを解決する。 */
export function getResponseLayoutTestMedia(url: string) {
  return registeredMedia.get(url);
}
