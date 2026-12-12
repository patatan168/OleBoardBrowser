import { formatBoardLocalRule, getBoardLocalRuleUrl } from "@/functions/board/boardLocalRule";
import { decodeTextBuffer, fetchResource, getLegacyTextEncoding } from "@/functions/common/fetchText";
import { readResponseBytes } from "@/functions/common/readResponseBytes";

const MAX_BOARD_LOCAL_RULE_BYTES = 512 * 1024;

/**
 * 板が公開するhead.txtを取得し、表示用のローカルルールへ変換する。
 * @param boardUrl 取得対象の板URL。
 * @param signal 画面終了時などに取得を中断するシグナル。
 * @returns 整形済み本文。未公開、削除済み、または空の場合はnull。
 * @throws 通信失敗、HTTPエラー、サイズ上限超過時。
 */
export async function fetchBoardLocalRule(boardUrl: string, signal?: AbortSignal) {
  const ruleUrl = getBoardLocalRuleUrl(boardUrl);
  const response = await fetchResource(ruleUrl, undefined, "default", signal);
  if (response.status === 404 || response.status === 410) return null;
  if (!response.ok) throw new Error(`ローカルルールの取得に失敗しました (HTTP ${response.status})`);

  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_BOARD_LOCAL_RULE_BYTES) {
    throw new Error("ローカルルールのサイズが上限を超えています");
  }
  const bytes = await readResponseBytes(response, signal, undefined, (_chunk, receivedByteLength) => {
    if (receivedByteLength > MAX_BOARD_LOCAL_RULE_BYTES) {
      throw new Error("ローカルルールのサイズが上限を超えています");
    }
  });
  const html = decodeTextBuffer(bytes, getLegacyTextEncoding(ruleUrl, response.headers.get("content-type")));
  return formatBoardLocalRule(html, boardUrl) || null;
}
