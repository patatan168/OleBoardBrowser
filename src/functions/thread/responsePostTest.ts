/** 投稿後の画面遷移を、通信・永続保存なしの一時DATで再現する。 */
import type { typeParseDat } from "@/functions/dat/parseDat";

export type ResponsePostTestInput = { name: string; mail: string; message: string };

/** フォーム受付・DAT取得・自分のレス表示を一時スレッド内で共有する。 */
export type ResponsePostTest = {
  submit: (input: ResponsePostTestInput) => void;
  readDat: () => string;
  resolveOwnPostHashes: (posts: readonly typeParseDat[]) => Set<string>;
};

/** DATの区切りやHTMLを本文として保存し、入力改行だけを改行タグにする。 */
function escapeField(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\r\n?|\n/g, "<br>");
}

/** 投稿を受け付けた時だけレスを追記し、通常更新では同じDATを返す。 */
export function createResponsePostTest(initialDat: string): ResponsePostTest {
  let dat = initialDat.endsWith("\n") ? initialDat : `${initialDat}\n`;
  let count = dat.trimEnd().split("\n").length;
  const ownResponseNumbers = new Set<number>();
  return {
    submit({ name, mail, message }) {
      if (!message.trim()) throw new Error("本文を入力してください");
      count += 1;
      ownResponseNumbers.add(count);
      dat += `${escapeField(name.trim() || "投稿検証名無し")}<>${escapeField(mail.trim())}<>2026/09/16(水) 12:05:00 ID:POSTTEST<>${escapeField(message.trim())}<>\n`;
    },
    readDat: () => dat,
    resolveOwnPostHashes: (posts) =>
      new Set(posts.filter((post) => ownResponseNumbers.has(post.index)).map((post) => post.hash)),
  };
}
