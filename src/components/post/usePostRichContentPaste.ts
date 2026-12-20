/** Androidの画像貼り付け受信を、投稿フォームの入力欄と添付処理へ接続する。 */
import { type RefObject, useCallback, useEffect, useRef } from "react";
import { Alert, findNodeHandle, Platform, type TextInput } from "react-native";
import {
  addRichContentPasteListeners,
  attachRichContentPaste,
  detachRichContentPaste,
} from "@/functions/upload/richContentPaste";
import type { ImageUploadPanelHandle } from "./ImageUploadPanel";

type RichContentPasteOptions = {
  enabled: boolean;
  disabled: boolean;
  messageInputRef: RefObject<React.ComponentRef<typeof TextInput> | null>;
  imageUploadRef: RefObject<ImageUploadPanelHandle | null>;
};

/**
 * 対象欄に届いた画像だけを添付へ渡し、画面を閉じたときに購読を解除する。
 * @param options 表示・同意による有効状態、練習時の無効化、入力欄と添付欄の参照。
 * @returns ネイティブ入力欄の生成時に呼ぶ接続処理。
 */
export function usePostRichContentPaste({
  enabled,
  disabled,
  messageInputRef,
  imageUploadRef,
}: RichContentPasteOptions) {
  const richContentPasteViewTagRef = useRef<number | null>(null);
  /** ネイティブ本文欄の生成後に、Android標準の画像貼り付け受信を接続する。 */
  const attachMessageInputRichContentPaste = useCallback(() => {
    if (Platform.OS !== "android" || disabled) return;
    const viewTag = findNodeHandle(messageInputRef.current) ?? null;
    if (viewTag === null || richContentPasteViewTagRef.current === viewTag) return;
    const previousViewTag = richContentPasteViewTagRef.current;
    richContentPasteViewTagRef.current = viewTag;
    if (previousViewTag !== null) void detachRichContentPaste(previousViewTag).catch(() => undefined);
    void attachRichContentPaste(viewTag).catch((reason: unknown) => {
      console.warn("画像貼り付けを本文入力欄へ接続できませんでした", reason);
      if (richContentPasteViewTagRef.current === viewTag) richContentPasteViewTagRef.current = null;
    });
  }, [disabled, messageInputRef]);

  useEffect(() => {
    if (!enabled || Platform.OS !== "android" || disabled) return;
    let active = true;
    const removeListeners = addRichContentPasteListeners({
      onImage: (image) => {
        if (!active || image.viewTag !== richContentPasteViewTagRef.current) return;
        imageUploadRef.current?.uploadPastedImage(image);
      },
      onError: (error) => {
        if (!active || error.viewTag !== richContentPasteViewTagRef.current) return;
        Alert.alert("画像を貼り付けられません", error.message);
      },
    });
    attachMessageInputRichContentPaste();
    return () => {
      active = false;
      removeListeners();
      const viewTag = richContentPasteViewTagRef.current;
      richContentPasteViewTagRef.current = null;
      if (viewTag !== null) void detachRichContentPaste(viewTag).catch(() => undefined);
    };
  }, [attachMessageInputRichContentPaste, enabled, disabled, imageUploadRef]);

  return attachMessageInputRichContentPaste;
}
