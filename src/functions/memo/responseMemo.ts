/** メモ帳の保存・検索・復元を扱う。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { normalizeHistoryTitle as normalizeResponseMemoTitle } from "../common/historyTitle.ts";
import { filterEntriesByLocalDateRange } from "../common/localDateRange.ts";
import { parseStoredSettingsJson } from "../common/parseStoredSettingsJson.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";

const enqueueMutation = createSerialTaskQueue();

const RESPONSE_URL_PREFIX = /^https?:\/\//iu;
const RESPONSE_MEMO_KEY = "response-memos-v1";
const MAX_RESPONSE_MEMOS = 500;

export { normalizeResponseMemoTitle };

export type ResponseMemoEntry = {
  id: string;
  body: string;
  responseHeader: string;
  responseNumber: number;
  responseUrl: string;
  threadTitle: string;
  threadUrl: string;
  boardName: string;
  savedAt: number;
  sourceType?: "manual";
  title?: string;
};

/** 検索用タイトルを優先し、未設定時は空白を除いた本文先頭20文字を一覧タイトルにする。 */
export function getResponseMemoDisplayTitle(entry: Pick<ResponseMemoEntry, "body" | "title">): string {
  if (entry.title) return entry.title;
  return Array.from(entry.body.replace(/\s+/gu, "")).slice(0, 20).join("");
}

