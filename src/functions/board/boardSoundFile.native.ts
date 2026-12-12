import { Directory, File, Paths } from "expo-file-system";
import type { BoardSoundInput } from "./boardSoundFile";
import { isBoardSoundId, MAX_BOARD_SOUND_BYTES } from "./boardUpdateSoundPolicy";

const directory = new Directory(Paths.document, "board-sounds");

/** 選択音源をアプリ領域にコピーし、選択元への一時アクセス権が切れても再生可能にする。 */
export async function importBoardSound(input: BoardSoundInput): Promise<string> {
  directory.create({ intermediates: true, idempotent: true });
  const extension = /\.([a-z0-9]{1,8})$/iu.exec(input.name)?.[1]?.toLowerCase() ?? "audio";
  const id = `sound-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}.${extension}`;
  const source = new File(input.uri);
  const destination = new File(directory, id);
  if (source.size > MAX_BOARD_SOUND_BYTES) throw new Error("音源は50MB以下を選択してください");
  try {
    await source.copy(destination);
    if (!destination.exists || destination.size <= 0) throw new Error("音源を読み取れませんでした");
    if (destination.size > MAX_BOARD_SOUND_BYTES) throw new Error("音源は50MB以下を選択してください");
    return id;
  } catch (reason) {
    if (destination.exists) destination.delete();
    throw reason;
  }
}

/** 管理領域に存在する音源だけを再生する。 */
export async function resolveBoardSoundUri(id: string): Promise<string | null> {
  if (!isBoardSoundId(id)) return null;
  const file = new File(directory, id);
  return file.exists ? file.uri : null;
}

/** 設定変更後に、以前取り込んだコピーだけを削除する。 */
export async function deleteBoardSound(id: string): Promise<void> {
  if (!isBoardSoundId(id)) return;
  const file = new File(directory, id);
  if (file.exists) file.delete();
}

/** ネイティブのファイルURIは解放不要。 */
export function releaseBoardSoundUri(_uri: string | null): void {}
