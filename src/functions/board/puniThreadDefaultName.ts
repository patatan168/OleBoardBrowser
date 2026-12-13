/** ぷにぷに板のスレ主が設定した名無し名を、設定が変わったレス番号と組にして扱う。 */
import { splitStandardDatLine } from "../dat/datLineFields.ts";
import { formatDatBody } from "../dat/formatDatBody.ts";

export type ThreadDefaultNameChange = readonly [index: number, name: string];
export type ResponseDefaultName =
  | string
  | null
  | undefined
  | {
      board: string | null | undefined;
      changes: readonly ThreadDefaultNameChange[];
    };

const RECEIPT = "★デフォルトの名無しさんを【";
const RECEIPT_PATTERN = /<hr\s*\/?>\s*★デフォルトの名無しさんを【([^\r\n]*?)】にしたぶい！/giu;

/** 名無し指定に埋め込まれたサーバーの合計表示を、太字タグを判別できる段階で除く。 */
function formatPuniNameCommand(raw: string) {
  return formatDatBody(raw.replace(/合計:<b>[0-9]+<\/b>/gu, ""));
}

/** 板のURLがぷにぷに掲示板の配信元か確認する。 */
export function isPuniBoardUrl(url: string) {
  return /^https?:\/\/bbs\.punipuni\.eu(?::\d+)?\//iu.test(url);
}

/**
 * 通常DATから名無し設定の変更履歴を抽出する。最初のレス以外はサーバーの水平線付き完了通知を要求する。
 * 名前に展開されるレベル・経験値などは、DATの名前索引から除いた装飾に対応する。
 */
export function readPuniThreadDefaultNames(datText: string): ThreadDefaultNameChange[] {
  const lastReceipt = datText.lastIndexOf(RECEIPT);
  const changes: ThreadDefaultNameChange[] = [];
  let index = 0;
  for (let start = 0; start < datText.length && (index === 0 || start <= lastReceipt); ) {
    const newline = datText.indexOf("\n", start);
    const line = datText.slice(start, newline < 0 ? datText.length : newline);
    start = newline < 0 ? datText.length : newline + 1;
    if (!line.trimStart()) continue;
    index += 1;
    if (!line.includes(RECEIPT) && (index !== 1 || !line.includes("!774:"))) continue;
    const { body } = splitStandardDatLine(line, line.indexOf("<>"));
    let template: string | undefined;
    for (const match of body.matchAll(RECEIPT_PATTERN)) template = formatPuniNameCommand(match[1]).trim();
    if (template === undefined && index === 1) {
      template = /^\s*!774:([^\n]+)$/mu.exec(formatPuniNameCommand(body))?.[1].trim();
    }
    if (!template) continue;
    const name = template.replace(/!(?:level|ninja|exp|total|puni)/gu, "").trim();
    if (changes.at(-1)?.[1] !== name) changes.push([index, name]);
  }
  return changes;
}

/** レス番号以下で最後に有効になったスレッド名無しを返す。設定前は板設定の値を使う。 */
export function getDefaultNameAtResponse(value: ResponseDefaultName, index: number) {
  if (!value || typeof value === "string") return value;
  let low = 0;
  let high = value.changes.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (value.changes[middle][0] <= index) low = middle + 1;
    else high = middle;
  }
  return low === 0 ? value.board : value.changes[low - 1][1];
}

/** 同じスレッドを開き直した場合は、変更履歴が同じなら既存の名前索引を再利用する。 */
export function sameThreadNameChanges(
  previous: readonly ThreadDefaultNameChange[] | undefined,
  next: readonly ThreadDefaultNameChange[] | undefined,
) {
  return (
    previous === next ||
    ((previous?.length ?? 0) === (next?.length ?? 0) &&
      (next?.every(([index, name], i) => previous?.[i][0] === index && previous[i][1] === name) ?? true))
  );
}
