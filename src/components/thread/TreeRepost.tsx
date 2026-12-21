import { type ReactNode, useCallback, useRef } from "react";
import { View } from "react-native";
import type { ResponseBodyLayout } from "@/functions/thread/responseBodyVisibility";
import type { ResponseItemProps } from "./ResponseItem";

type BodyLayoutHandler = ResponseItemProps["onBodyLayout"];

/** 引用側のヘッダー変更は元レスの既読位置を上書きせず、その場で反映する。 */
export const applyRepostLayout: BodyLayoutHandler = (_number, _layout, _previous, apply) => {
  apply?.();
};

/** 引用と最初の新着を1セルに収め、引用の実測高を新着本文の位置に加える。 */
export function TreeRepost({
  quote,
  onBodyLayout,
  children,
}: {
  quote: ReactNode;
  onBodyLayout: BodyLayoutHandler;
  children: (handleLayout: BodyLayoutHandler) => ReactNode;
}) {
  const height = useRef<number | null>(null);
  const body = useRef<{ number: number; layout: ResponseBodyLayout } | null>(null);
  const handleLayout = useCallback<BodyLayoutHandler>(
    (number, layout, previous, apply) => {
      const offset = height.current;
      if (!layout) {
        body.current = null;
        onBodyLayout(number, null, undefined, apply);
        return;
      }
      if (offset === null) {
        if (!apply || apply()) body.current = { number, layout };
        return;
      }
      if (!apply) body.current = { number, layout };
      onBodyLayout(
        number,
        { ...layout, y: layout.y + offset },
        previous && { ...previous, y: previous.y + offset },
        apply &&
          (() => {
            if (!apply()) return false;
            if (body.current?.layout.y === previous?.y) body.current = { number, layout };
            return true;
          }),
      );
    },
    [onBodyLayout],
  );
  return (
    <>
      <View
        onLayout={(event) => {
          const next = event.nativeEvent.layout.height;
          const last = height.current;
          if (last === next) return;
          height.current = next;
          if (!body.current) return;
          const { number, layout } = body.current;
          onBodyLayout(
            number,
            { ...layout, y: layout.y + next },
            last === null ? undefined : { ...layout, y: layout.y + last },
          );
        }}
      >
        {quote}
      </View>
      {children(handleLayout)}
    </>
  );
}
