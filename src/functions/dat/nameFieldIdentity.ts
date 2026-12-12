import { decodeHtmlEntities } from "../common/decodeHtmlEntities.ts";

export type DatNameIdentityFields = {
  nameField: string;
  nameIndexField: string;
  wacchoi: string;
  secondaryId: string;
  donguri: string;
};

const DONGURI_ROLE_PATTERN =
  /(?:<\/b>\s*)?(?:<span\b[^>]*>\s*)?((?:警備員|ハンター)(?:\[[^\]\r\n<>]*\])+)(?:\s*<\/span>)?(?:\s*<b>)?/iu;
const DONGURI_OUTAGE_PATTERN = /<\/b>\s*(?:<span\b[^>]*>\s*)?(ころころ)(?:\s*<\/span>)?\s*<b>/iu;
const TAGGED_NAME_VALUE = /<\/b>\s*([^<>]*?)\s*<b>/giu;
const PUNI_STATUS_VALUE =
  /^(?:【残高[:：][^【】\r\n]+】|【ぷにん法帖Lv\.[0-9]+[^【】\r\n]*】|【経験値[:：][0-9]+\/[0-9]+】|【(?:レベル|総カキコ数)[:：]\s*[0-9]+】|[🥚🐣🐤🐥🐔☭])$/u;
const SIMPLE_WACCHOI_OPEN = "</b>(";
const SIMPLE_WACCHOI_CLOSE = ")<b>";
const SERVER_GENERATED_NAME_SUFFIX_PATTERN = /(?:@|＠)転載禁止\s*$/u;

/** 投稿者名の太字の外側にある、ぷにぷに板のステータスだけを名前索引から外す。 */
function stripTaggedPuniStatus(field: string): string {
  if (!field.includes("<")) return field;
  return field
    .replace(TAGGED_NAME_VALUE, (tag, value: string) =>
      PUNI_STATUS_VALUE.test(value.startsWith("&#") ? decodeHtmlEntities(value) : value) ? "" : tag,
    )
    .trimEnd();
}

/** よく使われる単一ワッチョイ形式を、正規表現や一時配列なしで分離する。 */
function splitSimpleWacchoi(nameField: string): DatNameIdentityFields | null {
  if (!nameField.endsWith(SIMPLE_WACCHOI_CLOSE)) return null;
  const openIndex = nameField.indexOf(SIMPLE_WACCHOI_OPEN);
  if (openIndex < 0 || nameField.indexOf(SIMPLE_WACCHOI_OPEN, openIndex + SIMPLE_WACCHOI_OPEN.length) >= 0) {
    return null;
  }
  if (nameField.includes("警備員[") || nameField.includes("ハンター[") || nameField.includes("ころころ")) return null;

  const valueStart = openIndex + SIMPLE_WACCHOI_OPEN.length;
  const valueEnd = nameField.length - SIMPLE_WACCHOI_CLOSE.length;
  const wacchoi = nameField.slice(valueStart, valueEnd).trim();
  if (!wacchoi.includes("-") || wacchoi.includes("(") || wacchoi.includes(")")) return null;

  const name = nameField.slice(0, openIndex).trimEnd();
  return {
    nameField: name,
    nameIndexField: stripTaggedPuniStatus(name),
    wacchoi,
    secondaryId: "",
    donguri: "",
  };
}

/** 末尾側からハイフンを含む識別子を探し、付加フラグより本来のワッチョイを優先する。 */
function findStructuredWacchoi(taggedGroups: RegExpExecArray[]) {
  for (let index = taggedGroups.length - 1; index >= 0; index -= 1) {
    const match = taggedGroups[index];
    if (match?.[1]?.includes("-")) return match;
  }
  return undefined;
}

/**
 * DATの名前欄末尾に付くワッチョイと追加IDを表示名から分離する。
 * @param nameField DATから取得した未整形の名前欄。
 * @returns 識別子を除いた名前欄と、分離したワッチョイ・追加ID。
 */
export function splitDatNameIdentities(nameField: string): DatNameIdentityFields {
  if (!nameField.includes("<") && !nameField.includes("警備員[") && !nameField.includes("ハンター[")) {
    return { nameField, nameIndexField: nameField, wacchoi: "", secondaryId: "", donguri: "" };
  }
  const simpleWacchoi = splitSimpleWacchoi(nameField);
  if (simpleWacchoi) return simpleWacchoi;

  const taggedGroupPattern = /\s*<\/b>\s*\(([^()]*)\)<b>/giu;
  const taggedGroups = [...nameField.matchAll(taggedGroupPattern)];
  const structuredWacchoi = findStructuredWacchoi(taggedGroups);
  const fallbackWacchoi = nameField.match(/\s*<\/b>\s*\(([^()]*)\)<b>\s*$/iu);
  const wacchoiMatch = structuredWacchoi ?? fallbackWacchoi;
  const wacchoiIndex = structuredWacchoi ? taggedGroups.indexOf(structuredWacchoi) : -1;
  const followingGroup = wacchoiIndex >= 0 ? taggedGroups[wacchoiIndex + 1] : undefined;
  const secondaryIdMatch = followingGroup && /^[0-9a-f]{7}$/iu.test(followingGroup[1] ?? "") ? followingGroup : null;
  const removedIndexes = new Set(
    [wacchoiMatch?.index, secondaryIdMatch?.index].filter((index): index is number => index !== undefined),
  );
  const donguriMatch = nameField.match(DONGURI_ROLE_PATTERN) ?? nameField.match(DONGURI_OUTAGE_PATTERN);
  const identityFreeNameField = nameField.replace(taggedGroupPattern, (match, _value, offset: number) =>
    removedIndexes.has(offset) ? "" : match,
  );
  const nameWithoutRegion = nameField
    .replace(taggedGroupPattern, "")
    .replace(/\s*<small\b[^>]*>\s*\[[^\]\r\n<>]+\]\s*<\/small>\s*$/iu, "");
  const serverGeneratedNameFreeField = stripTaggedPuniStatus(nameWithoutRegion).replace(
    SERVER_GENERATED_NAME_SUFFIX_PATTERN,
    "",
  );

  return {
    nameField: donguriMatch ? identityFreeNameField.replace(donguriMatch[0], "") : identityFreeNameField,
    nameIndexField: donguriMatch
      ? serverGeneratedNameFreeField.replace(donguriMatch[0], "")
      : serverGeneratedNameFreeField,
    wacchoi: wacchoiMatch?.[1].trim() ?? "",
    secondaryId: secondaryIdMatch?.[1].trim() ?? "",
    donguri: donguriMatch?.[1].trim() ?? "",
  };
}
