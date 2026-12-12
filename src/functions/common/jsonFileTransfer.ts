/** 設定JSONの選択、容量検証、書き出しを管理する。 */

import { Platform } from "react-native";
import { downloadGeneratedFile } from "./generatedFileDownload";
import { assertImportFileSize, MAX_JSON_IMPORT_BYTES } from "./importFileSizePolicy";
import { pickImportDocument } from "./pickImportDocument";

const JSON_IMPORT_SIZE_ERROR = "8MBを超える設定ファイルはインポートできません";

/** 設定JSONを書き出し、ブラウザーには文字コードも指定する。 */
export function exportJsonFile(contents: string, fileName: string) {
  const mimeType = Platform.OS === "web" ? "application/json;charset=utf-8" : "application/json";
  return downloadGeneratedFile(contents, fileName, mimeType);
}

/** 選択した設定JSONを読み込み、申告サイズとUTF-8本文の実サイズを検証する。 */
export async function importJsonFile(): Promise<string | null> {
  const file = await pickImportDocument(
    ["application/json", "text/json", "text/plain"],
    MAX_JSON_IMPORT_BYTES,
    JSON_IMPORT_SIZE_ERROR,
    "この環境では設定ファイルを読み込めません",
  );
  if (!file) return null;
  const contents = new TextDecoder().decode(file.bytes);
  assertImportFileSize(new TextEncoder().encode(contents).byteLength, MAX_JSON_IMPORT_BYTES, JSON_IMPORT_SIZE_ERROR);
  return contents;
}
