export type MediaSwipeDirection = -1 | 1;

/** メディア切替として扱う最小移動距離。 */
export const MEDIA_SWIPE_DISTANCE = 48;

/** メディア切替として扱う最小横速度。 */
export const MEDIA_SWIPE_VELOCITY = 500;

/**
 * 1本指の移動量と速度から、前後どちらのメディアへ移動するか判定する。
 * 縦移動が優勢な操作は動画操作や画面操作を優先して無視する。
 */
export function getMediaSwipeDirection(
  translationX: number,
  translationY: number,
  velocityX: number,
  velocityY: number,
): MediaSwipeDirection | null {
  "worklet";
  const horizontalDistance = Math.abs(translationX);
  const verticalDistance = Math.abs(translationY);
  const horizontalVelocity = Math.abs(velocityX);
  const verticalVelocity = Math.abs(velocityY);
  const hasHorizontalDistance =
    horizontalDistance >= MEDIA_SWIPE_DISTANCE && horizontalDistance > verticalDistance * 1.2;
  const hasHorizontalVelocity =
    horizontalVelocity >= MEDIA_SWIPE_VELOCITY && horizontalVelocity > verticalVelocity * 1.2;
  if (!hasHorizontalDistance && !hasHorizontalVelocity) return null;
  const directionSource = hasHorizontalDistance ? translationX : velocityX;
  return directionSource < 0 ? 1 : -1;
}
