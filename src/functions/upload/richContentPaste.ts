export type PastedImage = {
  viewTag: number;
  uri: string;
  mimeType: string;
  fileName: string;
  fileSize: number;
};

export type PastedImageError = {
  viewTag: number;
  message: string;
};

type Listeners = {
  onImage: (image: PastedImage) => void;
  onError: (error: PastedImageError) => void;
};

/** Android以外では本文入力欄への画像貼り付け拡張を行わない。 */
export async function attachRichContentPaste(_viewTag: number): Promise<void> {}

/** Android以外では画像貼り付け拡張の解除処理を行わない。 */
export async function detachRichContentPaste(_viewTag: number): Promise<void> {}

/** Android以外では画像貼り付けイベントを購読しない。 */
export function addRichContentPasteListeners(_listeners: Listeners): () => void {
  return () => undefined;
}
