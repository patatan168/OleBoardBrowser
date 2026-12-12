export type BoardSoundInput = { uri: string; name: string; file?: Blob };

/** 実装のないプラットフォームでは取り込み不可として扱う。 */
export async function importBoardSound(_input: BoardSoundInput): Promise<string> {
  throw new Error("この環境では音源を取り込めません");
}

/** 保存音源の再生URIを解決する。 */
export async function resolveBoardSoundUri(_id: string): Promise<string | null> {
  return null;
}

/** アプリが取り込んだ音源を削除する。 */
export async function deleteBoardSound(_id: string): Promise<void> {}

/** 再生用に作成したURIを解放する。 */
export function releaseBoardSoundUri(_uri: string | null): void {}
