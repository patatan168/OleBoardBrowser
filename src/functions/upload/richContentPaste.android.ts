import { type EventSubscription, NativeModule, requireNativeModule } from "expo-modules-core";
import type { PastedImage, PastedImageError } from "@/functions/upload/richContentPaste";

type RichContentPasteEvents = {
  onImagePaste: (event: PastedImage) => void;
  onImagePasteError: (event: PastedImageError) => void;
};

declare class AndroidRichContentPasteModule extends NativeModule<RichContentPasteEvents> {
  attachAsync(viewTag: number): Promise<void>;
  detachAsync(viewTag: number): Promise<void>;
}

const nativeModule = requireNativeModule<AndroidRichContentPasteModule>("AndroidRichContentPaste");

/** 本文入力欄へAndroid標準の画像貼り付け受信を追加する。 */
export function attachRichContentPaste(viewTag: number): Promise<void> {
  return nativeModule.attachAsync(viewTag);
}

/** 本文入力欄から画像貼り付け受信を解除する。 */
export function detachRichContentPaste(viewTag: number): Promise<void> {
  return nativeModule.detachAsync(viewTag);
}

/** ネイティブで受け取った画像またはエラーを購読する。 */
export function addRichContentPasteListeners(listeners: {
  onImage: (image: PastedImage) => void;
  onError: (error: PastedImageError) => void;
}): () => void {
  const subscriptions: EventSubscription[] = [
    nativeModule.addListener("onImagePaste", listeners.onImage),
    nativeModule.addListener("onImagePasteError", listeners.onError),
  ];
  return () => {
    for (const subscription of subscriptions) subscription.remove();
  };
}

export type { PastedImage, PastedImageError } from "@/functions/upload/richContentPaste";
