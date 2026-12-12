/** バックアップの永続化と実値の読み戻しを、画面の状態管理から分離する。 */
import { loadBackgroundDatSettings, saveBackgroundDatSettings } from "../backgroundDat/backgroundDatSettings";
import {
  loadFavoriteBoards,
  loadFavoriteBoardsAsTop,
  saveFavoriteBoards,
  saveFavoriteBoardsAsTop,
} from "../board/favoriteBoards";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";
import { loadMediaDisplaySettings, type MediaDisplaySettings, saveMediaDisplaySettings } from "../media/mediaSettings";
import { loadResponseMemos, replaceResponseMemos } from "../memo/responseMemo";
import { loadNgRules, saveNgRules } from "../ng/ngRuleStorage";
import { loadNotificationSettings, saveNotificationSettings } from "../notification/notificationSettings";
import { loadKakikomiSettings, saveKakikomiSettings } from "../post/kakikomiSettings";
import { loadPostIdentities, restorePostIdentitiesWithoutMails, savePostIdentities } from "../post/postIdentityStorage";
import { loadSources, saveSources } from "../source/sourceStorage";
import { loadBoardWordMarkers, saveBoardWordMarkers } from "../thread/boardWordMarkers";
import { loadResponseAliases, saveResponseAliases } from "../thread/responseAliasStorage";
import { loadThreadSortMode, saveThreadSortMode } from "../thread/threadListPreferences";
import { loadUploadHistory, replaceUploadHistory } from "../upload/uploadHistory";
import { loadUploadSettings, restoreUploadSettings } from "../upload/uploadSettings";
import { loadInteractionSettings, saveInteractionSettings } from "./interactionSettings";
import { createRestoreValue, describeRestoreResult, executeRestoreSteps } from "./restoreOperations";
import type { SettingsBackupSnapshot } from "./settingsBackup";
import { loadThemeSettings, type ThemeSettings } from "./themeSettings";

const enqueueRestore = createSerialTaskQueue();
type LocalSettings = {
  mediaSettings: MediaDisplaySettings;
  replaceThemeSettings: (settings: ThemeSettings) => Promise<void>;
};

/** 端末専用の保存先・認証情報を維持して復元し、成功・失敗を問わず保存実値を返す。 */
export function restoreSettingsBackup(snapshot: SettingsBackupSnapshot, local: LocalSettings) {
  return enqueueRestore(async () => {
    const nextMedia = {
      ...snapshot.mediaSettings,
      saveDirectoryUri: local.mediaSettings.saveDirectoryUri,
      saveDirectoryName: local.mediaSettings.saveDirectoryName,
    };
    const fields = {
      sources: createRestoreValue("掲示板", () => saveSources(snapshot.sources), loadSources),
      favorites: createRestoreValue(
        "お気に入り板",
        () => saveFavoriteBoards(snapshot.favoriteBoards),
        loadFavoriteBoards,
      ),
      favoriteTop: createRestoreValue(
        "起動時の一覧",
        () => saveFavoriteBoardsAsTop(snapshot.favoriteBoardsAsTop),
        loadFavoriteBoardsAsTop,
      ),
      media: createRestoreValue("メディア表示", () => saveMediaDisplaySettings(nextMedia), loadMediaDisplaySettings),
      interaction: createRestoreValue(
        "操作設定",
        () => saveInteractionSettings(snapshot.interactionSettings),
        loadInteractionSettings,
      ),
      upload: createRestoreValue(
        "アップロード設定",
        () => restoreUploadSettings(snapshot.uploadSettings),
        loadUploadSettings,
      ),
      ng: createRestoreValue("NG設定", () => saveNgRules(snapshot.ngRules), loadNgRules),
      identities: createRestoreValue(
        "投稿者情報",
        () =>
          snapshot.preservePostIdentityMails
            ? restorePostIdentitiesWithoutMails(snapshot.postIdentities, snapshot.preservePrivatePostNames)
            : savePostIdentities(snapshot.postIdentities),
        loadPostIdentities,
      ),
      aliases: createRestoreValue("名前付け", () => saveResponseAliases(snapshot.responseAliases), loadResponseAliases),
      background: createRestoreValue(
        "バックグラウンド取得",
        () => saveBackgroundDatSettings(snapshot.backgroundDatSettings),
        loadBackgroundDatSettings,
      ),
      notifications: createRestoreValue(
        "通知",
        () => saveNotificationSettings(snapshot.notificationSettings),
        loadNotificationSettings,
      ),
      kakikomi: createRestoreValue(
        "書き込み",
        () => saveKakikomiSettings(snapshot.kakikomiSettings),
        loadKakikomiSettings,
      ),
      sort: createRestoreValue("スレッド並び順", () => saveThreadSortMode(snapshot.threadSortMode), loadThreadSortMode),
      theme: createRestoreValue("テーマ", () => local.replaceThemeSettings(snapshot.themeSettings), loadThemeSettings),
    };
    const optional = [];
    if (snapshot.responseMemos !== undefined) {
      const entries = snapshot.responseMemos;
      optional.push(createRestoreValue("メモ帳", () => replaceResponseMemos(entries), loadResponseMemos));
    }
    if (snapshot.uploadHistory !== undefined) {
      const entries = snapshot.uploadHistory;
      optional.push(createRestoreValue("アップロード履歴", () => replaceUploadHistory(entries), loadUploadHistory));
    }
    const markerSettings = snapshot.wordMarkers;
    const wordMarkers =
      markerSettings === undefined
        ? null
        : createRestoreValue("キーワードマーカー", () => saveBoardWordMarkers(markerSettings), loadBoardWordMarkers);
    const result = await executeRestoreSteps([
      ...Object.values(fields),
      ...optional,
      ...(wordMarkers ? [wordMarkers] : []),
    ]);
    return { fields: { ...fields, wordMarkers }, result, message: describeRestoreResult(result) };
  });
}
