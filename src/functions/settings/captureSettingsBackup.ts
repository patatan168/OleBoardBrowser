/** 設定画面の値と端末の保存データから、書き出し時点のバックアップを作る。 */
import { loadBackgroundDatSettings } from "@/functions/backgroundDat/backgroundDatSettings";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import { loadResponseMemos } from "@/functions/memo/responseMemo";
import { loadNotificationSettings } from "@/functions/notification/notificationSettings";
import { loadKakikomiSettings } from "@/functions/post/kakikomiSettings";
import { loadPostIdentities } from "@/functions/post/postIdentityStorage";
import { loadThemeSettings } from "@/functions/settings/themeSettings";
import { loadSources } from "@/functions/source/sourceStorage";
import { loadBoardWordMarkers } from "@/functions/thread/boardWordMarkers";
import { loadResponseAliases } from "@/functions/thread/responseAliasStorage";
import { loadUploadHistory } from "@/functions/upload/uploadHistory";
import type { UploadSettings } from "@/functions/upload/uploadSettings";
import type { SettingsBackupSnapshot } from "./settingsBackup";

export type DisplayedBackupSettings = Pick<
  SettingsBackupSnapshot,
  "favoriteBoards" | "favoriteBoardsAsTop" | "interactionSettings" | "ngRules" | "threadSortMode"
> & { mediaSettings: MediaDisplaySettings; uploadSettings: UploadSettings };

/** 設定画面の値を保持し、保存済みの別領域を読み込んで移行用の項目を揃える。 */
export async function captureSettingsBackup({
  favoriteBoards,
  favoriteBoardsAsTop,
  mediaSettings,
  interactionSettings,
  uploadSettings,
  ngRules,
  threadSortMode,
}: DisplayedBackupSettings): Promise<SettingsBackupSnapshot> {
  const [
    sources,
    postIdentities,
    responseAliases,
    backgroundDatSettings,
    notificationSettings,
    kakikomiSettings,
    responseMemos,
    uploadHistory,
    wordMarkers,
    themeSettings,
  ] = await Promise.all([
    loadSources(),
    loadPostIdentities(),
    loadResponseAliases(),
    loadBackgroundDatSettings(),
    loadNotificationSettings(),
    loadKakikomiSettings(),
    loadResponseMemos(),
    loadUploadHistory(),
    loadBoardWordMarkers(),
    loadThemeSettings(),
  ]);
  return {
    wordMarkers,
    responseMemos,
    uploadHistory,
    sources,
    favoriteBoards,
    favoriteBoardsAsTop,
    themeSettings,
    mediaSettings: {
      thumbnailSize: mediaSettings.thumbnailSize,
      deferThumbnailsOnCellular: mediaSettings.deferThumbnailsOnCellular,
      imageDownloadSizeLimitEnabled: mediaSettings.imageDownloadSizeLimitEnabled,
      imageDownloadSizeLimitMb: mediaSettings.imageDownloadSizeLimitMb,
      allowUnknownImageSize: mediaSettings.allowUnknownImageSize,
      saveMediaImmediately: mediaSettings.saveMediaImmediately,
      mosaicEnabled: mediaSettings.mosaicEnabled,
      negativeThreshold: mediaSettings.negativeThreshold,
    },
    interactionSettings,
    uploadSettings: {
      service: uploadSettings.service,
      deleteRemoteOnHistoryDelete: uploadSettings.deleteRemoteOnHistoryDelete,
    },
    ngRules,
    postIdentities,
    responseAliases,
    backgroundDatSettings,
    notificationSettings,
    kakikomiSettings,
    threadSortMode,
  };
}
