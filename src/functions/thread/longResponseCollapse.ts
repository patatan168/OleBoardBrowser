/** 長文レスの文字数判定と先頭の省略表示を共通化する。 */

/** Unicodeのコードポイント単位で判定し、しきい値を超えた本文の先頭を返す。 */
export function getCollapsedResponseBody(body: string, threshold: number): string | null {
  // UTF-16の長さが上限内ならコードポイント数も必ず収まる。
  if (body.length <= threshold) return null;
  let offset = 0;
  let count = 0;
  for (const character of body) {
    if (count === threshold) return `${body.slice(0, offset).trimEnd()}…`;
    offset += character.length;
    count += 1;
  }
  return null;
}
