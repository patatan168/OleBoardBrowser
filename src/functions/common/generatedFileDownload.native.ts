/** 指定フォルダに生成ファイルを書き出し、失敗したファイルを片付ける。 */
import type { Directory } from "expo-file-system";
import type {
  GeneratedFileContents,
  GeneratedFileDownloadItem,
  GeneratedFileDownloadResult,
} from "./generatedFileDownload";
import { getAvailableOutputName, pickOutputDirectory, writeToOutputDirectory } from "./nativeOutputDirectory";

/**
 * OSの保存先選択画面を開き、生成した内容を選択フォルダへ直接保存する。
 * @param contents 保存する文字列またはバイト列。
 * @param fileName ダウンロード時のファイル名。
 * @param mimeType 保存ファイルのMIMEタイプ。
 * @returns 保存完了、または保存先選択をキャンセルした結果。
 * @throws 保存先の読み書きに失敗した場合。
 */
export async function downloadGeneratedFile(
  contents: GeneratedFileContents,
  fileName: string,
  mimeType: string,
): Promise<GeneratedFileDownloadResult> {
  return downloadGeneratedFiles([{ fileName, mimeType, loadContents: async () => contents }]);
}

/**
 * OSの保存先選択画面を一度だけ開き、複数の生成ファイルを同じフォルダへ順次保存する。
 * @param files ファイル名、MIMEタイプ、遅延読込処理を持つ出力対象。
 * @returns 全件の保存完了、または保存先選択をキャンセルした結果。
 * @throws 保存先または生成内容の読み書きに失敗した場合。
 */
export async function downloadGeneratedFiles(
  files: readonly GeneratedFileDownloadItem[],
): Promise<GeneratedFileDownloadResult> {
  const directory = await pickOutputDirectory();
  if (!directory) return "cancelled";
  await writeToOutputDirectory(directory, async (existingNames) => {
    for (const file of files) {
      const contents = await file.loadContents();
      const fileName = getAvailableOutputName(existingNames, file.fileName);
      writeGeneratedFile(directory, fileName, file.mimeType, contents);
      existingNames.add(fileName);
    }
  });
  return "downloaded";
}

/** 本文の準備が済んだファイルを作成し、書込み失敗時は作成したファイルだけを削除する。 */
function writeGeneratedFile(directory: Directory, fileName: string, mimeType: string, contents: GeneratedFileContents) {
  const destination = directory.createFile(fileName, mimeType);
  try {
    destination.write(contents);
  } catch (reason) {
    try {
      destination.delete();
    } catch (cleanupError) {
      throw new AggregateError(
        [reason, cleanupError],
        `${fileName}を書き込めず、作成したファイルも削除できませんでした`,
      );
    }
    throw reason;
  }
}
