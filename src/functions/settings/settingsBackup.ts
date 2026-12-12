/** 設定・メモ帳・アップロード履歴のバックアップ形式と検証を扱う。 */
import {
  type BackgroundDatSettings,
  normalizeBackgroundDatSettings,
} from "@/functions/backgroundDat/backgroundDatSettings";
import { getBoardUrlKey } from "@/functions/board/boardDisplay";
import type { Board } from "@/functions/board/fetchBoards";
import { parseExternalHttpUrl } from "@/functions/common/externalUrlPolicy";
import { exportJsonFile, importJsonFile } from "@/functions/common/jsonFileTransfer";
import { type MediaDisplaySettings, normalizeMediaDisplaySettings } from "@/functions/media/mediaSettings";
import { normalizeResponseMemos, type ResponseMemoEntry } from "@/functions/memo/responseMemo";
import { type NgRule, normalizeNgRules } from "@/functions/ng/ngRules";
import {
  type NotificationSettings,
  normalizeNotificationSettings,
} from "@/functions/notification/notificationSettings";
import { type KakikomiSettings, normalizeKakikomiSettings } from "@/functions/post/kakikomiSettings";
import {
  type BoardPostIdentity,
  getPortablePostNames,
  normalizePostIdentities,
} from "@/functions/post/postIdentityStorage";
import { type InteractionSettings, normalizeInteractionSettings } from "@/functions/settings/interactionSettings";
import {
  createPortableThemeSettings,
  normalizeThemeSettings,
  type ThemeSettings,
} from "@/functions/settings/themeSettings";
import type { BbsSource } from "@/functions/source/sourceStorage";
import { type BoardWordMarkerSetting, normalizeBoardWordMarkers } from "@/functions/thread/boardWordMarkers";
import { type BoardResponseAlias, normalizeResponseAliases } from "@/functions/thread/responseAliasStorage";
import type { ThreadSortMode } from "@/functions/thread/threadListPreferences";
import { normalizeUploadHistory, type UploadHistoryEntry } from "@/functions/upload/uploadHistory";
import type { UploadServiceSelection } from "@/functions/upload/uploadSettings";
import { assertJsonFileContentsSize } from "../common/importFileSizePolicy.ts";

const BACKUP_FORMAT = "ole-board-browser-settings";
const BACKUP_VERSION = 3;
const BACKUP_FILE_NAME = "ole-board-browser-settings.json";
const MAX_SOURCES = 100;
const MAX_FAVORITE_BOARDS = 2_000;

type PortableMediaSettings = Omit<MediaDisplaySettings, "saveDirectoryUri" | "saveDirectoryName">;

export type PortableUploadSettings = {
  service: UploadServiceSelection;
  deleteRemoteOnHistoryDelete: boolean;
};

export type SettingsBackupSnapshot = {
  /** 旧バックアップで未収録の場合は、端末にある設定を維持する。 */
  wordMarkers?: BoardWordMarkerSetting[];
  responseMemos?: ResponseMemoEntry[];
  uploadHistory?: UploadHistoryEntry[];
  sources: BbsSource[];
  favoriteBoards: Board[];
  favoriteBoardsAsTop: boolean;
  themeSettings: ThemeSettings;
  mediaSettings: PortableMediaSettings;
  interactionSettings: InteractionSettings;
  uploadSettings: PortableUploadSettings;
  ngRules: NgRule[];
  postIdentities: BoardPostIdentity[];
  preservePostIdentityMails?: true;
  preservePrivatePostNames?: true;
  responseAliases: BoardResponseAlias[];
  backgroundDatSettings: BackgroundDatSettings;
  notificationSettings: NotificationSettings;
  kakikomiSettings: KakikomiSettings;
  threadSortMode: ThreadSortMode;
};

type SettingsBackupPayload = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  settings: Omit<
    SettingsBackupSnapshot,
    "postIdentities" | "preservePostIdentityMails" | "preservePrivatePostNames"
  > & {
    postIdentities: Omit<BoardPostIdentity, "mails" | "lastMail">[];
  };
};

