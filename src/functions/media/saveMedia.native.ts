/** メディアを一時取得し、選択フォルダまたは写真・動画ライブラリに保存する。 */
import { Directory, File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { Platform } from "react-native";
import {
  getAvailableOutputName,
  pickOutputDirectory,
  writeToOutputDirectory,
} from "@/functions/common/nativeOutputDirectory";
import { downloadMediaFile } from "@/functions/media/downloadMediaFile";
import { getMediaFileName } from "@/functions/media/mediaFileName";
import { getMediaRequestHeaders, getMediaRequestUrl } from "@/functions/media/mediaRequestUrl";
import type { MediaLink } from "@/functions/media/mediaUrl";
import type {
  MediaSaveDirectory,
  SaveMediaBatchProgress,
  SaveMediaBatchResult,
  SaveMediaOptions,
  SaveMediaResult,
} from "@/functions/media/saveMedia";

/** ネイティブ版ではOSのディレクトリ選択画面を利用できる。 */
export const canChooseMediaSaveDirectory = true;

/** AndroidのStorage Access Frameworkで選んだ書き込み権限は次回起動後も利用できる。 */
export const canPersistMediaSaveDirectory = Platform.OS === "android";

/**
 * OSのディレクトリ選択画面を開く。
 * @param initialUri Androidで最初に表示する保存先URI。
 * @returns 選んだディレクトリ。キャンセル時はnull。
 */
export async function pickMediaSaveDirectory(initialUri?: string | null): Promise<MediaSaveDirectory | null> {
  const directory = await pickOutputDirectory(initialUri ?? undefined);
  if (!directory) return null;
  const decodedName = decodeURIComponent(directory.name);
  const displayName = decodedName.split(/[/:]/).filter(Boolean).at(-1);
  return { uri: directory.uri, name: displayName || "選択したフォルダ" };
}

/** 保存設定に従って、今回の操作で共通利用する保存先を一度だけ決める。 */
async function resolveSaveDirectory(options: SaveMediaOptions) {
  if (!options.saveImmediately) {
    const selection = await pickMediaSaveDirectory(Platform.OS === "android" ? options.directoryUri : null);
    return selection ? new Directory(selection.uri) : null;
  }
  return options.directoryUri && canPersistMediaSaveDirectory ? new Directory(options.directoryUri) : undefined;
}

/** 取得したメディア1件を指定ディレクトリまたは写真・動画ライブラリへ保存する。 */
async function downloadAndSaveMedia(media: MediaLink, saveDirectory: Directory | undefined) {
  const temporaryDirectory = new Directory(
    Paths.cache,
    `media-save-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  temporaryDirectory.create();
  try {
    const fileName = getMediaFileName(media);
    const destination = new File(temporaryDirectory, fileName);
    const downloaded = await downloadMediaFile(
      getMediaRequestUrl(media.previewUrl),
      destination,
      getMediaRequestHeaders(media.previewUrl),
      media.type,
    );
    if (saveDirectory) {
      await writeToOutputDirectory(saveDirectory, (names) => {
        const availableName = getAvailableOutputName(names, fileName);
        if (availableName !== fileName) downloaded.rename(availableName);
        return downloaded.copy(saveDirectory);
      });
    } else {
      await Asset.create(downloaded.uri);
    }
  } finally {
    if (temporaryDirectory.exists) temporaryDirectory.delete();
  }
}

/**
 * iOS・Androidではメディアを一時取得し、指定フォルダまたは写真・動画ライブラリへ保存する。
 * @param media 保存対象のメディア情報。
 * @param options 即時保存と保存先の設定。
 * @returns 保存完了、または保存先選択をキャンセルした結果。
 * @throws 権限拒否、ダウンロード失敗、ファイル書き込み失敗、ライブラリ追加失敗時。
 */
export async function saveMedia(media: MediaLink, options: SaveMediaOptions): Promise<SaveMediaResult> {
  const saveDirectory = await resolveSaveDirectory(options);
  if (saveDirectory === null) return "cancelled";

  if (!saveDirectory) {
    const permission = await requestPermissionsAsync(true, []);
    if (!permission.granted) throw new Error("写真・動画への追加が許可されていません");
  }
  await downloadAndSaveMedia(media, saveDirectory);
  return "saved";
}

/**
 * iOS・Androidで保存先と権限を一度だけ確認し、選択メディアを順番に保存する。
 * @param mediaItems 保存対象のメディア一覧。
 * @param options 即時保存と保存先の設定。
 * @param onProgress 完了件数を通知する処理。
 * @returns 成功・失敗件数とキャンセル状態。
 */
export async function saveMediaBatch(
  mediaItems: readonly MediaLink[],
  options: SaveMediaOptions,
  onProgress?: SaveMediaBatchProgress,
): Promise<SaveMediaBatchResult> {
  if (mediaItems.length === 0) return { saved: 0, opened: 0, failed: 0, cancelled: false };
  const saveDirectory = await resolveSaveDirectory(options);
  if (saveDirectory === null) return { saved: 0, opened: 0, failed: 0, cancelled: true };
  if (!saveDirectory) {
    const permission = await requestPermissionsAsync(true, []);
    if (!permission.granted) throw new Error("写真・動画への追加が許可されていません");
  }

  let saved = 0;
  let failed = 0;
  for (const media of mediaItems) {
    try {
      await downloadAndSaveMedia(media, saveDirectory);
      saved += 1;
    } catch {
      failed += 1;
    }
    onProgress?.(saved + failed, mediaItems.length);
  }
  return { saved, opened: 0, failed, cancelled: false };
}
