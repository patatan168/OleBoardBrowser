/** 投稿候補とDATレスを照合し、一意に確定した自分レスのハッシュを求める。 */
import type { typeParseDat } from "@/functions/dat/parseDat";

const DEVICE_CLOCK_TOLERANCE = 5 * 60 * 1_000;

export type OwnPostCandidate = {
  name: string;
  mail: string;
  body: string;
  baselineResponseCount: number;
  startedAt: number;
  completedAt: number;
};

type PreparedPost = {
  post: typeParseDat;
  name: string;
  mail: string;
  body: string;
  postedAt: number | null;
};

/** 改行形式と前後の余白を吸収してDATと投稿フォームの値を比較する。 */
function normalizeText(value: string) {
  return value.replace(/\r\n?/g, "\n").trim();
}

/** 保存済み候補と新しい投稿の入力を、同じ照合形式へ正規化する。 */
export function normalizeOwnPostCandidate(value: unknown): OwnPostCandidate | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Partial<OwnPostCandidate>;
  if (
    typeof candidate.name !== "string" ||
    typeof candidate.mail !== "string" ||
    typeof candidate.body !== "string" ||
    typeof candidate.baselineResponseCount !== "number" ||
    typeof candidate.startedAt !== "number" ||
    typeof candidate.completedAt !== "number"
  ) {
    return null;
  }

  return {
    name: normalizeText(candidate.name),
    mail: normalizeText(candidate.mail),
    body: normalizeText(candidate.body),
    baselineResponseCount: Math.max(0, Math.floor(candidate.baselineResponseCount)),
    startedAt: candidate.startedAt,
    completedAt: candidate.completedAt,
  };
}

/**
 * 掲示板の日付文字列を日本標準時のUnix時刻へ変換する。
 * @param date ミリ秒や曜日を含み得るdatの日付。
 * @returns 秒精度のUnix時刻。解析不能な場合はnull。
 */
function parseBoardDate(date: string) {
  const match = date.match(/(\d{4})\/(\d{2})\/(\d{2}).*?(\d{2}):(\d{2}):(\d{2})/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  return Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour) - 9, Number(minute), Number(second));
}

/** 投稿候補が存在できるレス番号と投稿時刻の範囲内か判定する。 */
function matchesCandidateWindow(
  preparedPost: PreparedPost,
  candidate: OwnPostCandidate,
  maximumResponseIndex: number | null,
) {
  if (preparedPost.post.index <= candidate.baselineResponseCount) return false;
  if (maximumResponseIndex !== null && preparedPost.post.index > maximumResponseIndex) return false;
  const postTime = preparedPost.postedAt;
  return (
    postTime !== null &&
    postTime >= candidate.startedAt - DEVICE_CLOCK_TOLERANCE &&
    postTime <= candidate.completedAt + DEVICE_CLOCK_TOLERANCE
  );
}

/** 本文・名前を含む強い投稿候補一致か判定する。 */
function matchesCandidate(
  preparedPost: PreparedPost,
  candidate: OwnPostCandidate,
  maximumResponseIndex: number | null,
) {
  if (!matchesCandidateWindow(preparedPost, candidate, maximumResponseIndex)) return false;
  if (preparedPost.body !== candidate.body) return false;
  return !candidate.name || preparedPost.name === candidate.name;
}

/** IDまたはワッチョイが既知の自分レスと一致する候補だけを返す。 */
function findIdentityMatches(matches: PreparedPost[], knownOwnPosts: PreparedPost[]) {
  return matches.filter(({ post }) =>
    knownOwnPosts.some(({ post: known }) => {
      const canCompareId = Boolean(post.id && post.id !== "???" && known.id && known.id !== "???");
      const canCompareSecondaryId = Boolean(
        post.secondaryId && post.secondaryId !== "???" && known.secondaryId && known.secondaryId !== "???",
      );
      const canCompareWacchoi = Boolean(post.wacchoi && known.wacchoi);
      const idMatches = canCompareId && post.id === known.id;
      const secondaryIdMatches = canCompareSecondaryId && post.secondaryId === known.secondaryId;
      const wacchoiMatches = canCompareWacchoi && post.wacchoi === known.wacchoi;
      return idMatches || secondaryIdMatches || wacchoiMatches;
    }),
  );
}

/** レス文字列と日時を候補ごとに再解析しないよう、照合用の値を一度だけ作る。 */
function preparePosts(posts: typeParseDat[]): PreparedPost[] {
  return posts.map((post) => ({
    post,
    name: normalizeText(post.name),
    mail: normalizeText(post.mail),
    body: normalizeText(post.body),
    postedAt: parseBoardDate(post.date),
  }));
}

/** 本文が一致するレスだけを走査できるよう、正規化済み本文で索引化する。 */
function indexPostsByBody(posts: PreparedPost[]) {
  const index = new Map<string, PreparedPost[]>();
  for (const post of posts) {
    const matches = index.get(post.body);
    if (matches) matches.push(post);
    else index.set(post.body, [post]);
  }
  return index;
}

