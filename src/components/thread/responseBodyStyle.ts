/** 通常レスとポップアップで本文の文字設定・配色を共有する。 */
import type { TextStyle } from "react-native";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";

/** スレッドではヘッダーがある場合だけ、本文との間隔を確保する。 */
export function getThreadBodyTopMargin(
  settings: Pick<InteractionSettings, "simpleResponseDisplay" | "responseBodyTopMargin">,
) {
  return settings.simpleResponseDisplay ? 0 : settings.responseBodyTopMargin;
}

/** AAの縮小率を求める際は先頭行のレス番号も表示幅に含める。 */
export function getAsciiArtMeasurementText(body: string, index: number, simple: boolean) {
  return simple ? `${index} ${body}` : body;
}

type BodySettings = Pick<
  InteractionSettings,
  "responseBodyFontSize" | "responseBodyLineHeight" | "responseBodyTopMargin"
>;

/** 本文の表示設定を解決する。分割本文の余白とAAの縮小は描画側で調整する。 */
export function createResponseBodyStyle(
  interactionSettings: BodySettings,
  isDark: boolean,
  primaryTextStyle?: TextStyle,
): TextStyle {
  return {
    fontSize: interactionSettings.responseBodyFontSize,
    lineHeight: interactionSettings.responseBodyLineHeight,
    marginTop: interactionSettings.responseBodyTopMargin,
    color: isDark ? "#e2e8f0" : "#1e293b",
    ...primaryTextStyle,
  };
}
