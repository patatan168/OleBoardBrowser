import type { ComponentProps, ReactNode } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import { ResponseFlickGestureSurface } from "./ResponseFlickGestureSurface";

type Props = Pick<
  ComponentProps<typeof ResponseFlickGestureSurface>,
  "onLongPressStart" | "onLongPressMove" | "onLongPressEnd" | "onLongPressCancel"
> & {
  indent: number;
  children: ReactNode;
  onLayout?: (event: LayoutChangeEvent) => void;
};

/** 字下げ幅だけを行の全高で長押し可能にする。ポップアップの座標は外側の行で測る。 */
export function ResponseTreeIndent({ indent, children, onLayout, ...flick }: Props) {
  return (
    <View onLayout={onLayout} style={{ paddingLeft: indent }}>
      <ResponseFlickGestureSurface
        {...flick}
        style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: indent }}
      />
      {children}
    </View>
  );
}
