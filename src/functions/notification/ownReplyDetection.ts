import type { typeParseDat } from "@/functions/dat/parseDat";
import {
  extractResponseAnchorTargets,
  mayHaveMultipleAnchorTargets,
  resolveResponseAnchorTargets,
} from "../thread/responseAnchor.ts";

export type OwnReply = {
  index: number;
  body: string;
  ownResponseIndexes: readonly number[];
};

/**
 * 前回取得後に追加されたレスから、自分のレス番号を参照する返信だけを抽出する。
 * @param previousPosts 通知済み境界となる更新前のレス一覧。
 * @param currentPosts 更新後のレス一覧。
 * @param ownPostHashes 自分のレスとして確定済みの完全ハッシュ。
 * @param targetLimit 1レスあたりの返信先の上限。0で除外しない。
 * @returns 新着返信と、その返信が参照している自分のレス番号。
 */
export function findNewOwnReplies(
  previousPosts: readonly typeParseDat[],
  currentPosts: readonly typeParseDat[],
  ownPostHashes: ReadonlySet<string>,
  targetLimit?: number,
): OwnReply[] {
  if (previousPosts.length === 0 || ownPostHashes.size === 0) return [];

  const previousHashes = new Set(previousPosts.map((post) => post.hash));
  const ownResponseIndexes = new Set(
    currentPosts.filter((post) => ownPostHashes.has(post.hash)).map((post) => post.index),
  );
  if (ownResponseIndexes.size === 0) return [];

  const replies: OwnReply[] = [];
  for (const post of currentPosts) {
    if (previousHashes.has(post.hash)) continue;
    const anchors = mayHaveMultipleAnchorTargets(post.body)
      ? extractResponseAnchorTargets(post.body, targetLimit)
      : resolveResponseAnchorTargets(post.body, post.anchorTargets);
    const targets = anchors.filter((target) => target !== post.index && ownResponseIndexes.has(target));
    if (targets.length === 0) continue;
    replies.push({ index: post.index, body: post.body, ownResponseIndexes: targets });
  }
  return replies;
}
