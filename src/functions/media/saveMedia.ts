import type { MediaLink } from "@/functions/media/mediaUrl";

export type SaveMediaResult = "saved" | "opened" | "cancelled";

export type SaveMediaOptions = {
  saveImmediately: boolean;
  directoryUri: string | null;
};

export type SaveMediaBatchResult = {
  saved: number;
  opened: number;
  failed: number;
  cancelled: boolean;
};

export type SaveMediaBatchProgress = (completed: number, total: number) => void;

export type MediaSaveDirectory = {
  name: string;
  uri: string;
};

/** この実行環境では保存先ディレクトリを選択できない。 */
export const canChooseMediaSaveDirectory = false;

/** この実行環境では選択した保存先を次回起動後も利用できない。 */
export const canPersistMediaSaveDirectory = false;

/**
 * プラットフォーム別実装がない環境では、保存先選択を利用できない。
 * @throws 対応するディレクトリ選択実装がない環境で常に発生する。
 */
export async function pickMediaSaveDirectory(_initialUri?: string | null): Promise<MediaSaveDirectory | null> {
  throw new Error("この環境では保存先フォルダを選択できません");
}

/**
 * プラットフォーム別実装がない環境では、保存非対応として終了する。
 * MetroではWebとネイティブの各ファイルがこの実装より優先して解決される。
 * @param _media 保存対象のメディア情報。
 * @param _options 即時保存と保存先の設定。
 * @throws 対応する保存実装がない環境で常に発生する。
 */
export async function saveMedia(_media: MediaLink, _options: SaveMediaOptions): Promise<SaveMediaResult> {
  throw new Error("この環境ではメディアを保存できません");
}

/**
 * プラットフォーム別実装がない環境では、一括保存非対応として終了する。
 * @param _mediaItems 保存対象のメディア一覧。
 * @param _options 即時保存と保存先の設定。
 * @param _onProgress 保存進捗の通知先。
 * @throws 対応する保存実装がない環境で常に発生する。
 */
export async function saveMediaBatch(
  _mediaItems: readonly MediaLink[],
  _options: SaveMediaOptions,
  _onProgress?: SaveMediaBatchProgress,
): Promise<SaveMediaBatchResult> {
  throw new Error("この環境ではメディアを一括保存できません");
}
