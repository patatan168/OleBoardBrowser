export type GeneratedFileContents = string | Uint8Array;
export type GeneratedFileDownloadResult = "downloaded" | "cancelled";
export type GeneratedFileDownloadItem = {
  fileName: string;
  mimeType: string;
  loadContents: () => Promise<GeneratedFileContents>;
};

/** 実行環境別の実装がない場合に、生成ファイルのダウンロード非対応を通知する。 */
export async function downloadGeneratedFile(
  _contents: GeneratedFileContents,
  _fileName: string,
  _mimeType: string,
): Promise<GeneratedFileDownloadResult> {
  throw new Error("この環境ではファイルをダウンロードできません");
}

/** 実行環境別の実装がない場合に、複数生成ファイルのダウンロード非対応を通知する。 */
export async function downloadGeneratedFiles(
  _files: readonly GeneratedFileDownloadItem[],
): Promise<GeneratedFileDownloadResult> {
  throw new Error("この環境では複数ファイルをダウンロードできません");
}
