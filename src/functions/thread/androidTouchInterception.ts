import { requireOptionalNativeModule } from "expo-modules-core";
import { findNodeHandle, Platform } from "react-native";

type AndroidTouchInterceptionModule = {
  disallowAncestorInterception: (viewTag: number) => void;
};

const nativeModule =
  Platform.OS === "android"
    ? requireOptionalNativeModule<AndroidTouchInterceptionModule>("AndroidTouchInterception")
    : null;

/** 長押し後の移動を祖先ScrollViewが横取りしないよう、現在のタッチ列だけinterceptを禁止する。 */
export function disallowAndroidAncestorTouchInterception(target: unknown): void {
  if (!nativeModule) return;
  const viewTag = findNodeHandle(target as Parameters<typeof findNodeHandle>[0]);
  if (typeof viewTag !== "number" || !Number.isSafeInteger(viewTag) || viewTag <= 0) return;
  nativeModule?.disallowAncestorInterception(viewTag);
}