/** 強い一致を優先し、0件の場合だけ既知のID・ワッチョイ一致へフォールバックする。 */
function collectCandidateMatches(
  bodyMatches: PreparedPost[],
  posts: PreparedPost[],
  candidate: OwnPostCandidate,
  maximumResponseIndex: number | null,
  hashes: ReadonlySet<string>,
  knownOwnPosts: PreparedPost[],
) {
  const possibleMatches = bodyMatches.filter(
    (preparedPost) =>
      !hashes.has(preparedPost.post.hash) && matchesCandidate(preparedPost, candidate, maximumResponseIndex),
  );
  if (possibleMatches.length > 0) {
    const sameMailMatches = possibleMatches.filter((preparedPost) => preparedPost.mail === candidate.mail);
    const mailMatches = sameMailMatches.length > 0 ? sameMailMatches : possibleMatches;
    const identityMatches = findIdentityMatches(mailMatches, knownOwnPosts);
    return identityMatches.length > 0 ? identityMatches : mailMatches;
  }

  const fallbackMatches = posts.filter(
    (preparedPost) =>
      !hashes.has(preparedPost.post.hash) && matchesCandidateWindow(preparedPost, candidate, maximumResponseIndex),
  );
  return findIdentityMatches(fallbackMatches, knownOwnPosts);
}

/** 各投稿候補へ異なるレスを割り当てられるか、最大20件の二部マッチングで確認する。 */
function hasCompleteCandidateMatching(matchLists: PreparedPost[][]) {
  const candidateByHash = new Map<string, number>();

  const assign = (candidateIndex: number, visitedHashes: Set<string>): boolean => {
    for (const match of matchLists[candidateIndex]) {
      const hash = match.post.hash;
      if (visitedHashes.has(hash)) continue;
      visitedHashes.add(hash);
      const previousCandidate = candidateByHash.get(hash);
      if (previousCandidate === undefined || assign(previousCandidate, visitedHashes)) {
        candidateByHash.set(hash, candidateIndex);
        return true;
      }
    }
    return false;
  };

  return matchLists.every((_, candidateIndex) => assign(candidateIndex, new Set()));
}

/** 同じ名前・本文を持つ投稿候補をまとめるための安定キーを作る。 */
function getCandidateGroupKey(candidate: OwnPostCandidate) {
  return JSON.stringify([candidate.name, candidate.body]);
}

/** 後続投稿時点の取得済みレス数を、先行候補が存在できるレス番号の上限として使う。 */
function createCandidateUpperBounds(sorted: readonly OwnPostCandidate[]) {
  const upperBounds = new Map<OwnPostCandidate, number | null>();
  for (let index = 0; index < sorted.length; index += 1) {
    const candidate = sorted[index];
    const laterCandidate = sorted
      .slice(index + 1)
      .find((later) => later.baselineResponseCount > candidate.baselineResponseCount);
    upperBounds.set(candidate, laterCandidate?.baselineResponseCount ?? null);
  }
  return upperBounds;
}

/**
 * 投稿候補を確定済みハッシュへ変換する。
 * 1件の確定後に再評価し、以降はIDまたはワッチョイも利用する。
 * 同文連投は候補数とレス数が一致して一対一対応できる場合だけまとめて確定する。
 */
export function matchOwnPostCandidates(
  posts: typeParseDat[],
  initialHashes: ReadonlySet<string>,
  candidates: OwnPostCandidate[],
): { hashes: Set<string>; remaining: OwnPostCandidate[] } {
  const hashes = new Set(initialHashes);
  if (candidates.length === 0) return { hashes, remaining: [] };

  let remaining = [...candidates].sort((left, right) => left.startedAt - right.startedAt);
  const preparedPosts = preparePosts(posts);
  const postsByBody = indexPostsByBody(preparedPosts);
  const upperBounds = createCandidateUpperBounds(remaining);

  while (remaining.length > 0) {
    const knownOwnPosts = preparedPosts.filter(({ post }) => hashes.has(post.hash));
    const matchesByCandidate = new Map<OwnPostCandidate, PreparedPost[]>();
    for (const candidate of remaining) {
      matchesByCandidate.set(
        candidate,
        collectCandidateMatches(
          postsByBody.get(candidate.body) ?? [],
          preparedPosts,
          candidate,
          upperBounds.get(candidate) ?? null,
          hashes,
          knownOwnPosts,
        ),
      );
    }

    const uniqueCandidate = remaining.find((candidate) => matchesByCandidate.get(candidate)?.length === 1);
    if (uniqueCandidate) {
      const matchedPost = matchesByCandidate.get(uniqueCandidate)?.[0];
      if (matchedPost) hashes.add(matchedPost.post.hash);
      remaining = remaining.filter((candidate) => candidate !== uniqueCandidate);
      continue;
    }

    const groups = new Map<string, OwnPostCandidate[]>();
    for (const candidate of remaining) {
      const key = getCandidateGroupKey(candidate);
      groups.set(key, [...(groups.get(key) ?? []), candidate]);
    }

    let resolvedGroup: OwnPostCandidate[] | null = null;
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const matchLists = group.map((candidate) => matchesByCandidate.get(candidate) ?? []);
      const matchedPosts = new Map(matchLists.flat().map((match) => [match.post.hash, match]));
      if (matchedPosts.size !== group.length || !hasCompleteCandidateMatching(matchLists)) continue;
      for (const match of matchedPosts.values()) hashes.add(match.post.hash);
      resolvedGroup = group;
      break;
    }

    if (!resolvedGroup) break;
    const resolvedCandidates = new Set(resolvedGroup);
    remaining = remaining.filter((candidate) => !resolvedCandidates.has(candidate));
  }

  return { hashes, remaining };
}
