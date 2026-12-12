import type { GeneratedFileDownloadResult } from "@/functions/common/generatedFileDownload";

/** 実行環境別の実装がない場合に、NG設定ファイルの書き出し非対応を通知する。 */
export async function exportNgRulesFile(_contents: string): Promise<GeneratedFileDownloadResult> {
  throw new Error("この環境ではNG設定を書き出せません");
}

/** 実行環境別の実装がない場合に、NG設定ファイルの読み込み非対応を通知する。 */
export async function importNgRulesFile(): Promise<string | null> {
  throw new Error("この環境ではNG設定を読み込めません");
}
