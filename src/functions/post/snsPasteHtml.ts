/** 公開ページの限定的なHTML属性・構造化JSONを、スクリプトを実行せず読み取る。 */
export type MetadataRecord = Record<string, unknown>;

/** JSON値がキーを持つオブジェクトなら返す。 */
export function asMetadataRecord(value: unknown): MetadataRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as MetadataRecord) : {};
}

/** HTML文字参照をプレーンテキストへ戻す。不正なコードポイントはそのまま残す。 */
export function decodeMetadataText(value: string): string {
  const named: Readonly<Record<string, string>> = { amp: "&", apos: "'", quot: '"', lt: "<", gt: ">", nbsp: " " };
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (!code.startsWith("#")) return named[code.toLowerCase()] ?? entity;
    const hex = /^#x/i.test(code);
    const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
    return point >= 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff)
      ? String.fromCodePoint(point)
      : entity;
  });
}

/** 引用符付きのHTML属性を読み取る。属性名だけ小文字に揃える。 */
export function readMetadataAttributes(tag: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const match of tag.matchAll(/([:\w-]+)\s*=\s*(["'])([\s\S]*?)\2/g)) {
    values.set((match[1] ?? "").toLowerCase(), decodeMetadataText(match[3] ?? ""));
  }
  return values;
}

/** meta要素を読み取り、同名の画像候補も順序を保って残す。 */
export function readPageMetadata(html: string): Map<string, string[]> {
  const values = new Map<string, string[]>();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attributes = readMetadataAttributes(match[0]);
    const key = attributes.get("property") ?? attributes.get("name") ?? attributes.get("itemprop");
    const content = attributes.get("content");
    if (key && content) values.set(key.toLowerCase(), [...(values.get(key.toLowerCase()) ?? []), content]);
  }
  return values;
}

/** JSON-LDの主対象だけをたどり、推薦一覧やコメント内の動画を混ぜない。 */
export function readStructuredMetadata(html: string): MetadataRecord[] {
  const records: MetadataRecord[] = [];
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (readMetadataAttributes(match[1] ?? "").get("type") !== "application/ld+json") continue;
    try {
      const pending: unknown[] = [JSON.parse(match[2] ?? "")];
      for (let index = 0; index < pending.length && index < 100; index++) {
        const item = pending[index];
        if (Array.isArray(item)) {
          pending.push(...item);
          continue;
        }
        const record = asMetadataRecord(item);
        records.push(record);
        if (record["@graph"]) pending.push(record["@graph"]);
        if (record.mainEntity) pending.push(record.mainEntity);
      }
    } catch {
      // 壊れた構造化JSONは採用せず、公開meta要素を使う。
    }
  }
  return records;
}

/** 代入式などに埋め込まれたJSONオブジェクトを括弧と文字列境界で切り出す。 */
export function readAssignedMetadata(html: string, pattern: RegExp): MetadataRecord {
  const match = pattern.exec(html);
  if (!match) return {};
  const start = match.index + match[0].length;
  if (html[start] !== "{") return {};
  let depth = 0;
  let quoted = false;
  let escaped = false;
  for (let index = start; index < html.length; index++) {
    const char = html[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try {
        return asMetadataRecord(JSON.parse(html.slice(start, index + 1)));
      } catch {
        return {};
      }
    }
  }
  return {};
}

/** URL欄に入る値から、改行や認証情報のない公開HTTPS URLだけを返す。 */
export function readMetadataUrl(value: unknown): string | null {
  if (typeof value !== "string" || /[\s<>]/u.test(value)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !host.includes(".") ||
      host.includes(":") ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      /\.(?:local|localhost|internal)$/.test(host)
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}
