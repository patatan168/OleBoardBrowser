/** 通常レスとポップアップで本文の文字設定・配色を共有する。 */
import type { TextStyle } from "react-native";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";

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
