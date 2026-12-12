/** Android以外の環境で使用するアニメーション画像Viewの代替実装。 */
import type { AndroidAnimatedImageProps } from "./AndroidAnimatedImage.types";

export type { AndroidAnimatedImageProps } from "./AndroidAnimatedImage.types";

/** Android以外では専用アニメーション画像Viewを使用しない。 */
export function AndroidAnimatedImage(_props: AndroidAnimatedImageProps) {
  return null;
}