/** 値がJSONオブジェクトならtrueを返す。 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/** 登録掲示板を検証し、余分な空白を除いた一覧へ変換する。 */
function parseSources(value: unknown): BbsSource[] {
  if (!Array.isArray(value) || value.length > MAX_SOURCES) throw new Error("登録掲示板の形式が不正です");
  return value.map((item) => {
    if (!isRecord(item)) throw new Error("登録掲示板の形式が不正です");
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const menuUrl = typeof item.menuUrl === "string" ? item.menuUrl.trim() : "";
    if (!id || !name || !parseExternalHttpUrl(menuUrl)) throw new Error("登録掲示板の形式が不正です");
    return { id, name, menuUrl };
  });
}

/** お気に入り板を検証し、重複URLを除いた一覧へ変換する。 */
function parseFavoriteBoards(value: unknown): Board[] {
  if (!Array.isArray(value) || value.length > MAX_FAVORITE_BOARDS) throw new Error("お気に入り板の形式が不正です");
  const boards = value.map((item) => {
    if (!isRecord(item)) throw new Error("お気に入り板の形式が不正です");
    const name = typeof item.name === "string" ? item.name.trim() : "";
    const url = typeof item.url === "string" ? item.url.trim() : "";
    if (!name || !parseExternalHttpUrl(url)) throw new Error("お気に入り板の形式が不正です");
    return { name, url };
  });
  return [...new Map(boards.map((board) => [getBoardUrlKey(board.url), board])).values()];
}

/** 認証情報を含まないアップロード設定を検証する。 */
function parseUploadSettings(value: unknown): PortableUploadSettings {
  if (!isRecord(value)) throw new Error("アップロード設定の形式が不正です");
  const service = value.service;
  if (!["auto", "catbox", "gyazo", "imgbb", "litterbox", "uguu"].includes(String(service))) {
    throw new Error("アップロード先の設定が不正です");
  }
  if (typeof value.deleteRemoteOnHistoryDelete !== "boolean") {
    throw new Error("アップロード履歴の削除設定が不正です");
  }
  return {
    service: service as UploadServiceSelection,
    deleteRemoteOnHistoryDelete: value.deleteRemoteOnHistoryDelete,
  };
}

/** 現在の設定を移行用JSONへ変換する。 */
export function serializeSettingsBackup(settings: SettingsBackupSnapshot): string {
  const {
    postIdentities,
    preservePostIdentityMails: _preservePostIdentityMails,
    preservePrivatePostNames: _preservePrivatePostNames,
    ...portableSettings
  } = settings;
  const payload: SettingsBackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: {
      ...portableSettings,
      sources: parseSources(settings.sources),
      favoriteBoards: parseFavoriteBoards(settings.favoriteBoards),
      postIdentities: normalizePostIdentities(postIdentities).map((identity) => ({
        boardUrl: identity.boardUrl,
        boardName: identity.boardName,
        favoriteSearches: identity.favoriteSearches,
        ...getPortablePostNames(identity),
      })),
      themeSettings: createPortableThemeSettings(settings.themeSettings),
    },
  };
  const contents = JSON.stringify(payload, null, 2);
  assertJsonFileContentsSize(contents);
  return contents;
}

/** 旧バックアップの未収録項目を維持し、不正・上限超過の一覧は復元前に拒否する。 */
function parseOptionalEntries<T>(value: unknown, normalize: (value: unknown) => T[], label: string): T[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error(`${label}の形式が不正です`);
  const entries = normalize(value);
  if (entries.length !== value.length) throw new Error(`${label}に不正な項目が含まれています`);
  return entries;
}

