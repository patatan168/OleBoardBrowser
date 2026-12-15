/** DATが公開されていないスレッドの閲覧HTMLを、既存のDAT解析へ接続する。 */

/** 対応ホストの通常DAT URLだけを、全レス取得用の閲覧URLへ変換する。 */
export function getReadCgiFallbackUrl(datUrl: string): string | null {
  try {
    const url = new URL(datUrl);
    const match = url.pathname.match(/^\/([^/]+)\/dat\/(\d+)\.dat$/u);
    if (!/(?:^|\.)5ch\.(?:io|net)$/iu.test(url.hostname) || !match) return null;
    return `${url.origin}/test/read.cgi/${match[1]}/${match[2]}/`;
  } catch {
    return null;
  }
}

/** 属性順や追加クラスに依存せず、指定クラスの要素の内側を取り出す。 */
function getElementContent(html: string, tag: string, className: string): string | null {
  const opening = new RegExp(`<${tag}\\b[^>]*\\bclass=["']([^"']*)["'][^>]*>`, "giu");
  for (const match of html.matchAll(opening)) {
    if (!match[1].split(/\s+/u).includes(className)) continue;
    const start = match.index + match[0].length;
    const tags = new RegExp(`</?${tag}\\b[^>]*>`, "giu");
    tags.lastIndex = start;
    let depth = 1;
    for (let next = tags.exec(html); next; next = tags.exec(html)) {
      depth += next[0].startsWith("</") ? -1 : 1;
      if (depth === 0) return html.slice(start, next.index);
    }
    return null;
  }
  return null;
}

/** HTMLの装飾だけを除き、文字参照はDAT解析まで保持する。 */
function stripTags(value: string): string {
  return value.replace(/<[^>]*>/gu, "").trim();
}

/** 名前欄のメールリンクを復元する。配信側によるメール難読化にも対応する。 */
function getMail(name: string): string {
  const mail = name.match(/href=["']mailto:([^"']*)["']/iu)?.[1];
  if (mail !== undefined) return mail;
  const encoded = name.match(/\/cdn-cgi\/l\/email-protection#([a-f0-9]+)/iu)?.[1];
  if (!encoded || encoded.length % 2 !== 0) return "";
  const key = Number.parseInt(encoded.slice(0, 2), 16);
  let decoded = "";
  for (let index = 2; index < encoded.length; index += 2) {
    decoded += String.fromCharCode(Number.parseInt(encoded.slice(index, index + 2), 16) ^ key);
  }
  return decoded;
}

/**
 * 閲覧HTMLの全レスを通常DATへ変換する。番号欠落・認証ページ・未知の形式は成功扱いしない。
 * @throws タイトルまたは連続した全レスを取得できない場合。
 */
export function readCgiHtmlToDat(html: string): string {
  const title = stripTags(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/iu)?.[1] ?? "");
  const starts = [...html.matchAll(/<div\b[^>]*\bid=["'](\d+)["'][^>]*\bclass=["'][^"']*\bpost\b[^"']*["'][^>]*>/giu)];
  if (!title || starts.length === 0) throw new Error("閲覧ページからレスを取得できませんでした");
  const lines = starts.map((start, index) => {
    if (Number(start[1]) !== index + 1) throw new Error("閲覧ページのレス番号が連続していません");
    const post = html.slice(start.index, starts[index + 1]?.index);
    const name = getElementContent(post, "span", "postusername");
    const date = getElementContent(post, "time", "date") ?? getElementContent(post, "span", "date");
    const uid = getElementContent(post, "button", "uid") ?? getElementContent(post, "span", "uid") ?? "";
    // 閲覧ページがIDに添えるスレ内投稿数は、DATの識別子から除く。
    const datUid = stripTags(uid.replace(/<span\b[^>]*\bclass=["']uid-count["'][^>]*>[\s\S]*?<\/span>/giu, ""));
    const body = getElementContent(post, "div", "post-content");
    if (name === null || date === null || body === null) throw new Error("閲覧ページのレス形式を認識できません");
    // 名前の太字境界はワッチョイ判定に必要なため残す。
    const datName = name.replace(/<\/?(?!b\b)[a-z][^>]*>/giu, "");
    return [datName, getMail(name), `${stripTags(date)} ${datUid}`.trim(), body, index === 0 ? title : ""]
      .map((field) => field.replace(/<>/gu, "&lt;&gt;").replace(/[\r\n]+/gu, " "))
      .join("<>");
  });
  return `${lines.join("\n")}\n`;
}
