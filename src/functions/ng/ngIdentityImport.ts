export type NgIdentityPatterns = {
  wacchoi: string[];
  id: string[];
};

/**
 * レス本文からワッチョイ末尾と `ID:` 付きIDを出現順に抽出する。
 * @param body 表示済みのレス本文。
 * @param knownIds スレッド内に実在し、`ID:`なしでも抽出を許可するID。
 * @returns 重複と不完全な断片を除いた識別子。
 */
export function extractNgIdentityPatternsFromBody(body: string, knownIds: readonly string[] = []): NgIdentityPatterns {
  /** 指定形式の識別子を出現順に集める。 */
  const collect = (expression: RegExp): string[] => {
    const patterns: string[] = [];
    const seen = new Set<string>();
    for (const match of body.matchAll(expression)) {
      const pattern = match[1];
      if (!pattern || seen.has(pattern)) continue;
      seen.add(pattern);
      patterns.push(pattern);
    }
    return patterns;
  };
  const ids = collect(/(?:^|[^0-9A-Za-z])ID\s*[:：]\s*([0-9A-Za-z+/]{4,16})(?=$|[^0-9A-Za-z+/])/giu);
  const seenIds = new Set(ids);
  const isIdCharacter = (character: string | undefined) => character !== undefined && /[0-9A-Za-z+/]/u.test(character);
  for (const knownId of knownIds) {
    if (knownId.length < 4 || knownId === "???" || seenIds.has(knownId)) continue;
    let matchIndex = body.indexOf(knownId);
    while (matchIndex >= 0) {
      const before = body[matchIndex - 1];
      const after = body[matchIndex + knownId.length];
      if (!isIdCharacter(before) && !isIdCharacter(after)) {
        seenIds.add(knownId);
        ids.push(knownId);
        break;
      }
      matchIndex = body.indexOf(knownId, matchIndex + knownId.length);
    }
  }
  return {
    wacchoi: collect(/(?:^|[^0-9A-Za-z])([0-9A-Fa-f]{4}-[0-9A-Za-z]{4})(?=$|[^0-9A-Za-z])/gu),
    id: ids,
  };
}
