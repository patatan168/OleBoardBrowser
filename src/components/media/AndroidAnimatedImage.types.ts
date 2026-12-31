import type { StyleProp, ViewStyle } from "react-native";
import type { AnimatedImageFormat } from "@/functions/media/animatedImageFormat";

/** Android専用Viewと代替実装が受け取る表示条件。 */
export type AndroidAnimatedImageProps = {
  autoplay?: boolean;
  format: AnimatedImageFormat;
  imageStyle?: Pick<ViewStyle, "filter">;
  onError?: () => void;
  style?: StyleProp<ViewStyle>;
  url: string;
};
