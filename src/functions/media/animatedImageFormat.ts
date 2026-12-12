export type AnimatedImageFormat = "gif" | "apng" | "webp" | "avif";

/** Android以外では専用アニメーション画像経路を選ばない。 */
export async function detectAnimatedImageFormat(_url: string): Promise<AnimatedImageFormat | null> {
  return null;
}
