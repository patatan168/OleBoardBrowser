/** ボタンなどの装飾SVGを、各プラットフォームの読み上げ対象から外す。 */
import { Platform } from "react-native";
import Svg, { type SvgProps } from "react-native-svg";

const hiddenProps = Platform.OS === "web" ? { "aria-hidden": true } : { accessibilityElementsHidden: true };

/** アクセシビリティ名を親の操作要素が持つ装飾SVGを描画する。 */
export function DecorativeSvg(props: SvgProps) {
  return <Svg {...props} {...hiddenProps} />;
}
