/** レスの名前・ID・ワッチョイから、表示とポップアップに使う索引を組み立てる。 */

import type { typeParseDat } from "@/functions/dat/parseDat";
import { getDefaultNameAtResponse, type ResponseDefaultName } from "../board/puniThreadDefaultName.ts";

const BOARD_DEFAULT_NAME_SUFFIX = /^[@＠]転載禁止(?:\s*\([^()]*\))*$/u;
const POSTING_DATE_SEPARATOR = /\s/u;

export type ResponseIdentityKind = "name" | "id" | "secondaryId" | "wacchoi";

export type ResponseIdentityOccurrence = {
  key: string;
  ordinal: number;
  total: number;
};

export type ResponseIdentityIndex = {
  names: ReadonlyMap<string, readonly typeParseDat[]>;
  ids: ReadonlyMap<string, readonly typeParseDat[]>;
  secondaryIds: ReadonlyMap<string, readonly typeParseDat[]>;
  wacchois: ReadonlyMap<string, readonly typeParseDat[]>;
  nameOccurrences: ReadonlyMap<number, ResponseIdentityOccurrence>;
  idOccurrences: ReadonlyMap<number, ResponseIdentityOccurrence>;
  secondaryIdOccurrences: ReadonlyMap<number, ResponseIdentityOccurrence>;
  wacchoiOccurrences: ReadonlyMap<number, ResponseIdentityOccurrence>;
};

/** JavaScriptの空白表記をすべて区切りとして、投稿日時の先頭の日付を取り出す。 */
function getPostingDay(postingDate: string): string {
  const trimmed = postingDate.trimStart();
  const separator = trimmed.search(POSTING_DATE_SEPARATOR);
  return separator < 0 ? trimmed : trimmed.slice(0, separator);
}

/** 投稿日とIDから、日をまたいだ同名IDを混ぜない集計キーを作る。 */
export function getResponseIdKey(postingDate: string, id: string): string {
  return `${getPostingDay(postingDate)}\u0000${id}`;
}

/** 種類に応じて、名前・ワッチョイまたは投稿日を含むID集計キーへ変換する。 */
export function getResponseIdentityKey(kind: ResponseIdentityKind, item: typeParseDat): string {
  if (kind === "name") return (item.nameIndexName ?? item.name) || "名無しさん";
  if (kind === "wacchoi") return item.wacchoi;
  return getResponseIdKey(item.date, kind === "secondaryId" ? item.secondaryId : item.id);
}

/** 表示名に板側の転載禁止表記と回線区分が残っていても、板の名無し名と同一か判定する。 */
export function isBoardDefaultResponseName(item: typeParseDat, definition: ResponseDefaultName): boolean {
  const defaultName = getDefaultNameAtResponse(definition, item.index);
  return defaultName != null && matchesDefaultName(item, defaultName, typeof definition === "object");
}

/** 板側の装飾を除いた索引値を、対象レスで有効な名無し名と照合する。 */
function matchesDefaultName(item: typeParseDat, defaultName: string, threadSpecific: boolean) {
  if (!defaultName) return threadSpecific && item.nameIndexName === "";
  if (getResponseIdentityKey("name", item) === defaultName) return true;
  if (
    threadSpecific &&
    defaultName.endsWith("転載禁止") &&
    /[@＠]転載禁止/u.test(item.name) &&
    item.nameIndexName === defaultName.replace(/[@＠]転載禁止$/u, "")
  )
    return true;
  if (!item.name.includes("転載禁止")) return false;
  const name = item.name.trim();
  return name.startsWith(defaultName) && BOARD_DEFAULT_NAME_SUFFIX.test(name.slice(defaultName.length));
}

/** 未解決区間と名無しを除き、ポップアップに載せる名前だけを返す。 */
function getIndexedResponseName(item: typeParseDat, definition: ResponseDefaultName) {
  const name = getDefaultNameAtResponse(definition, item.index);
  if (name === undefined || (name !== null && matchesDefaultName(item, name, typeof definition === "object")))
    return null;
  return getResponseIdentityKey("name", item);
}

