export type ResponseBodyWhitespaceDisplaySettings = {
  collapseLargeResponseBlankLineRuns: boolean;
  trimResponseTrailingBlankLines: boolean;
  trimResponseLineEndWhitespace: boolean;
};

const LINE_WHITESPACE_PATTERN = /^[\t\r \u00a0\u3000]*$/u;
const LINE_END_WHITESPACE_PATTERN = /[\t\r \u00a0\u3000]+$/u;

/** 3行以上連続する空行を、表示上の空行1行へまとめる。 */
function collapseLargeBlankLineRuns(body: string) {
  const lines = body.split("\n");
  const result: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!LINE_WHITESPACE_PATTERN.test(lines[index] ?? "")) {
      result.push(lines[index] ?? "");
      continue;
    }
    let runEnd = index + 1;
    while (runEnd < lines.length && LINE_WHITESPACE_PATTERN.test(lines[runEnd] ?? "")) runEnd += 1;
    const runLength = runEnd - index;
    if (runLength >= 3) result.push("");
    else result.push(...lines.slice(index, runEnd));
    index = runEnd - 1;
  }
  return result.join("\n");
}

/**
 * 保存された本文を変更せず、レス表示にだけ空白設定を適用する。
 *
 * @param body 元のレス本文。
 * @param settings 空行・行末空白の表示設定。
 * @param asciiArt AA表示として扱う場合は連続空行を維持する。
 * @returns 画面描画と表示用トークン解析に使う本文。
 */
export function formatResponseBodyForDisplay(
  body: string,
  settings: ResponseBodyWhitespaceDisplaySettings,
  asciiArt: boolean,
) {
  let formatted = settings.trimResponseLineEndWhitespace
    ? body
        .split("\n")
        .map((line) => line.replace(LINE_END_WHITESPACE_PATTERN, ""))
        .join("\n")
    : body;

  if (settings.trimResponseTrailingBlankLines) {
    const lines = formatted.split("\n");
    while (lines.length > 0 && LINE_WHITESPACE_PATTERN.test(lines.at(-1) ?? "")) lines.pop();
    formatted = lines.join("\n");
  }
  if (settings.collapseLargeResponseBlankLineRuns && !asciiArt) {
    formatted = collapseLargeBlankLineRuns(formatted);
  }
  return formatted;
}