/** 移行用JSONを検証し、保存可能な設定へ正規化する。 */
export function parseSettingsBackup(contents: string): SettingsBackupSnapshot {
  assertJsonFileContentsSize(contents);
  let parsed: unknown;
  try {
    parsed = JSON.parse(contents) as unknown;
  } catch {
    throw new Error("JSONファイルを読み取れませんでした");
  }
  if (
    !isRecord(parsed) ||
    parsed.format !== BACKUP_FORMAT ||
    (parsed.version !== 1 && parsed.version !== 2 && parsed.version !== BACKUP_VERSION)
  ) {
    throw new Error("対応していない設定バックアップです");
  }
  if (!isRecord(parsed.settings)) throw new Error("設定バックアップの形式が不正です");
  const settings = parsed.settings;
  if (
    typeof settings.favoriteBoardsAsTop !== "boolean" ||
    !isRecord(settings.themeSettings) ||
    !isRecord(settings.mediaSettings) ||
    !isRecord(settings.interactionSettings) ||
    !Array.isArray(settings.ngRules) ||
    !Array.isArray(settings.postIdentities) ||
    (settings.responseAliases !== undefined && !Array.isArray(settings.responseAliases))
  ) {
    throw new Error("設定バックアップの内容が不足しています");
  }
  const ngRules = normalizeNgRules(settings.ngRules);
  const postIdentities = normalizePostIdentities(settings.postIdentities);
  const responseAliases = normalizeResponseAliases(settings.responseAliases);
  if (
    ngRules.length !== settings.ngRules.length ||
    postIdentities.length !== settings.postIdentities.length ||
    new Set(postIdentities.map((identity) => identity.boardUrl)).size !== postIdentities.length ||
    (Array.isArray(settings.responseAliases) && responseAliases.length !== settings.responseAliases.length)
  ) {
    throw new Error("設定バックアップに不正な項目が含まれています");
  }
  const normalizedMedia = normalizeMediaDisplaySettings(settings.mediaSettings);
  const threadSortMode =
    settings.threadSortMode === "newest" || settings.threadSortMode === "momentum"
      ? settings.threadSortMode
      : "default";
  return {
    wordMarkers: parseOptionalEntries(settings.wordMarkers, normalizeBoardWordMarkers, "キーワードマーカー"),
    responseMemos: parseOptionalEntries(settings.responseMemos, normalizeResponseMemos, "メモ帳"),
    uploadHistory: parseOptionalEntries(
      settings.uploadHistory,
      (value) => normalizeUploadHistory(value, true),
      "アップロード履歴",
    ),
    sources: parseSources(settings.sources),
    favoriteBoards: parseFavoriteBoards(settings.favoriteBoards),
    favoriteBoardsAsTop: settings.favoriteBoardsAsTop,
    themeSettings: createPortableThemeSettings(normalizeThemeSettings(settings.themeSettings)),
    mediaSettings: {
      thumbnailSize: normalizedMedia.thumbnailSize,
      deferThumbnailsOnCellular: normalizedMedia.deferThumbnailsOnCellular,
      imageDownloadSizeLimitEnabled: normalizedMedia.imageDownloadSizeLimitEnabled,
      imageDownloadSizeLimitMb: normalizedMedia.imageDownloadSizeLimitMb,
      allowUnknownImageSize: normalizedMedia.allowUnknownImageSize,
      saveMediaImmediately: normalizedMedia.saveMediaImmediately,
      mosaicEnabled: normalizedMedia.mosaicEnabled,
      negativeThreshold: normalizedMedia.negativeThreshold,
    },
    interactionSettings: normalizeInteractionSettings(settings.interactionSettings),
    uploadSettings: parseUploadSettings(settings.uploadSettings),
    ngRules,
    postIdentities:
      parsed.version === BACKUP_VERSION
        ? postIdentities.map((identity) => ({
            ...identity,
            ...getPortablePostNames(identity),
            mails: [],
            lastMail: "",
          }))
        : postIdentities,
    preservePostIdentityMails: parsed.version >= 2 ? true : undefined,
    preservePrivatePostNames: parsed.version === BACKUP_VERSION ? true : undefined,
    responseAliases,
    backgroundDatSettings: normalizeBackgroundDatSettings(settings.backgroundDatSettings),
    notificationSettings: normalizeNotificationSettings(settings.notificationSettings),
    kakikomiSettings: normalizeKakikomiSettings(settings.kakikomiSettings),
    threadSortMode,
  };
}

/** 設定バックアップをファイルとして書き出す。 */
export async function exportSettingsBackup(snapshot: SettingsBackupSnapshot) {
  return exportJsonFile(serializeSettingsBackup(snapshot), BACKUP_FILE_NAME);
}

/** 選択した設定バックアップを読み込み、キャンセル時はnullを返す。 */
export async function importSettingsBackup(): Promise<SettingsBackupSnapshot | null> {
  const contents = await importJsonFile();
  return contents === null ? null : parseSettingsBackup(contents);
}
