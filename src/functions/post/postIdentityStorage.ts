/** 板別の投稿履歴と検索設定を、読込から保存まで順序付けて管理する。 */
import { getBoardFallbackName } from "@/functions/board/boardDisplay";
import {
  type FavoriteResponseSearch,
  getFavoriteResponseSearchKey,
  normalizeFavoriteResponseSearches,
} from "@/functions/common/favoriteSearch";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";

import { loadFavoriteSearchJson, saveFavoriteSearchJson } from "./postValueStorage";
import {
  deletePrivatePostValue,
  POST_IDENTITIES_KEY as LEGACY_IDENTITIES_KEY,
  loadPrivatePostValue,
  savePrivatePostValue,
} from "./privatePostStorage";

const enqueue = createSerialTaskQueue();
const POST_IDENTITIES_KEY = "board-post-identities-v2";
const FAVORITE_SEARCHES_KEY = "board-favorite-response-searches-v2";

type BoardFavoriteSettings = Pick<BoardPostIdentity, "boardName" | "favoriteSearches">;
type FavoriteSettingsByBoard = Record<string, BoardFavoriteSettings>;

export type BoardPostIdentity = {
  boardUrl: string;
  boardName: string;
  names: string[];
  mails: string[];
  favoriteSearches: FavoriteResponseSearch[];
  lastName: string;
  lastMail: string;
};

function normalizeBoardUrl(boardUrl: string) {
  const trimmedUrl = boardUrl.trim();
  try {
    const url = new URL(trimmedUrl);
    url.hash = "";
    url.search = "";
    url.pathname = `/${url.pathname.split("/").filter(Boolean).join("/")}/`;
    return url.toString();
  } catch {
    return `${trimmedUrl.replace(/\/+$/, "")}/`;
  }
}

function uniqueValues(values: unknown) {
  if (!Array.isArray(values)) return [];
  return [
    ...new Set(values.filter((value): value is string => typeof value === "string").map((value) => value.trim())),
  ].filter(Boolean);
}

function normalizeIdentity(value: unknown): BoardPostIdentity | null {
  if (!value || typeof value !== "object") return null;
  const identity = value as Partial<BoardPostIdentity>;
  if (typeof identity.boardUrl !== "string" || !identity.boardUrl.trim()) return null;

  return {
    boardUrl: normalizeBoardUrl(identity.boardUrl),
    boardName:
      typeof identity.boardName === "string" && identity.boardName.trim()
        ? identity.boardName.trim()
        : getBoardFallbackName(identity.boardUrl),
    names: uniqueValues(identity.names),
    mails: uniqueValues(identity.mails),
    favoriteSearches: normalizeFavoriteResponseSearches(identity.favoriteSearches),
    lastName: typeof identity.lastName === "string" ? identity.lastName.trim() : "",
    lastMail: typeof identity.lastMail === "string" ? identity.lastMail.trim() : "",
  };
}

