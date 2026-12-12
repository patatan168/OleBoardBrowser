import { exportJsonFile, importJsonFile } from "@/functions/common/jsonFileTransfer";

const EXPORT_FILE_NAME = "ole-board-browser-ng-settings.json";

/** JSONファイルの保存先を選び、端末へ直接ダウンロードする。 */
export async function exportNgRulesFile(contents: string) {
  return exportJsonFile(contents, EXPORT_FILE_NAME);
}

/** 端末のファイル選択画面からNG設定JSONを読み込む。 */
export async function importNgRulesFile(): Promise<string | null> {
  return importJsonFile();
}
