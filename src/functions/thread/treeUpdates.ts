/** 更新で届いた返信を次の更新までツリー末尾へ集める。 */
import type { typeParseDat } from "@/functions/dat/parseDat";
import { createTreeRow, type TreeResponse } from "./createResponseTree";

type DisplayedBranch = { start: number; end: number; numbers: number[] };
type TreeUpdate = { before: number; after: number; retained: number[][] };
type Branch = { items: TreeResponse[]; parentNumber: number | null };

/** 番号と位置が一致するレスは直接取り出す。ツリー順やNGによる欠番は一度の走査で補う。 */
function resolveRows<T extends { index: number }>(selected: Map<number, T | undefined>, rows: readonly T[]) {
  let missing = selected.size;
  for (const number of selected.keys()) {
    const item = rows[number - 1];
    if (item?.index === number) {
      selected.set(number, item);
      missing--;
    }
  }
  if (!missing) return;
  for (const item of rows) {
    if (!selected.has(item.index) || selected.get(item.index)) continue;
    selected.set(item.index, item);
    if (--missing === 0) return;
  }
}

/** 取得成功時にだけ前回の末尾を整理する。少しでも読んでいる枝は全体をその場に残す。 */
export function nextTreeUpdate(
  branches: readonly DisplayedBranch[],
  firstVisible: number,
  lastVisible: number,
  before: number,
  after: number,
  previous?: TreeUpdate | null,
): TreeUpdate | null {
  if (!before || after < before) return null;
  const retained: number[][] = [];
  for (const branch of branches) {
    if (branch.start <= lastVisible && firstVisible <= branch.end) retained.push(branch.numbers);
  }
  // 末尾待機中、前回と同じ枝をすべて残せる場合は表示用レスの参照も維持する。
  if (before === after && previous?.after === after && retained.length > 0 && retained.length === branches.length) {
    return previous;
  }
  return retained.length || after > before ? { before, after, retained } : null;
}

/**
 * 直接の返信先ごとに新着をまとめ、枝の内部は通常ツリーと同じ深さ優先順にする。
 * 再掲は最初の返信に付け、仮想リストのキー・既読位置・レス数は元のレスだけで管理する。
 */
export function arrangeTreeUpdates(
  tree: readonly TreeResponse[],
  posts: readonly typeParseDat[],
  update: TreeUpdate | null,
  visibleContent: readonly typeParseDat[],
) {
  const branches: DisplayedBranch[] = [];
  if (!update || posts.length !== update.after) return { items: tree, branches };
  // 新着と、前回読んでいた枝のレスだけを索引化する。
  const incoming: number[] = [];
  for (let i = update.before; i < posts.length; i++) incoming.push(posts[i].index);
  const byNumber = new Map<number, TreeResponse | undefined>();
  for (const group of update.retained) {
    for (const number of group) byNumber.set(number, undefined);
  }
  for (const number of incoming) byNumber.set(number, undefined);
  resolveRows(byNumber, tree);
  const quoteTargets = new Map<number, typeParseDat | undefined>();
  const membership = new Map<number, Branch>();
  const groups: Branch[] = [];

  /** 各更新内で最初に現れた返信の順に枝を作る。異なる更新の同一親とは分ける。 */
  function groupReplies(numbers: readonly number[]) {
    const inGroup = new Set(numbers);
    const byParent = new Map<number, Branch>();
    for (const number of numbers) {
      const item = byNumber.get(number);
      if (!item) continue;
      // 同じ更新の親や後から届いた未来の親は、ツリー順に走査するときに枝を引き継ぐ。
      const parent = item.treeParent;
      if (parent != null && (inGroup.has(parent) || (parent > number && byNumber.has(parent)))) continue;
      const key = item.treeParent ?? number;
      let branch = byParent.get(key);
      if (!branch) {
        branch = { items: [], parentNumber: item.treeParent ?? null };
        if (item.treeParent != null) quoteTargets.set(item.treeParent, undefined);
        groups.push(branch);
        byParent.set(key, branch);
      }
      membership.set(number, branch);
    }
  }

  for (const numbers of update.retained) groupReplies(numbers);
  groupReplies(incoming);
  // 引用元は本文を読めるレスだけから解決し、NGで伏せた内容を出さない。
  resolveRows(quoteTargets, visibleContent);
  const items: TreeResponse[] = [];
  for (const item of tree) {
    // 整理した返信の親がまだ可視なら、その枝に戻す。
    const branch = membership.get(item.index) ?? (item.treeParent ? membership.get(item.treeParent) : undefined);
    if (branch) {
      membership.set(item.index, branch);
      branch.items.push(item);
    } else items.push(item);
  }
  for (const { items: replies, parentNumber } of groups) {
    const target = parentNumber === null ? undefined : quoteTargets.get(parentNumber);
    const parent = target && createTreeRow(target, 0, null);
    const start = items.length;
    const base = (replies[0].treeDepth ?? 0) - (parent ? 1 : 0);
    for (const item of replies) {
      const depth = Math.max(0, (item.treeDepth ?? 0) - base);
      const quote = item === replies[0] ? parent : undefined;
      if (!quote && item.treeDepth === depth) {
        items.push(item);
        continue;
      }
      const row = createTreeRow(item, depth, item.treeParent ?? null);
      if (quote) row.treeRepost = quote;
      items.push(row);
    }
    branches.push({ start, end: items.length - 1, numbers: replies.map((item) => item.index) });
  }
  return { items, branches };
}
