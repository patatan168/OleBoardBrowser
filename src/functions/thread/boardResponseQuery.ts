/** 板内検索の入力をDATの候補判定と欄別照合に変換する。 */
import {
  areSearchTermsUncased,
  createSearchQueryMatcher,
  createSearchTermsMatcher,
  getSearchQueryTerms,
} from "@/functions/common/searchQuery";
import type { DatResponseSearchFields, DatSearchIdentity } from "@/functions/dat/parseDat";
import { createUncasedResponseMatcher } from "./responseSearchMatcher";

export type BoardResponseSearchField = "all" | "body" | "name" | "id" | "wacchoi";

/** ID入力に付いた表示用の接頭辞を除去する。 */
function normalizeIdQuery(query: string) {
  return query.trim().replace(/^ID:/i, "").toLowerCase();
}

/** ワッチョイ入力を囲む括弧と表示用接頭辞を除去する。 */
function normalizeWacchoiQuery(query: string) {
  return query
    .trim()
    .replace(/^\((.*)\)$/u, "$1")
    .replace(/^ﾜｯﾁｮｲ[:：]?\s*/iu, "")
    .toLowerCase();
}

/**
 * 横断検索の入力から、結果表示でマーカーを付ける文字列を作る。
 * @param query 利用者が入力した検索語。
 * @param field 検索対象の欄。
 * @returns IDやワッチョイの表示用接頭辞を除いた検索語。
 */
export function getBoardResponseSearchHighlightQuery(
  query: string,
  field: BoardResponseSearchField,
  regexMode = false,
) {
  if (regexMode) return query.trim();
  return getBoardSearchTerms(query, field).join(" ");
}

/** 強調表示・候補判定・最終照合で欄ごとの接頭辞の扱いを揃える。 */
function getBoardSearchTerms(query: string, field: BoardResponseSearchField) {
  const terms = getSearchQueryTerms(query);
  if (field === "id") return terms.map(normalizeIdQuery).filter(Boolean);
  if (field === "wacchoi") return terms.map(normalizeWacchoiQuery).filter(Boolean);
  return terms;
}

/**
 * レスが指定した検索欄と検索語に一致するか判定する。
 * @param response 判定対象の解析済みレス。
 * @param query 利用者が入力した検索語。
 * @param field 検索対象の欄。
 * @param orMode trueならOR、falseならAND条件として扱う。
 * @param regexMode trueなら入力全体を正規表現として扱う。
 * @returns 一致する場合はtrue。
 */
export function matchesBoardResponse(
  response: DatResponseSearchFields,
  query: string,
  field: BoardResponseSearchField,
  orMode: boolean,
  regexMode = false,
) {
  return createBoardResponseMatcher(query, field, orMode, regexMode)(response);
}

type SearchCondition = {
  terms: readonly string[];
  orMode: boolean;
  regex?: (text: string) => boolean;
};

/** 通常検索と正規表現を分け、入力文字列を一度だけ解析する。 */
function createCondition(
  query: string,
  field: BoardResponseSearchField,
  orMode: boolean,
  regexMode: boolean,
): SearchCondition {
  if (regexMode) return { terms: [], orMode, regex: createSearchQueryMatcher(query, false, true) };
  return { terms: getBoardSearchTerms(query, field), orMode };
}

/** 本文検索の条件を準備し、DAT解析の途中で整形済み本文へ適用できるようにする。 */
function createBoardBodyMatcher({ terms, orMode, regex }: SearchCondition) {
  if (regex) return regex;
  if (terms.length === 0) return () => false;
  const matches = createSearchTermsMatcher(terms, orMode);
  if (areSearchTermsUncased(terms)) return matches;
  return (body: string) => matches(body.toLowerCase());
}

/** 名前・ID・ワッチョイだけで判定を完了し、一致しないレスの本文整形を省く。 */
function createBoardIdentityMatcher(
  { terms, orMode, regex }: SearchCondition,
  field: "name" | "id" | "wacchoi",
): (identity: DatSearchIdentity) => boolean {
  if (regex) {
    const matches = regex;
    if (field === "id") return (response) => matches(response.id) || matches(response.secondaryId);
    return (response) => matches(response[field]);
  }
  if (!terms.length) return () => false;
  if (field === "id") {
    return (response) => {
      const primary = response.id.toLowerCase();
      const secondary = response.secondaryId.toLowerCase();
      for (const term of terms) {
        if ((primary === term || secondary === term) === orMode) return orMode;
      }
      return !orMode;
    };
  }
  const matches = createSearchTermsMatcher(terms, orMode);
  return field === "name"
    ? (response) => matches(response.name.toLowerCase())
    : (response) => matches(response.wacchoi.toLowerCase());
}

/**
 * 板内検索の条件を一度だけ正規化し、全レスへ再利用する判定関数を作る。
 * @param query 利用者が入力した検索語。
 * @param field 検索対象の欄。
 * @param orMode trueならOR、falseならAND条件として扱う。
 * @param regexMode trueなら入力全体を正規表現として扱う。
 * @returns 解析済みレスを受け取る判定関数。
 */
export function createBoardResponseMatcher(
  query: string,
  field: BoardResponseSearchField,
  orMode: boolean,
  regexMode = false,
) {
  const selection = createSelection(createCondition(query, field, orMode, regexMode), field);
  if (selection.selectBody) return (response: DatResponseSearchFields) => selection.selectBody(response.body);
  return selection.selectIdentity ?? selection.selectResponse;
}

