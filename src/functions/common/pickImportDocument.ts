/** ファイル選択と容量検査が済んだ取り込みデータを表す。 */
export type ImportDocument = { name: string; bytes: Uint8Array };

/** プラットフォーム別の選択機能がない場合は、呼び出し元の案内を返す。 */
export async function pickImportDocument(
  _type: string | string[],
  _maximumBytes: number,
  _sizeError: string,
  unsupportedMessage: string,
): Promise<ImportDocument | null> {
  throw new Error(unsupportedMessage);
}