/** 一覧へ表示するメモ追加日を端末のローカル日付で整形する。 */
export function formatResponseMemoSavedDate(savedAt: number): string {
  const date = new Date(savedAt);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}/${month}/${day}`;
}

/** レスから保存したメモだけが保存元メタ情報を持つ。 */
export function hasResponseMemoMetadata(entry: ResponseMemoEntry): boolean {
  return entry.sourceType !== "manual";
}

export type ResponseMemoDraft = Omit<ResponseMemoEntry, "id" | "savedAt" | "title">;

/** 保存値を検証し、壊れた項目を除外して新しい順へ揃える。 */
export function normalizeResponseMemos(value: unknown): ResponseMemoEntry[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const entry = item as Partial<ResponseMemoEntry>;
      const isManual = entry.sourceType === "manual";
      if (
        typeof entry.id !== "string" ||
        typeof entry.body !== "string" ||
        typeof entry.responseHeader !== "string" ||
        typeof entry.responseNumber !== "number" ||
        !Number.isInteger(entry.responseNumber) ||
        (isManual ? entry.responseNumber !== 0 : entry.responseNumber < 1) ||
        typeof entry.responseUrl !== "string" ||
        (!isManual && !RESPONSE_URL_PREFIX.test(entry.responseUrl)) ||
        typeof entry.threadTitle !== "string" ||
        typeof entry.threadUrl !== "string" ||
        typeof entry.boardName !== "string" ||
        typeof entry.savedAt !== "number" ||
        !Number.isFinite(entry.savedAt) ||
        (entry.sourceType !== undefined && entry.sourceType !== "manual")
      ) {
        return [];
      }
      const title = typeof entry.title === "string" ? normalizeResponseMemoTitle(entry.title) : undefined;
      return [
        {
          id: entry.id,
          body: entry.body,
          responseHeader: entry.responseHeader,
          responseNumber: entry.responseNumber,
          responseUrl: entry.responseUrl,
          threadTitle: entry.threadTitle,
          threadUrl: entry.threadUrl,
          boardName: entry.boardName,
          savedAt: entry.savedAt,
          ...(isManual ? { sourceType: "manual" as const } : {}),
          ...(title ? { title } : {}),
        },
      ];
    })
    .sort((left, right) => right.savedAt - left.savedAt)
    .slice(0, MAX_RESPONSE_MEMOS);
}

/** 端末内のレスメモを読み込み、保存領域が破損していれば更新前にエラーを返す。 */
async function readResponseMemos(): Promise<ResponseMemoEntry[]> {
  const stored = await AsyncStorage.getItem(RESPONSE_MEMO_KEY);
  if (stored === null) return [];
  return normalizeResponseMemos(parseStoredSettingsJson(stored, "array", "メモ帳"));
}

/** 先行する更新の確定を待ち、古い一覧を公開しない。キュー内の更新処理からは呼ばない。 */
export function loadResponseMemos() {
  return enqueueMutation(readResponseMemos);
}

/** レスURL単位でメモを保存し、既存項目なら内容を更新して先頭へ移す。 */
export async function saveResponseMemo(draft: ResponseMemoDraft): Promise<ResponseMemoEntry[]> {
  return enqueueMutation(async () => {
    const current = await readResponseMemos();
    if (!RESPONSE_URL_PREFIX.test(draft.responseUrl)) throw new Error("レスのURLが正しくありません");
    const previous = current.find((entry) => entry.responseUrl === draft.responseUrl);
    const entry: ResponseMemoEntry = {
      ...draft,
      id: draft.responseUrl,
      savedAt: Date.now(),
      title: previous?.title,
    };
    const next = [entry, ...current.filter((item) => item.responseUrl !== draft.responseUrl)].slice(
      0,
      MAX_RESPONSE_MEMOS,
    );
    await AsyncStorage.setItem(RESPONSE_MEMO_KEY, JSON.stringify(next));
    return next;
  });
}

/** 利用者が入力した本文を保存元メタ情報なしのメモとして追加する。 */
export async function saveManualResponseMemo(body: string, title: string): Promise<ResponseMemoEntry[]> {
  return enqueueMutation(async () => {
    if (!body.trim()) throw new Error("本文を入力してください");
    const current = await readResponseMemos();
    const savedAt = Date.now();
    const normalizedTitle = normalizeResponseMemoTitle(title);
    const entry: ResponseMemoEntry = {
      id: `manual:${savedAt}:${Math.random().toString(36).slice(2)}`,
      body,
      responseHeader: "",
      responseNumber: 0,
      responseUrl: "",
      threadTitle: "",
      threadUrl: "",
      boardName: "",
      savedAt,
      sourceType: "manual",
      ...(normalizedTitle ? { title: normalizedTitle } : {}),
    };
    const next = [entry, ...current].slice(0, MAX_RESPONSE_MEMOS);
    await AsyncStorage.setItem(RESPONSE_MEMO_KEY, JSON.stringify(next));
    return next;
  });
}

/** 本文と検索用タイトルを同時に保存し、元の追加日時と保存元情報を保持する。 */
export async function updateResponseMemo(id: string, body: string, title: string): Promise<ResponseMemoEntry[]> {
  return enqueueMutation(async () => {
    const current = await readResponseMemos();
    const original = current.find((entry) => entry.id === id);
    if (!original) return current;
    if (body !== original.body && !body.trim()) throw new Error("本文を入力してください");
    const updated = { ...original, body, title: normalizeResponseMemoTitle(title) };
    const next = current.map((entry) => (entry === original ? updated : entry));
    await AsyncStorage.setItem(RESPONSE_MEMO_KEY, JSON.stringify(next));
    return next;
  });
}

/** 指定した1件のメモを端末内から削除する。 */
export async function removeResponseMemo(id: string): Promise<ResponseMemoEntry[]> {
  return removeResponseMemos([id]);
}

/** 指定した複数のメモを端末内からまとめて削除する。 */
export async function removeResponseMemos(ids: readonly string[]): Promise<ResponseMemoEntry[]> {
  return enqueueMutation(async () => {
    const current = await readResponseMemos();
    const targetIds = new Set(ids);
    const next = current.filter((entry) => !targetIds.has(entry.id));
    if (next.length === 0) await AsyncStorage.removeItem(RESPONSE_MEMO_KEY);
    else await AsyncStorage.setItem(RESPONSE_MEMO_KEY, JSON.stringify(next));
    return next;
  });
}

/** メモ追加日が指定したローカル日付範囲内の項目だけを返す。 */
export function filterResponseMemosByDateRange(
  entries: readonly ResponseMemoEntry[],
  fromInput: string,
  toInput: string,
): ResponseMemoEntry[] {
  return filterEntriesByLocalDateRange(entries, (entry) => entry.savedAt, fromInput, toInput);
}

/** ヘッダー、本文、空行、スレタイ、レスURLの順でコピー文字列を作る。 */
export function formatResponseMemoWithMetadata(entry: ResponseMemoEntry): string {
  return `${entry.responseHeader}\n${entry.body}\n\n${entry.threadTitle}\n${entry.responseUrl}`;
}

/** タイトル、本文、保存元メタ情報を空白区切りのAND条件で検索する。 */
export function filterResponseMemos(
  entries: readonly ResponseMemoEntry[],
  query: string,
): readonly ResponseMemoEntry[] {
  const terms = query.normalize("NFKC").trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  if (terms.length === 0) return entries;
  return entries.filter((entry) => {
    const target = [
      entry.title,
      entry.body,
      entry.responseHeader,
      entry.responseUrl,
      entry.threadTitle,
      entry.boardName,
    ]
      .join(" ")
      .normalize("NFKC")
      .toLocaleLowerCase();
    return terms.every((term) => target.includes(term));
  });
}

/** バックアップのメモ帳で端末内の一覧を置き換える。 */
export async function replaceResponseMemos(entries: readonly ResponseMemoEntry[]): Promise<void> {
  return enqueueMutation(async () => {
    await AsyncStorage.setItem(RESPONSE_MEMO_KEY, JSON.stringify(normalizeResponseMemos(entries)));
  });
}
