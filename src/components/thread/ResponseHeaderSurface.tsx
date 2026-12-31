/** 通常レスとポップアップで、ヘッダー余白の入力経路を揃える。 */
import type { ReactNode } from "react";
import { Platform, type StyleProp, View, type ViewStyle } from "react-native";
import type { ResponseActionFlickPointerInput } from "@/functions/thread/responseActionFlick";
import { ResponseHeaderFlickBackground } from "./ResponseFlickGestureSurface";
import { ResponseLongPressSurface } from "./ResponseLongPressSurface";
import type { useResponseLongPressFlick } from "./useResponseLongPressFlick";

export const HEADER_HANDLES_LONG_PRESS = Platform.OS === "android";

type Props = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onLongPressStart: (event: ResponseActionFlickPointerInput) => void;
  flick: Pick<ReturnType<typeof useResponseLongPressFlick>, "move" | "finish" | "cancel">;
};

/** Androidでは文字・余白ともに行のResponderが移動と離指を追跡し、パレット表示時のPanの取消を避ける。 */
export function ResponseHeaderSurface({ children, style, onLongPressStart, flick }: Props) {
  if (HEADER_HANDLES_LONG_PRESS) {
    return (
      <ResponseLongPressSurface
        style={style}
        onLongPress={(event) => {
          if (event) onLongPressStart(event);
        }}
      >
        {children}
      </ResponseLongPressSurface>
    );
  }
  return (
    <View style={style}>
      <ResponseHeaderFlickBackground
        onLongPressStart={onLongPressStart}
        onLongPressMove={flick.move}
        onLongPressEnd={flick.finish}
        onLongPressCancel={flick.cancel}
      />
      {children}
    </View>
  );
}
