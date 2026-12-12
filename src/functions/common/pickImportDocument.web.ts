/** ブラウザーで選択されたファイルの容量を検証して取り込む。 */
import * as DocumentPicker from "expo-document-picker";
import { assertImportFileSize } from "./importFileSizePolicy";
import type { ImportDocument } from "./pickImportDocument";

/** 申告サイズとFileの実サイズを検査し、読み込み量にも上限を適用する。 */
export async function pickImportDocument(
  type: string | string[],
  maximumBytes: number,
  sizeError: string,
): Promise<ImportDocument | null> {
  const result = await DocumentPicker.getDocumentAsync({ type, multiple: false, base64: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const file = asset.file;
  if (!file) throw new Error("選択したファイルを読み取れませんでした");
  assertImportFileSize(asset.size, maximumBytes, sizeError);
  assertImportFileSize(file.size, maximumBytes, sizeError);
  const bytes = new Uint8Array(await file.slice(0, maximumBytes + 1).arrayBuffer());
  assertImportFileSize(bytes.byteLength, maximumBytes, sizeError);
  return { name: asset.name, bytes };
}
