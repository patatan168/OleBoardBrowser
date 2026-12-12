/** 名前・識別子と件数・日時を、まとまり単位で横に並べて折り返す。 */
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { type StyleProp, StyleSheet, Text, type TextProps, View, type ViewStyle } from "react-native";
import { getResponseHeaderBlockGap } from "@/functions/thread/responseHeaderFlow";
import { ConfiguredLongPressText } from "./ConfiguredLongPressText";
import { useViewHeightMeasurement } from "./useViewHeightMeasurement";

type Props = Omit<Parameters<typeof ConfiguredLongPressText>[0], "style" | "onLayout"> & {
  keepNumberWithNext?: boolean;
  onHeightChange?: (height: number) => void;
  textStyle?: TextProps["style"];
  style?: StyleProp<ViewStyle>;
};

/** Fragmentを境界にせず、隣接する文字列を結合して表示ブロックを取り出す。 */
function collectBlocks(children: ReactNode): { key: string; node: ReactNode }[] {
  const blocks: { key: string; node: ReactNode }[] = [];
  let text = "";
  const flushText = () => {
    if (text.trim()) blocks.push({ key: `text:${text.trim()}`, node: text.trim() });
    text = "";
  };
  const visit = (nodes: ReactNode, path: string) => {
    Children.toArray(nodes).forEach((node) => {
      if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment) {
        visit(node.props.children, `${path}/${node.key}`);
      } else if (typeof node === "string" || typeof node === "number") {
        text += node;
      } else if (node !== null && node !== undefined && typeof node !== "boolean") {
        flushText();
        blocks.push({ key: `${path}/${isValidElement(node) ? node.key : "node"}`, node });
      }
    });
  };
  visit(children, "header");
  flushText();
  return blocks;
}

/**
 * 入りきらないブロックは次行へ送る。keepNumberWithNext指定時は番号の隣で次の項目を折り返す。
 * onHeightChangeへヘッダー全体の実測高を通知し、一覧の高さとスクロール位置を補正する。
 */
export function ResponseHeaderFlow({
  children,
  keepNumberWithNext,
  onHeightChange,
  style,
  textStyle,
  ...textProps
}: Props) {
  const fontSize = StyleSheet.flatten(textStyle)?.fontSize ?? 12;
  const measurement = useViewHeightMeasurement(onHeightChange);
  const gap = getResponseHeaderBlockGap(fontSize);
  const blocks = collectBlocks(children).map((block, index) => {
    const blockStyle = keepNumberWithNext && index === 1 ? styles.followingNumber : styles.block;
    if (
      isValidElement<TextProps>(block.node) &&
      (block.node.type === Text || block.node.type === ConfiguredLongPressText)
    ) {
      return (
        <ConfiguredLongPressText
          {...textProps}
          {...block.node.props}
          key={block.key}
          onPress={block.node.props.onPress ?? textProps.onPress}
          onLongPress={block.node.props.onLongPress ?? textProps.onLongPress}
          style={[textStyle, block.node.props.style, blockStyle]}
        />
      );
    }
    return (
      <ConfiguredLongPressText {...textProps} key={block.key} style={[textStyle, blockStyle]}>
        {block.node}
      </ConfiguredLongPressText>
    );
  });
  return (
    <View style={[styles.flow, { columnGap: gap }, style]} {...measurement}>
      {keepNumberWithNext && blocks.length >= 2 ? (
        <>
          <View pointerEvents="box-none" style={[styles.numberGroup, { columnGap: gap }]}>
            {blocks[0]}
            {blocks[1]}
          </View>
          {blocks.slice(2)}
        </>
      ) : (
        blocks
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", pointerEvents: "box-none" },
  numberGroup: { flexDirection: "row", alignItems: "flex-start", maxWidth: "100%" },
  followingNumber: { flexShrink: 1, minWidth: 0 },
  block: { maxWidth: "100%", flexShrink: 0 },
});