/** トリップやキャップの鍵を含み得る名前欄を識別する。 */
function isPrivatePostName(name: string) {
  return /[#＃]/u.test(name);
}

/** 設定ファイルに持ち出せる投稿名と直近名を取り出す。 */
export function getPortablePostNames(identity: BoardPostIdentity) {
  return {
    names: identity.names.filter((name) => !isPrivatePostName(name)),
    lastName: isPrivatePostName(identity.lastName) ? "" : identity.lastName,
  };
}

/** 任意の配列から保存可能な板別投稿者情報だけを正規化する。 */
export function normalizePostIdentities(value: unknown): BoardPostIdentity[] {
  if (!Array.isArray(value)) return [];
  return value.map(normalizeIdentity).filter((identity): identity is BoardPostIdentity => identity !== null);
}

/**
 * 作成済みの板別投稿者情報を読み込む。旧形式では未分離のお気に入り検索も含む。
 * @returns 保存順を維持した板別投稿者情報。未保存時はnull。
 */
async function readIdentities(key: string): Promise<BoardPostIdentity[] | null> {
  const value = await loadPrivatePostValue(key);
  if (value === null) return null;

  const parsed = parseStoredSettingsJson(value, "array", "板別設定") as unknown[];
  const normalized = normalizePostIdentities(parsed);
  if (normalized.length !== parsed.length) {
    throw new Error("板別設定を読み込めませんでした。保存データの形式が正しくありません。");
  }
  return normalized;
}

/** 投稿者情報から、検索の保存領域へ切り出す板別一覧を作る。 */
function collectFavoriteSettings(identities: BoardPostIdentity[]): FavoriteSettingsByBoard {
  return Object.fromEntries(
    identities.flatMap(({ boardUrl, boardName, favoriteSearches }) =>
      favoriteSearches.length ? [[boardUrl, { boardName, favoriteSearches }]] : [],
    ),
  );
}

/** 板ごとの検索条件を、専用キーへJSONで保存する。空の一覧も移行済みとして保持する。 */
async function writeFavoriteSettings(settings: FavoriteSettingsByBoard) {
  await saveFavoriteSearchJson(FAVORITE_SEARCHES_KEY, JSON.stringify(settings));
}

/** 専用領域が未作成のときだけ、投稿者情報と一緒に保存されていた検索条件を移行する。 */
async function readFavoriteSettings(legacy?: BoardPostIdentity[]): Promise<FavoriteSettingsByBoard> {
  const value = await loadFavoriteSearchJson(FAVORITE_SEARCHES_KEY);
  if (value === null) {
    const favorites = collectFavoriteSettings(legacy ?? (await readIdentities(LEGACY_IDENTITIES_KEY)) ?? []);
    if (Object.keys(favorites).length) await writeFavoriteSettings(favorites);
    return favorites;
  }

  const parsed = parseStoredSettingsJson(value, "object", "お気に入り検索") as Record<string, unknown>;
  return Object.fromEntries(
    Object.entries(parsed).map(([boardUrl, entry]) => {
      if (
        entry === null ||
        typeof entry !== "object" ||
        !("favoriteSearches" in entry) ||
        !Array.isArray(entry.favoriteSearches)
      ) {
        throw new Error("お気に入り検索の保存データを読み込めませんでした。");
      }
      const boardName = "boardName" in entry && typeof entry.boardName === "string" ? entry.boardName : "";
      return [
        normalizeBoardUrl(boardUrl),
        {
          boardName: boardName.trim() || getBoardFallbackName(boardUrl),
          favoriteSearches: normalizeFavoriteResponseSearches(entry.favoriteSearches),
        },
      ];
    }),
  );
}

/** 投稿者情報を保存する板には、名前・メールまたは投稿時の初期値がある。 */
function hasPostIdentity({ names, mails, lastName, lastMail }: BoardPostIdentity) {
  return names.length > 0 || mails.length > 0 || Boolean(lastName || lastMail);
}

/** 物理保存用の投稿データから、移行済みの検索条件を外す。 */
function serializePostIdentities(identities: BoardPostIdentity[]) {
  return JSON.stringify(
    identities.filter(hasPostIdentity).map(({ favoriteSearches: _favorites, ...identity }) => identity),
  );
}

/** 一覧編集とバックアップ向けに、独立した投稿者情報と検索設定を板ごとに結合する。 */
function joinBoardSettings(identities: BoardPostIdentity[], favorites: FavoriteSettingsByBoard) {
  const settings = new Map<string, BoardPostIdentity>();
  for (const identity of identities) {
    settings.set(identity.boardUrl, { ...identity, favoriteSearches: [] });
  }
  for (const [boardUrl, { boardName, favoriteSearches }] of Object.entries(favorites)) {
    settings.set(boardUrl, { ...(settings.get(boardUrl) ?? emptyPostIdentity(boardUrl, boardName)), favoriteSearches });
  }
  return [...settings.values()];
}

/** 検索と投稿者情報を順に確定し、両方の保存後に旧レコードを削除する。 */
async function readPostIdentities(cleanupLegacy = false): Promise<BoardPostIdentity[]> {
  const identities = await readIdentities(POST_IDENTITIES_KEY);
  if (identities !== null) {
    if (cleanupLegacy) await deletePrivatePostValue(LEGACY_IDENTITIES_KEY);
    return identities;
  }
  const legacy = await readIdentities(LEGACY_IDENTITIES_KEY);
  if (legacy === null) return [];

  await readFavoriteSettings(legacy);
  await savePrivatePostValue(POST_IDENTITIES_KEY, serializePostIdentities(legacy));
  await deletePrivatePostValue(LEGACY_IDENTITIES_KEY);
  return legacy.filter(hasPostIdentity);
}

/** 起動時に板別設定の旧レコードを移行し、前回の中断で残った旧レコードも削除する。 */
export function migrateBoardFavoriteSearches() {
  return enqueue(async () => {
    await readPostIdentities(true);
  });
}

/** 保存待ちの処理が完了した後、設定画面・バックアップ向けの板別設定を読み込む。 */
export function loadPostIdentities(): Promise<BoardPostIdentity[]> {
  return enqueue(async () => {
    const identities = await readPostIdentities();
    return joinBoardSettings(identities, await readFavoriteSettings([]));
  });
}

/** 編集対象の領域だけを保存する。 */
async function writeBoardSettings(
  identities: BoardPostIdentity[],
  previousIdentities: BoardPostIdentity[],
  previousFavorites: FavoriteSettingsByBoard,
) {
  const normalized = normalizePostIdentities(identities);
  const postValue = serializePostIdentities(normalized);
  if (postValue !== serializePostIdentities(previousIdentities)) {
    await savePrivatePostValue(POST_IDENTITIES_KEY, postValue);
  }
  const favorites = collectFavoriteSettings(normalized);
  if (JSON.stringify(favorites) !== JSON.stringify(previousFavorites)) await writeFavoriteSettings(favorites);
  return joinBoardSettings(normalized.filter(hasPostIdentity), favorites);
}

/** 一覧を保存する。画面編集では表示時の値と照合し、他の保存による変更を保護する。 */
export function savePostIdentities(identities: BoardPostIdentity[], expected?: BoardPostIdentity[]) {
  return enqueue(async () => {
    const previousIdentities = await readPostIdentities();
    const previousFavorites = await readFavoriteSettings([]);
    const current = joinBoardSettings(previousIdentities, previousFavorites);
    if (expected !== undefined && JSON.stringify(current) !== JSON.stringify(expected)) {
      throw new Error("板別設定が変更されています。読み直した一覧を確認して、もう一度操作してください。");
    }
    return writeBoardSettings(identities, previousIdentities, previousFavorites);
  });
}

/** バックアップ対象外のメール欄を端末に残し、v3ではキー付き投稿名も同じ板に残す。 */
export function restorePostIdentitiesWithoutMails(identities: BoardPostIdentity[], preservePrivateNames = false) {
  return enqueue(async () => {
    const previousIdentities = await readPostIdentities();
    const previousFavorites = await readFavoriteSettings([]);
    const current = new Map(
      joinBoardSettings(previousIdentities, previousFavorites).map((identity) => [identity.boardUrl, identity]),
    );
    const restored = normalizePostIdentities(identities).map((identity) => {
      const local = current.get(identity.boardUrl);
      current.delete(identity.boardUrl);
      const portable = preservePrivateNames ? getPortablePostNames(identity) : identity;
      const localNames = preservePrivateNames ? (local?.names.filter(isPrivatePostName) ?? []) : [];
      const localLastName = preservePrivateNames && local && isPrivatePostName(local.lastName) ? local.lastName : "";
      return {
        ...identity,
        names: uniqueValues([...portable.names, ...localNames, localLastName]),
        lastName: portable.lastName || localLastName,
        mails: local?.mails ?? [],
        lastMail: local?.lastMail ?? "",
      };
    });

    for (const identity of current.values()) {
      const names = preservePrivateNames ? identity.names.filter(isPrivatePostName) : [];
      const lastName = preservePrivateNames && isPrivatePostName(identity.lastName) ? identity.lastName : "";
      if (names.length || lastName || identity.mails.length || identity.lastMail) {
        restored.push({ ...identity, names, lastName, favoriteSearches: [] });
      }
    }
    return writeBoardSettings(restored, previousIdentities, previousFavorites);
  });
}

/** 保存値がない板に使う初期値。 */
function emptyPostIdentity(boardUrl: string, boardName = getBoardFallbackName(boardUrl)): BoardPostIdentity {
  return { boardUrl, boardName, names: [], mails: [], favoriteSearches: [], lastName: "", lastMail: "" };
}

/**
 * 指定した板の保存済み投稿者情報を読み込む。
 * @param boardUrl 投稿対象の板URL。
 * @returns 板の保存済み情報。未保存時は空の情報。
 */
export async function loadBoardPostIdentity(boardUrl: string): Promise<BoardPostIdentity> {
  const boardKey = normalizeBoardUrl(boardUrl);
  return enqueue(async () => {
    const identity = (await readPostIdentities()).find((identity) => identity.boardUrl === boardKey);
    return identity ? { ...identity, favoriteSearches: [] } : emptyPostIdentity(boardKey);
  });
}

/**
 * 投稿に成功した名前とメールを板別履歴へ追記し、次回の初期値にする。
 * 既存項目を再利用しても設定済みの並び順は変更しない。
 * @param boardUrl 投稿対象の板URL。
 * @param name 投稿に使用した名前。
 * @param mail 投稿に使用したメール欄の値。
 * @param boardName 投稿画面で判明している板の表示名。
 * @returns 保存後の板別投稿者情報。
 */
export async function recordPostIdentity(
  boardUrl: string,
  name: string,
  mail: string,
  boardName?: string,
): Promise<BoardPostIdentity> {
  return enqueue(async () => {
    const boardKey = normalizeBoardUrl(boardUrl);
    const trimmedName = name.trim();
    const trimmedMail = mail.trim();
    const identities = await readPostIdentities();
    const index = identities.findIndex((identity) => identity.boardUrl === boardKey);
    const current = index >= 0 ? identities[index] : null;
    const next: BoardPostIdentity = {
      boardUrl: boardKey,
      boardName: boardName?.trim() || current?.boardName || getBoardFallbackName(boardKey),
      names:
        current?.names.includes(trimmedName) || !trimmedName
          ? (current?.names ?? [])
          : [...(current?.names ?? []), trimmedName],
      mails:
        current?.mails.includes(trimmedMail) || !trimmedMail
          ? (current?.mails ?? [])
          : [...(current?.mails ?? []), trimmedMail],
      favoriteSearches: [],
      lastName: trimmedName,
      lastMail: trimmedMail,
    };

    if (index >= 0) identities[index] = next;
    else identities.push(next);
    await savePrivatePostValue(POST_IDENTITIES_KEY, serializePostIdentities(identities));
    return next;
  });
}

/** 閲覧中の板のお気に入り検索を専用の保存領域から読み込む。 */
export function loadBoardFavoriteResponseSearches(boardUrl: string): Promise<FavoriteResponseSearch[]> {
  return enqueue(async () => (await readFavoriteSettings())[normalizeBoardUrl(boardUrl)]?.favoriteSearches ?? []);
}

/**
 * 板別のお気に入り検索を追加または削除する。
 * 他の名前・メール設定を維持し、最後の設定を削除した板だけ保存一覧から外す。
 * @param boardUrl 対象板のURL。
 * @param boardName 対象板の表示名。
 * @param favorite 変更する検索条件。
 * @param saved trueなら追加、falseなら削除。
 * @returns 保存後の板別お気に入り検索一覧。
 */
export async function setBoardFavoriteResponseSearch(
  boardUrl: string,
  boardName: string,
  favorite: FavoriteResponseSearch,
  saved: boolean,
): Promise<FavoriteResponseSearch[]> {
  return enqueue(async () => {
    const boardKey = normalizeBoardUrl(boardUrl);
    const settings = await readFavoriteSettings();
    const current = settings[boardKey];
    const favoriteKey = getFavoriteResponseSearchKey(favorite);
    const withoutFavorite = (current?.favoriteSearches ?? []).filter(
      (item) => getFavoriteResponseSearchKey(item) !== favoriteKey,
    );
    const favoriteSearches = normalizeFavoriteResponseSearches(
      saved ? [...withoutFavorite, favorite] : withoutFavorite,
    );
    if (favoriteSearches.length) {
      settings[boardKey] = {
        boardName: boardName.trim() || current?.boardName || getBoardFallbackName(boardKey),
        favoriteSearches,
      };
    } else {
      delete settings[boardKey];
    }
    await writeFavoriteSettings(settings);
    return favoriteSearches;
  });
}
