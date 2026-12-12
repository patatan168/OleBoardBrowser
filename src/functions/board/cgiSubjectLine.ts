/** CGI形式のスレッド一覧を使う掲示板で、subject.txtの1行を解析する。 */

/** スレッドキー・タイトル・末尾のレス数を取り出し、対象形式に一致しない行はnullを返す。 */
export function parseCgiSubjectLine(line: string) {
  const match = line.match(/^(\d+)\.cgi,(.*)\((\d+)\)\s*$/u);
  if (!match) return null;
  return { key: match[1], title: match[2].trim(), responseCount: Number(match[3]) };
}
