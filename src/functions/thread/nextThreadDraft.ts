const TITLE_NUMBER_PATTERN = /[0-9０-９]+/g;
const WACCHOI_COMMAND_PATTERN = /^!extend:[^:\r\n]*:v{3,}(?::[^\r\n]*)?$/i;

/** 全角数字を数値変換できる半角数字へ揃える。 */
function toAsciiDigits(value: string) {
  return value.replace(/[０-９]/g, (digit) => String(digit.charCodeAt(0) - 0xff10));
}

/** 半角数字列を全角数字列へ戻す。 */
function toFullWidthDigits(value: string) {
  return value.replace(/[0-9]/g, (digit) => String.fromCharCode(Number(digit) + 0xff10));
}

/**
 * スレッドタイトル内で最後に現れる数字を1増やす。
 * 全角表記と先頭ゼロは可能な範囲で維持し、数字がない場合は元のタイトルを返す。
 */
export function incrementThreadTitle(title: string) {
  const matches = Array.from(title.matchAll(TITLE_NUMBER_PATTERN));
  const match = matches.at(-1);
  if (!match || match.index === undefined) return title;

  const originalDigits = match[0];
  const asciiDigits = toAsciiDigits(originalDigits);
  const current = Number(asciiDigits);
  if (!Number.isSafeInteger(current)) return title;

  const incremented = String(current + 1).padStart(asciiDigits.length, "0");
  const nextDigits = /^[０-９]+$/.test(originalDigits) ? toFullWidthDigits(incremented) : incremented;
  return `${title.slice(0, match.index)}${nextDigits}${title.slice(match.index + originalDigits.length)}`;
}

/**
 * レス1にワッチョイ用コマンドがあれば、次スレ作成時に消費される1行分を本文先頭へ補う。
 * @param body 引き継ぐレス1の本文。
 * @returns コマンドを補った次スレ本文。対象コマンドがなければ元の本文。
 */
export function prependWacchoiCommandForNextThread(body: string) {
  const command = body
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => WACCHOI_COMMAND_PATTERN.test(line));

  return command ? `${command}\n${body}` : body;
}

/**
 * 次スレ本文の末尾へ、前スレとして現在のタイトルと閲覧用URLを追記する。
 * @param body 引き継ぐレス1の本文。
 * @param title 現在のスレッドタイトル。
 * @param threadUrl DAT URLではない現在のスレッド閲覧URL。
 * @returns 前スレ情報を直前の本文から改行して追記した次スレ本文。
 */
export function appendPreviousThreadReference(body: string, title: string, threadUrl: string) {
  const trimmedBody = body.trimEnd();
  return trimmedBody ? `${trimmedBody}\n${title}\n${threadUrl}` : `${title}\n${threadUrl}`;
}
