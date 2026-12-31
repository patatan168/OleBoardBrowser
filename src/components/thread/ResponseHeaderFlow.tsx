/** 名前・識別子と件数・日時を、まとまり単位で横に並べて折り返す。 */
import { Children, Fragment, isValidElement, type ReactNode } from "react";
import { type StyleProp, StyleSheet, Text, type TextProps, View, type ViewStyle } from "react-native";
import { getResponseHeaderBlockGap } from "@/functions/thread/responseHeaderFlow";
import { ConfiguredLongPressText } from "./ConfiguredLongPressText";
import { useViewHeightMeasurement } from "./useViewHeightMeasurement";

type HeaderTextProps = Parameters<typeof ConfiguredLongPressText>[0];

/** 一覧からは中間のText要素を作らず、表示する文字と操作を直接受け取る。 */
export type ResponseHeaderField = Pick<
  HeaderTextProps,
  "style" | "accessibilityRole" | "accessibilityLabel" | "onPress" | "nestedLongPress" | "children"
> & { slot: string; handlesOwnLongPress?: boolean };

type Props = Omit<Parameters<typeof ConfiguredLongPressText>[0], "style" | "onLayout"> & {
  /** Androidの親が長押しを受ける行では、短押しのない文字を通常のTextにする。 */
  parentHandlesLongPress?: boolean;
  fields?: readonly ResponseHeaderField[];
  keepNumberWithNext?: boolean;
  /** 一覧では確定済みの文字サイズを使い、各レスのスタイル展開を省く。 */
  headerFontSize?: number;
  onHeightChange?: (height: number) => void;
  textStyle?: TextProps["style"];
  style?: StyleProp<ViewStyle>;
};

/** 強調や別名バッジを含まない番号・ID・件数は、一つの文字列としてnativeに渡す。 */
function compactHeaderText(children: ReactNode) {
  if (!Array.isArray(children)) return children;
  let text = "";
  for (const child of children) {
    if (child == null || typeof child === "boolean") continue;
    if (typeof child !== "string" && typeof child !== "number") return children;
    text += child;
  }
  return text;
}

/** Fragmentを境界にせず、隣接する文字列を結合して表示ブロックを取り出す。 */
function collectBlocks(children: ReactNode): { key: string; node: ReactNode }[] {
  const blocks: { key: string; node: ReactNode }[] = [];
  let text = "";
  const flushText = () => {
    if (text.trim()) blocks.push({ key: `text:${text.trim()}`, node: text.trim() });
    text = "";
  };
  const visit = (nodes: ReactNode, path: string) => {
    Children.forEach(nodes, (node, index) => {
      if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment) {
        visit(node.props.children, `${path}/${node.key ?? index}`);
      } else if (typeof node === "string" || typeof node === "number") {
        text += node;
      } else if (node !== null && node !== undefined && typeof node !== "boolean") {
        flushText();
        blocks.push({ key: `${path}/${isValidElement(node) ? (node.key ?? index) : index}`, node });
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
  fields,
  keepNumberWithNext,
  headerFontSize,
  parentHandlesLongPress,
  onHeightChange,
  style,
  textStyle,
  ...textProps
}: Props) {
  const fontSize = headerFontSize ?? StyleSheet.flatten(textStyle)?.fontSize ?? 12;
  const measurement = useViewHeightMeasurement(onHeightChange);
  const gap = getResponseHeaderBlockGap(fontSize);
  const blocks: ReactNode[] = [];
  const addText = (key: string, props: HeaderTextProps, handlesOwnLongPress = false) => {
    const blockStyle = keepNumberWithNext && blocks.length === 1 ? styles.followingNumber : styles.block;
    const content = compactHeaderText(props.children);
    const onPress = props.onPress ?? textProps.onPress;
    const style = [textStyle, props.style, blockStyle];
    if (parentHandlesLongPress && !onPress && !handlesOwnLongPress) {
      blocks.push(
        <Text key={key} accessibilityLabel={props.accessibilityLabel} style={style}>
          {content}
        </Text>,
      );
    } else {
      const childProps = fields
        ? {
            accessibilityRole: props.accessibilityRole,
            accessibilityLabel: props.accessibilityLabel,
            nestedLongPress: props.nestedLongPress,
          }
        : props;
      blocks.push(
        <ConfiguredLongPressText
          {...textProps}
          {...childProps}
          key={key}
          onPress={onPress}
          onLongPress={props.onLongPress ?? textProps.onLongPress}
          style={style}
        >
          {content}
        </ConfiguredLongPressText>,
      );
    }
  };
  if (fields) {
    for (const field of fields) addText(field.slot, field, field.handlesOwnLongPress);
  } else {
    for (const { node, key } of collectBlocks(children)) {
      if (isValidElement<HeaderTextProps>(node) && (node.type === Text || node.type === ConfiguredLongPressText)) {
        addText(key, node.props);
      } else {
        addText(key, { children: node }, true);
      }
    }
  }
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
