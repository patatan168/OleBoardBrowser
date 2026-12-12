export const VISUAL_CORRECTION_FORCE_THRESHOLD = 2.5;

const VISUAL_CORRECTION_EASING = 0.3;
const VISUAL_CORRECTION_MAX_STEP = 1.5;
const VISUAL_CORRECTION_MIN_STEP = 0.25;
const VISUAL_CORRECTION_EPSILON = 0.5;

/**
 * 論理上の高さ補正へ表示値を少しずつ近づけ、微小な座標変化を複数フレームへ分散する。
 * @param current 現在描画している補正量。
 * @param target 論理上確定した補正量。
 * @returns 次の描画フレームで使用する補正量。
 */
export function getNextVisualCorrectionDebt(current: number, target: number) {
  const remaining = target - current;
  const absoluteRemaining = Math.abs(remaining);
  if (absoluteRemaining <= VISUAL_CORRECTION_EPSILON) return target;
  const distance = Math.min(
    absoluteRemaining,
    VISUAL_CORRECTION_MAX_STEP,
    Math.max(VISUAL_CORRECTION_MIN_STEP, absoluteRemaining * VISUAL_CORRECTION_EASING),
  );
  return current + distance * Math.sign(remaining);
}

/** 大きな単発補正を遅延させず即時反映すべきか返す。 */
export function shouldApplyVisualCorrectionImmediately(delta: number) {
  return Math.abs(delta) >= VISUAL_CORRECTION_FORCE_THRESHOLD;
}

/**
 * ユーザースクロール終了時に、現在見えている補正だけをnative座標へ移して表示位置を保つ。
 *
 * @param physicalOffset 現在のnativeスクロール位置。
 * @param visualCorrectionDebt 画面へ反映済みの高さ補正量。
 * @param maximumOffset 補正を解消した後の最大スクロール位置。
 * @returns 表示位置を保ったまま高さ補正を0へ戻せるnative位置。
 */
export function resolveUserScrollCorrectionRebaseOffset(
  physicalOffset: number,
  visualCorrectionDebt: number,
  maximumOffset: number,
) {
  return Math.min(Math.max(0, maximumOffset), Math.max(0, physicalOffset + visualCorrectionDebt));
}
