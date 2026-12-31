import type { MediaDisplaySettings } from "./mediaSettings";

export type SafetyResult = {
  gore: number;
  adult: number;
};

/** 注意返信があるときだけグロ判定の閾値を下げる。 */
export function hiddenImageReason(result: SafetyResult | null, settings: MediaDisplaySettings, warnings: number) {
  if (!result) return settings.hideUnclassified ? "判定できません" : null;
  const goreThreshold = warnings > 0 ? 0.4 : 0.5;
  if (settings.hideGore && result.gore >= goreThreshold) return "グロ画像の可能性";
  if (settings.hideAdult && result.adult >= 0.5) return "アダルト画像の可能性";
  return null;
}