/** 同一グループへの追加では、登録済みの配列をそのまま更新する。 */
function appendIdentityGroup(groups: Map<string, typeParseDat[]>, key: string, item: typeParseDat) {
  const items = groups.get(key);
  if (items) items.push(item);
  else groups.set(key, [item]);
}

/**
 * 同じ名前・ID・ワッチョイのレスを投稿順にまとめる。
 *
 * @param items - 集計対象のレス一覧。
 * @param defaultName - 板設定から取得した名無し名。undefinedの場合は名前をまだ集計しない。
 * @returns 識別子別のレス一覧と各レスの出現位置。
 */
export function createResponseIdentityIndex(
  items: readonly typeParseDat[],
  defaultName: ResponseDefaultName,
): ResponseIdentityIndex {
  const names = new Map<string, typeParseDat[]>();
  const ids = new Map<string, typeParseDat[]>();
  const secondaryIds = new Map<string, typeParseDat[]>();
  const wacchois = new Map<string, typeParseDat[]>();
  let postingDay = "";
  let dayPrefix = "";

  for (const item of items) {
    const name = getIndexedResponseName(item, defaultName);
    if (name !== null) appendIdentityGroup(names, name, item);
    const hasId = item.id && item.id !== "???";
    const hasSecondaryId = item.secondaryId && item.secondaryId !== "???";
    if (hasId || hasSecondaryId) {
      // 同じ日付に時刻だけが変わる場合は、日付文字列の再切り出しを避ける。
      if (item.date !== postingDay && (!dayPrefix || !item.date.startsWith(dayPrefix))) {
        postingDay = getPostingDay(item.date);
        dayPrefix = postingDay ? `${postingDay} ` : "";
      }
      if (hasId) appendIdentityGroup(ids, `${postingDay}\u0000${item.id}`, item);
      if (hasSecondaryId) appendIdentityGroup(secondaryIds, `${postingDay}\u0000${item.secondaryId}`, item);
    }
    if (item.wacchoi) {
      appendIdentityGroup(wacchois, item.wacchoi, item);
    }
  }

  const createOccurrences = (groups: ReadonlyMap<string, readonly typeParseDat[]>) => {
    const occurrences = new Map<number, ResponseIdentityOccurrence>();
    for (const [key, responses] of groups) {
      responses.forEach((response, index) => {
        occurrences.set(response.index, { key, ordinal: index + 1, total: responses.length });
      });
    }
    return occurrences;
  };

  return {
    names,
    ids,
    secondaryIds,
    wacchois,
    nameOccurrences: createOccurrences(names),
    idOccurrences: createOccurrences(ids),
    secondaryIdOccurrences: createOccurrences(secondaryIds),
    wacchoiOccurrences: createOccurrences(wacchois),
  };
}

type IdentityGroupAppendResult = Readonly<{
  groups: ReadonlyMap<string, readonly typeParseDat[]>;
  occurrences: ReadonlyMap<number, ResponseIdentityOccurrence>;
}>;

/** 既存グループを変更せず、追加レスが属するグループだけを複製・更新する。 */
function appendResponseIdentityGroups(
  groups: ReadonlyMap<string, readonly typeParseDat[]>,
  occurrences: ReadonlyMap<number, ResponseIdentityOccurrence>,
  appendedItems: readonly typeParseDat[],
  getKey: (item: typeParseDat) => string | null,
): IdentityGroupAppendResult {
  const additionsByKey = new Map<string, typeParseDat[]>();
  for (const item of appendedItems) {
    const key = getKey(item);
    if (key === null) continue;
    const additions = additionsByKey.get(key) ?? [];
    additions.push(item);
    additionsByKey.set(key, additions);
  }
  if (additionsByKey.size === 0) return { groups, occurrences };

  const nextGroups = new Map(groups);
  const nextOccurrences = new Map(occurrences);
  for (const [key, additions] of additionsByKey) {
    const responses = [...(groups.get(key) ?? []), ...additions];
    nextGroups.set(key, responses);
    for (let index = 0; index < responses.length; index += 1) {
      const response = responses[index];
      if (response) nextOccurrences.set(response.index, { key, ordinal: index + 1, total: responses.length });
    }
  }
  return { groups: nextGroups, occurrences: nextOccurrences };
}

