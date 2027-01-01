import type { MediaDisplaySettings } from "./mediaSettings";

export type SafetyResult = {
  gore: number;
  adult: number;
};

/** 有効な分類ごとに固定のしきい値で非表示の理由を返す。 */
export function hiddenImageReason(result: SafetyResult | null, settings: MediaDisplaySettings) {
  if (!result) return settings.hideUnclassified ? "判定できません" : null;
  if (settings.hideGore && result.gore >= 0.4) return "グロ画像の可能性";
  if (settings.hideAdult && result.adult >= 0.5) return "アダルト画像の可能性";
  return null;
}
