const KAKIKOMI_SEPARATOR = "--------------------------------------------";

export type KakikomiEntry = {
  postedAt: number;
  subject: string;
  url: string;
  name: string;
  mail: string;
  body: string;
};

function padTwoDigits(value: number) {
  return String(value).padStart(2, "0");
}

/** kakikomi.txt互換のローカル投稿日時へ変換する。 */
function formatPostedAt(postedAt: number) {
  const date = new Date(postedAt);
  return `${padTwoDigits(date.getFullYear() % 100)}/${padTwoDigits(date.getMonth() + 1)}/${padTwoDigits(date.getDate())} ${padTwoDigits(date.getHours())}:${padTwoDigits(date.getMinutes())}:${padTwoDigits(date.getSeconds())}`;
}

/** 本文の改行をCRLFへ統一し、末尾の空行を取り除く。 */
function normalizeBody(body: string) {
  return body.replace(/\r\n?/g, "\n").replace(/\n+$/u, "").replace(/\n/g, "\r\n");
}

/**
 * 1回の投稿をJane Xeno互換のkakikomi.txtエントリへ変換する。
 * @param entry 投稿日時、投稿先、名前、メール、本文。
 * @returns UTF-8ファイルへ連結できるCRLF区切りのテキスト。
 */
export function formatKakikomiEntry(entry: KakikomiEntry) {
  return [
    KAKIKOMI_SEPARATOR,
    `Date   : ${formatPostedAt(entry.postedAt)}`,
    `Subject: ${entry.subject}`,
    `URL    : ${entry.url}`,
    `FROM   : ${entry.name}`,
    `MAIL   : ${entry.mail}`,
    "",
    normalizeBody(entry.body),
    "",
    "",
  ].join("\r\n");
}