/** 欄に応じて、本文整形やレス全体の生成を省ける最も早い段階で判定する。 */
function createSelection(condition: SearchCondition, field: BoardResponseSearchField) {
  if (field === "body") return { selectBody: createBoardBodyMatcher(condition) };
  if (field === "all") return { selectResponse: createAllFieldsMatcher(condition) };
  return { selectIdentity: createBoardIdentityMatcher(condition, field) };
}

/** 全項目検索ではIDの表示用接頭辞も検索対象に含める。 */
function createAllFieldsMatcher({ terms, orMode, regex }: SearchCondition) {
  if (regex) {
    const matches = regex;
    return (response: DatResponseSearchFields) =>
      matches(response.body) ||
      matches(response.name) ||
      matches(response.donguri) ||
      matches(response.id ? `ID:${response.id}` : "") ||
      matches(response.secondaryId ? `ID:${response.secondaryId}` : "") ||
      matches(response.wacchoi);
  }
  if (terms.length === 0) return () => false;
  const direct = createUncasedResponseMatcher(terms, orMode);
  if (direct) return direct;
  // IDやURLの検索では、全語に必須の「:」がない長文を小文字化せずに除外できる。
  const requiresColon = terms.every((term) => term.includes(":"));
  return (response: DatResponseSearchFields) => {
    const body = requiresColon && !response.body.includes(":") ? "" : response.body.toLowerCase();
    const name = response.name.toLowerCase();
    const donguri = response.donguri.toLowerCase();
    const wacchoi = response.wacchoi.toLowerCase();
    const id = !response.id ? "" : `ID:${response.id}`.toLowerCase();
    const secondaryId = !response.secondaryId ? "" : `ID:${response.secondaryId}`.toLowerCase();
    for (const term of terms) {
      const matched =
        body.includes(term) ||
        name.includes(term) ||
        donguri.includes(term) ||
        id.includes(term) ||
        secondaryId.includes(term) ||
        wacchoi.includes(term);
      if (matched === orMode) return orMode;
    }
    return !orMode;
  };
}

/**
 * IDは本文のようなタグ除去をせず、主ID・追加IDともDAT内に連続して現れる。
 * 検索用に全文を小文字化せず、固定文字列の候補だけを探す。完全一致は従来の欄別判定で確認する。
 */
function createIdCandidateFilter(ids: readonly string[], orMode: boolean) {
  if (!ids.length || ids.length > 8 || !ids.every((id) => /^[a-z0-9_+/-]{1,32}$/.test(id))) return undefined;
  // 小文字化で k になるケルビン記号も候補に含める。入力中の + はリテラルとして扱う。
  const patterns = ids.map((id) => new RegExp(id.replaceAll("+", "\\+").replaceAll("k", "[kK]"), "i"));
  return (text: string) => {
    for (const pattern of patterns) {
      if (pattern.test(text) === orMode) return orMode;
    }
    return !orMode;
  };
}

/**
 * DAT全体と各行の両方で、整形後の一致に必要な文字の有無を調べる。
 * タグで分断された語や数値参照を残し、ID接頭辞とUnicode小文字化で生じる d, i, k は使わない。
 */
function createDatFilter(terms: readonly string[], orMode: boolean, field: BoardResponseSearchField) {
  if (field === "wacchoi") return undefined;
  const required = new Set<string>();
  for (const term of terms) {
    const japanese = term.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u)?.[0];
    if (japanese) required.add(japanese);
    else if (orMode) return undefined;
    else {
      for (const character of term) {
        if (/[a-ce-hjl-z0-9]/.test(character)) required.add(character);
        if (required.size >= 6) break;
      }
    }
    if (!orMode && required.size >= 6) break;
  }
  if (!required.size) return undefined;
  const characters = [...required];
  const upper = characters.map((character) => character.toUpperCase());
  const uncased = characters.every((character, index) => character === upper[index]);
  const matches = uncased
    ? createSearchTermsMatcher(characters, orMode)
    : (text: string) => characters.every((character, index) => text.includes(character) || text.includes(upper[index]));
  const mayMatch = (text: string) => matches(text) || (text.includes("#") && text.includes("&"));
  return { mayMatch, uncased };
}

/** 同じ検索語から全スレッドで再利用する候補判定とDAT解析条件を作る。 */
export function prepareBoardResponseSearch(
  query: string,
  field: BoardResponseSearchField,
  orMode: boolean,
  regexMode: boolean,
) {
  const condition = createCondition(query, field, orMode, regexMode);
  const { terms } = condition;
  const selection = createSelection(condition, field);
  const idCandidate = field === "id" && !regexMode ? createIdCandidateFilter(terms, orMode) : undefined;
  const filter = regexMode ? undefined : createDatFilter(terms, orMode, field);
  const candidate = idCandidate ?? filter?.mayMatch;
  return {
    selection,
    mayMatchDat: (text: string) => (!filter || filter.mayMatch(text)) && (!idCandidate || idCandidate(text)),
    // 冒頭から頻出する英数字は各行で大小両方を照合するコストが見合わない。
    lineFilter: (text: string) =>
      candidate && !filter?.uncased && candidate(text.slice(0, 512)) ? undefined : candidate,
  };
}
