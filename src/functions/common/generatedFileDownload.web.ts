import type {
  GeneratedFileContents,
  GeneratedFileDownloadItem,
  GeneratedFileDownloadResult,
} from "./generatedFileDownload";

/**
 * Blob URLのリンクをクリックし、ブラウザーのダウンロードを開始する。
 * @param contents 保存する文字列またはバイト列。
 * @param fileName ダウンロード時のファイル名。
 * @param mimeType 保存ファイルのMIMEタイプ。
 * @returns ダウンロード開始結果。
 */
export async function downloadGeneratedFile(
  contents: GeneratedFileContents,
  fileName: string,
  mimeType: string,
): Promise<GeneratedFileDownloadResult> {
  const blobContents = typeof contents === "string" ? contents : contents.slice().buffer;
  const url = URL.createObjectURL(new Blob([blobContents], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  return "downloaded";
}

/**
 * 複数の生成ファイルを順番にブラウザーのダウンロードへ渡す。
 * @param files ファイル名、MIMEタイプ、遅延読込処理を持つ出力対象。
 * @returns 全ファイルのダウンロード開始結果。
 */
export async function downloadGeneratedFiles(
  files: readonly GeneratedFileDownloadItem[],
): Promise<GeneratedFileDownloadResult> {
  for (const file of files) {
    await downloadGeneratedFile(await file.loadContents(), file.fileName, file.mimeType);
  }
  return "downloaded";
}
