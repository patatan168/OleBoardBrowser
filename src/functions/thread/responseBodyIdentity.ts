/** 本文中の既知ワッチョイを、文字の接頭辞を共有して最長一致で分割する。 */
export type ResponseBodyIdentitySegment = {
  text: string;
  wacchoi?: string;
};

type IdentityNode = { next: Map<number, IdentityNode>; value?: string };
type IdentityIndex = { root: IdentityNode; starts: RegExp | null };
const knownWacchoiIndexCache = new WeakMap<object, IdentityIndex>();

/** 同じ集合の照合索引を再利用し、各位置で全ワッチョイを順番に照合しない。 */
function getKnownWacchoiIndex(knownWacchois: ReadonlySet<string>): IdentityIndex {
  const cached = knownWacchoiIndexCache.get(knownWacchois);
  if (cached) return cached;
  const root: IdentityNode = { next: new Map() };
  for (const value of knownWacchois) {
    if (!value) continue;
    let node = root;
    for (const character of value) {
      const codePoint = character.codePointAt(0);
      if (codePoint === undefined) continue;
      let child = node.next.get(codePoint);
      if (!child) {
        child = { next: new Map() };
        node.next.set(codePoint, child);
      }
      node = child;
    }
    node.value = value;
  }
  // 候補が始まらない通常文の全文字をJSで照合せず、文字検索へ任せる。
  const firstCharacters = [...root.next.keys()].map((codePoint) => `\\u{${codePoint.toString(16)}}`).join("");
  const index = { root, starts: firstCharacters ? new RegExp(`[${firstCharacters}]`, "gu") : null };
  knownWacchoiIndexCache.set(knownWacchois, index);
  return index;
}

/** 指定位置から索引をたどり、途中で終わる候補より長い一致を優先する。 */
function findLongestIdentity(text: string, offset: number, root: IdentityNode): string | undefined {
  let node: IdentityNode | undefined = root;
  let cursor = offset;
  let match: string | undefined;
  for (
    let codePoint = text.codePointAt(cursor);
    node && codePoint !== undefined;
    codePoint = text.codePointAt(cursor)
  ) {
    node = node.next.get(codePoint);
    cursor += codePoint > 0xffff ? 2 : 1;
    if (node?.value !== undefined) match = node.value;
  }
  return match;
}

/** 左から最初に一致する位置を探し、その位置で最も長いワッチョイを採用する。 */
export function splitResponseTextByKnownWacchois(
  text: string,
  knownWacchois: ReadonlySet<string>,
): ResponseBodyIdentitySegment[] {
  if (!text) return [];
  const { root, starts } = getKnownWacchoiIndex(knownWacchois);
  if (!starts) return [{ text }];
  const segments: ResponseBodyIdentitySegment[] = [];
  let offset = 0;
  let plainStart = 0;
  for (const candidate of text.matchAll(starts)) {
    if (candidate.index < offset) continue;
    offset = candidate.index;
    const match = findLongestIdentity(text, offset, root);
    if (match === undefined) continue;
    if (offset > plainStart) segments.push({ text: text.slice(plainStart, offset) });
    segments.push({ text: match, wacchoi: match });
    offset += match.length;
    plainStart = offset;
  }
  if (plainStart < text.length) segments.push({ text: text.slice(plainStart) });
  return segments;
}
