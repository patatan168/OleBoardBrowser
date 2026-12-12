/** 機能を備えたAndroidビルドにだけ、Expo Imageのサムネイル専用表示を渡す。 */

import type { ImageContentFit } from "expo-image";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

const imageModule =
  Platform.OS === "android"
    ? requireOptionalNativeModule<{ supportsAdaptiveThumbnailFit?: boolean }>("ExpoImage")
    : null;

export const nativeAdaptiveThumbnailFit =
  imageModule?.supportsAdaptiveThumbnailFit === true ? ("ole-adaptive-thumbnail" as ImageContentFit) : undefined;
