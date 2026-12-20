export type ResponseBodyWhitespaceDisplaySettings = {
  collapseLargeResponseBlankLineRuns: boolean;
  trimResponseTrailingBlankLines: boolean;
  trimResponseLineEndWhitespace: boolean;
};

const LINE_WHITESPACE_PATTERN = /^[\t\r \u00a0\u3000]*$/u;
const LINE_WHITESPACE_CHARACTER = /[\t\r \u00a0\u3000]/u;

/** 行末から空白だけを辿り、長い行中空白での正規表現の再試行を防ぐ。 */
function trimLineEnd(line: string): string {
  let end = line.length;
  while (end > 0 && LINE_WHITESPACE_CHARACTER.test(line[end - 1])) end -= 1;
  return end === line.length ? line : line.slice(0, end);
}

/** 3行以上連続する空行を、表示上の空行1行へまとめる。 */
function collapseLargeBlankLineRuns(lines: string[]): void {
  let write = 0;
  for (let index = 0; index < lines.length; index += 1) {
    if (!LINE_WHITESPACE_PATTERN.test(lines[index] ?? "")) {
      lines[write++] = lines[index];
      continue;
    }
    let runEnd = index + 1;
    while (runEnd < lines.length && LINE_WHITESPACE_PATTERN.test(lines[runEnd] ?? "")) runEnd += 1;
    const runLength = runEnd - index;
    if (runLength >= 3) lines[write++] = "";
    else {
      for (let read = index; read < runEnd; read++) lines[write++] = lines[read];
    }
    index = runEnd - 1;
  }
  lines.length = write;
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
  const collapse = settings.collapseLargeResponseBlankLineRuns && !asciiArt;
  if (!collapse && !settings.trimResponseTrailingBlankLines && !settings.trimResponseLineEndWhitespace) return body;

  // 複数設定が有効でも、本文全体の分割と結合は各1回に抑える。
  const lines = body.split("\n");
  if (settings.trimResponseTrailingBlankLines) {
    while (lines.length > 0 && LINE_WHITESPACE_PATTERN.test(lines.at(-1) ?? "")) lines.pop();
  }
  if (collapse) collapseLargeBlankLineRuns(lines);
  if (settings.trimResponseLineEndWhitespace) {
    for (let i = 0; i < lines.length; i++) lines[i] = trimLineEnd(lines[i]);
  }
  return lines.join("\n");
}
