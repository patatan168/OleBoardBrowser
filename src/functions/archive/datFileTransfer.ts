/** アーカイブのDATをファイル選択・保存機能へ渡す。 */

import {
  downloadGeneratedFile,
  downloadGeneratedFiles,
  type GeneratedFileDownloadItem,
} from "@/functions/common/generatedFileDownload";
import { MAX_DAT_IMPORT_BYTES } from "@/functions/common/importFileSizePolicy";
import { pickImportDocument } from "@/functions/common/pickImportDocument";

export type ImportedDatFile = { name: string; bytes: Uint8Array };

const DAT_IMPORT_SIZE_ERROR = "25MBを超えるDATファイルはインポートできません";

/** ファイル選択後に保存元の名前とDATバイト列を読み込み、容量を読込前後で検証する。 */
export function pickDatFile(): Promise<ImportedDatFile | null> {
  return pickImportDocument(
    "*/*",
    MAX_DAT_IMPORT_BYTES,
    DAT_IMPORT_SIZE_ERROR,
    "この環境ではDATファイルを読み込めません",
  );
}

/** DATバイト列を元のファイル名で端末またはブラウザーへ書き出す。 */
export function downloadDatFile(bytes: Uint8Array, fileName: string) {
  return downloadGeneratedFile(bytes, fileName, "application/octet-stream");
}

/** 指定のDATを1回の保存操作で順次書き出す。 */
export function downloadDatFiles(files: readonly GeneratedFileDownloadItem[]) {
  return downloadGeneratedFiles(files);
}