/**
 * 既存の識別子索引へ末尾追加レスだけを反映する。
 * @param previous 追加前の識別子索引。
 * @param appendedItems 投稿順を維持した追加レス。
 * @param defaultName 板設定から取得した名無し名。
 * @returns 影響を受けたグループだけを更新した新しい識別子索引。
 */
export function appendResponseIdentityIndex(
  previous: ResponseIdentityIndex,
  appendedItems: readonly typeParseDat[],
  defaultName: ResponseDefaultName,
): ResponseIdentityIndex {
  if (appendedItems.length === 0) return previous;
  const names = appendResponseIdentityGroups(previous.names, previous.nameOccurrences, appendedItems, (item) =>
    getIndexedResponseName(item, defaultName),
  );
  const ids = appendResponseIdentityGroups(previous.ids, previous.idOccurrences, appendedItems, (item) =>
    item.id && item.id !== "???" ? getResponseIdentityKey("id", item) : null,
  );
  const secondaryIds = appendResponseIdentityGroups(
    previous.secondaryIds,
    previous.secondaryIdOccurrences,
    appendedItems,
    (item) => (item.secondaryId && item.secondaryId !== "???" ? getResponseIdentityKey("secondaryId", item) : null),
  );
  const wacchois = appendResponseIdentityGroups(
    previous.wacchois,
    previous.wacchoiOccurrences,
    appendedItems,
    (item) => (item.wacchoi ? getResponseIdentityKey("wacchoi", item) : null),
  );
  return {
    names: names.groups,
    ids: ids.groups,
    secondaryIds: secondaryIds.groups,
    wacchois: wacchois.groups,
    nameOccurrences: names.occurrences,
    idOccurrences: ids.occurrences,
    secondaryIdOccurrences: secondaryIds.occurrences,
    wacchoiOccurrences: wacchois.occurrences,
  };
}

/** 指定レスが同じ識別子による何回目の投稿かを取得する。 */
export function getResponseIdentityOccurrence(
  index: ResponseIdentityIndex,
  kind: ResponseIdentityKind,
  responseIndex: number,
): ResponseIdentityOccurrence | undefined {
  if (kind === "name") return index.nameOccurrences.get(responseIndex);
  if (kind === "id") return index.idOccurrences.get(responseIndex);
  if (kind === "secondaryId") return index.secondaryIdOccurrences.get(responseIndex);
  return index.wacchoiOccurrences.get(responseIndex);
}

/** 集計済み索引から指定した識別子のレス一覧を取得する。 */
export function getResponsesByIdentity(
  index: ResponseIdentityIndex,
  kind: ResponseIdentityKind,
  key: string,
): readonly typeParseDat[] {
  if (kind === "name") return index.names.get(key) ?? [];
  if (kind === "id") return index.ids.get(key) ?? [];
  if (kind === "secondaryId") return index.secondaryIds.get(key) ?? [];
  return index.wacchois.get(key) ?? [];
}

/** 板の名無し名が判明して一致するときだけ名前を省略する。未取得・取得失敗時は元の名前を返す。 */
export function getResponseDisplayName(
  item: typeParseDat,
  hideDefaultName: boolean,
  boardDefaultName: ResponseDefaultName,
): string {
  return hideDefaultName && boardDefaultName && isBoardDefaultResponseName(item, boardDefaultName)
    ? ""
    : item.name || "名無しさん";
}
