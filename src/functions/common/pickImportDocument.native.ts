/** ネイティブのファイル選択、容量検査とキャッシュコピーの後始末を管理する。 */
import * as DocumentPicker from "expo-document-picker";
import { File, FileMode } from "expo-file-system";
import { assertImportFileSize } from "./importFileSizePolicy";
import type { ImportDocument } from "./pickImportDocument";

/** 実サイズを確認できないコピーは、小分けに読み上限を超えた時点で停止する。 */
async function readUnmeasuredFile(file: File, maximumBytes: number, sizeError: string) {
  const handle = file.open(FileMode.ReadOnly);
  try {
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const chunk = await handle.readBytes(Math.min(256 * 1024, maximumBytes - length + 1));
      if (!chunk.length) break;
      length += chunk.length;
      assertImportFileSize(length, maximumBytes, sizeError);
      chunks.push(chunk);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  } finally {
    handle.close();
  }
}

/** 申告サイズとアプリ専用コピーの実サイズを検証し、読込後にコピーを削除する。 */
export async function pickImportDocument(
  type: string | string[],
  maximumBytes: number,
  sizeError: string,
): Promise<ImportDocument | null> {
  const result = await DocumentPicker.getDocumentAsync({ type, copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const file = new File(asset.uri);
  try {
    assertImportFileSize(asset.size, maximumBytes, sizeError);
    const size = file.size;
    assertImportFileSize(size, maximumBytes, sizeError);
    const bytes =
      Number.isFinite(size) && size > 0 ? await file.bytes() : await readUnmeasuredFile(file, maximumBytes, sizeError);
    assertImportFileSize(bytes.byteLength, maximumBytes, sizeError);
    return { name: asset.name, bytes };
  } finally {
    if (file.exists) file.delete();
  }
}
