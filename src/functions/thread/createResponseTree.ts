/** 通常一覧とポップアップの参照関係を、重複しない返信ツリーへ組み立てる。 */

import type { typeParseDat } from "@/functions/dat/parseDat";
import { indexResponseAnchors, type ResponseSources } from "@/functions/thread/responseAnchor";
import type { DisplayedResponseLookup } from "./displayedResponseCache";

const MAX_TREE_INDENT_LEVEL = 10;

export type ResponseAnchorTargetIndexes = ReadonlyMap<number, readonly number[]>;

/**
 * ツリー表示時だけ深さと親番号を付加するレス。
 * 通常表示は解析済みDATの参照をそのまま使い、未指定値を深さ0・親なしとして扱う。
 */
export type TreeResponse = typeParseDat & {
  /** 更新直後の枝の先頭でだけ再掲する既存の安価先。 */
  treeRepost?: typeParseDat;
  /** 根から数えた実際の返信の深さ。 */
  treeDepth?: number;
  treeParent?: number | null;
  /** 返信の深さに応じた表示用の字下げ段。最大10段。 */
  treeIndentLevel?: number;
  /** ポップアップで全安価のつながりを共有する会話の起点。直接の返信先とは区別する。 */
  treeConversationRoot?: number;
};

/** 各レス本文の安価先を、存在するレスだけに絞って出現順で保持する。 */
export function createResponseAnchorTargetIndexes(items: readonly typeParseDat[]): Map<number, readonly number[]> {
  let hasIndex: ((index: number) => boolean) | undefined;
  const targetsByResponse = new Map<number, readonly number[]>();
  for (const item of items) {
    if (!item.anchorTargets?.length) continue;
    hasIndex ??= createIndexLookup(items);
    if (item.anchorTargets.length === 1) {
      if (hasIndex(item.anchorTargets[0])) targetsByResponse.set(item.index, item.anchorTargets);
      continue;
    }
    const targets = filterExistingAnchorTargets(item.anchorTargets, hasIndex);
    if (targets.length > 0) targetsByResponse.set(item.index, targets);
  }
  return targetsByResponse;
}

/** 表示用の安価先を再利用し、過去レスが受けた安価を返信元ごとに1件として集計する。 */
export function createResponseAnchorModel(items: readonly typeParseDat[]) {
  const responseAnchorTargetIndexes = createResponseAnchorTargetIndexes(items);
  const responseReferenceCounts = new Map<number, number>();
  if (responseAnchorTargetIndexes.size > 0) {
    for (const item of items) {
      const targets = responseAnchorTargetIndexes.get(item.index);
      if (!targets) continue;
      // 単一・2件の返信先は、旧キャッシュに残る重複も比較だけで除外できる。
      const uniqueTargets =
        targets.length === 1 || (targets.length === 2 && targets[0] !== targets[1]) ? targets : new Set(targets);
      for (const target of uniqueTargets) {
        if (target < item.index) {
          responseReferenceCounts.set(target, (responseReferenceCounts.get(target) ?? 0) + 1);
        }
      }
    }
  }
  return { responseAnchorTargetIndexes, responseReferenceCounts };
}

/** 先頭から欠番なしで並ぶときに限り、番号から配列位置を計算できる。 */
function hasSequentialIndexes(items: readonly typeParseDat[]) {
  for (let i = 0; i < items.length; i++) {
    if (items[i].index !== i + 1) return false;
  }
  return true;
}

/** 連番の通常一覧では番号から直接引き、NGや欠番がある場合だけ集合を構築する。 */
function createIndexLookup(items: readonly typeParseDat[]) {
  if (hasSequentialIndexes(items)) {
    return (index: number) => Number.isInteger(index) && index >= 1 && index <= items.length;
  }
  const indexes = new Set<number>();
  for (const item of items) indexes.add(item.index);
  return (index: number) => indexes.has(index);
}

/** 最初の不在番号より前の順序を維持し、除外がある場合だけ配列を作る。 */
function filterExistingAnchorTargets(targets: readonly number[], hasIndex: (index: number) => boolean) {
  const firstMissingPosition = targets.findIndex((target) => !hasIndex(target));
  if (firstMissingPosition < 0) return targets;
  const existingTargets = targets.slice(0, firstMissingPosition);
  for (let position = firstMissingPosition + 1; position < targets.length; position += 1) {
    const target = targets[position];
    if (hasIndex(target)) existingTargets.push(target);
  }
  return existingTargets;
}

type ResponsePositions = Pick<ReadonlyMap<number, number>, "size" | "get" | "has"> & { sequential?: boolean };

/** 連番なら位置は番号から算出し、欠番や絞り込みがある場合だけ逆引きを作る。 */
function createResponsePositions(items: readonly typeParseDat[]): ResponsePositions {
  if (hasSequentialIndexes(items)) {
    const size = items.length;
    const has = (index: number) => index > 0 && items[index - 1]?.index === index;
    return { size, sequential: true, has, get: (index) => (has(index) ? index - 1 : undefined) };
  }
  const positions = new Map<number, number>();
  for (let i = 0; i < items.length; i++) positions.set(items[i].index, i);
  return positions;
}

/** 過去への返信だけでできた木の根を調べ、未来から参照された経路だけ記憶する。 */
function findPastRoot(
  target: number,
  positions: ResponsePositions,
  parents: readonly (number | undefined)[],
  roots: Map<number, number>,
) {
  let root = target;
  const path: number[] = [];
  while (!roots.has(root)) {
    const position = positions.get(root);
    if (position === undefined) break;
    const parent = parents[position];
    if (parent === undefined || parent > root) break;
    path.push(root);
    root = parent;
  }
  root = roots.get(root) ?? root;
  for (const index of path) roots.set(index, root);
  return root;
}

type ReplyIndex = {
  sources: ResponseSources;
  kind: "singlePast" | "multiplePast" | "future";
};

/** 連番で安価が多いときだけ番号をそのまま添字にし、疎な場合は返信先だけを保持する。 */
function createReplyIndex(positions: ResponsePositions, targetCount: number): ReplyIndex {
  if (!positions.sequential || targetCount < positions.size / 8) {
    return { sources: new Map(), kind: "singlePast" };
  }
  const slots = new Array<number | number[] | undefined>(positions.size + 1);
  return {
    sources: {
      get: (index) => slots[index],
      set: (index, value) => {
        slots[index] = value;
      },
    },
    kind: "singlePast",
  };
}

/** 親番号を表示位置順に集め、過去の親がない枝だけ最も先の未来番号へ一度つなぐ。 */
function createResponseParentIndexes(
  items: readonly typeParseDat[],
  targetsByResponse: ResponseAnchorTargetIndexes,
  positions: ResponsePositions,
  replies?: ReplyIndex,
) {
  const parents = new Array<number | undefined>(items.length);
  const futureCandidates: [number, number][] = [];
  for (let i = 0; i < items.length; i++) {
    const index = items[i].index;
    const targets = targetsByResponse.get(index);
    if (!targets?.length) continue;
    if (replies && replies.kind !== "future" && (targets.length !== 1 || targets[0] >= index)) {
      replies.kind = targets.some((target) => target > index) ? "future" : "multiplePast";
    }
    const parent = indexResponseAnchors(index, targets, positions, replies?.sources);
    if (parent !== undefined && parent > index) futureCandidates.push([index, parent]);
    else parents[i] = parent;
  }
  if (!futureCandidates.length) return parents;

  const pastRoots = new Map<number, number>();
  const destinationRoots = new Set<number>();
  futureCandidates.sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  for (const [index, future] of futureCandidates) {
    if (destinationRoots.has(index)) continue;
    const root = findPastRoot(future, positions, parents, pastRoots);
    const rootPosition = positions.get(root);
    const position = positions.get(index);
    // 同じ木への接続は循環する。すでに未来へつないだ木を経由する連鎖も避ける。
    if (root === index || rootPosition === undefined || position === undefined || parents[rootPosition] !== undefined)
      continue;
    parents[position] = future;
    destinationRoots.add(root);
  }
  return parents;
}

/** 1件の返信は直接保持し、分岐した親だけに配列を確保する。 */
type ResponseChildren = typeParseDat | typeParseDat[];

/** 選択済みの親から子の一覧と起点を作る。全件表示のポップアップでは親を再計算しない。 */
function createResponseRelations(items: readonly typeParseDat[], parents: readonly (number | undefined)[]) {
  const childrenByParent = new Map<number, ResponseChildren>();
  const roots: typeParseDat[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const parentIndex = parents[i];
    if (parentIndex === undefined) {
      roots.push(item);
      continue;
    }
    const children = childrenByParent.get(parentIndex);
    if (!children) childrenByParent.set(parentIndex, item);
    else if (Array.isArray(children)) children.push(item);
    else childrenByParent.set(parentIndex, [children, item]);
  }
  return { childrenByParent, roots };
}

/** 一覧・検索・ポップアップ・新着で共通の表示段を設定し、上限を超えた深さも保持する。 */
export function createTreeRow(
  item: typeParseDat,
  depth: number,
  parent: number | null,
  previous?: DisplayedResponseLookup,
): TreeResponse {
  const indent = Math.min(depth, MAX_TREE_INDENT_LEVEL);
  const cached = previous?.(item.index);
  if (
    cached &&
    cached.hash === item.hash &&
    cached.treeDepth === depth &&
    cached.treeParent === parent &&
    cached.treeIndentLevel === indent
  )
    return cached;
  return {
    ...item,
    treeDepth: depth,
    treeParent: parent,
    treeIndentLevel: indent,
  };
}

/** 同じレス列内で直前の会話と配置が一致する行を共有し、履歴用の別索引を持たない。 */
function createConversationAppender(result: TreeResponse[], root: number, previous?: readonly TreeResponse[]) {
  return (item: typeParseDat, depth: number, parent: number | null) => {
    const row = previous?.[result.length];
    if (
      row?.index === item.index &&
      row.treeParent === parent &&
      row.treeDepth === depth &&
      row.treeConversationRoot === root
    ) {
      result.push(row);
      return;
    }
    const next = createTreeRow(item, depth, parent);
    next.treeConversationRoot = root;
    result.push(next);
  };
}

/** 深さ優先順でレスを追加し、親子を1段ずつ最大10段まで字下げする。 */
function appendResponseBranches<T extends typeParseDat | number>(
  append: (item: typeParseDat, depth: number, parent: number | null) => void,
  roots: readonly T[],
  childrenByParent: Pick<ReadonlyMap<number, T | T[]>, "get">,
  resolve: (entry: T) => typeParseDat,
  initialParent: number | null = null,
  initialDepth = 0,
) {
  // 兄弟の数に比例して退避行を増やさず、分岐した階層ごとに続きの位置だけを持つ。
  const stack: { items: readonly T[]; next: number; parent: number | null; depth: number }[] = [];
  if (roots.length) stack.push({ items: roots, next: 0, parent: initialParent, depth: initialDepth });
  while (stack.length) {
    const frame = stack[stack.length - 1];
    let item = resolve(frame.items[frame.next++]);
    if (frame.next === frame.items.length) stack.pop();
    let { parent, depth } = frame;
    while (true) {
      append(item, depth, parent);
      const children = childrenByParent.get(item.index);
      if (children === undefined) break;
      parent = item.index;
      depth++;
      if (typeof children !== "number" && Array.isArray(children)) {
        stack.push({ items: children, next: 1, parent, depth });
        item = resolve(children[0]);
      } else item = resolve(children);
    }
  }
}

/** 参照グループの代表を反復で探し、長い返信鎖も次回から短く辿れるよう圧縮する。 */
function findResponseGroup(index: number, groups: Map<number, number>): number {
  let root = index;
  let parent = groups.get(root);
  while (parent !== undefined && parent !== root) {
    root = parent;
    parent = groups.get(root);
  }
  while (index !== root) {
    const next = groups.get(index) ?? root;
    groups.set(index, root);
    index = next;
  }
  return root;
}

/** 親子関係は通常一覧と共通にし、親に選ばれなかった参照も会話のグループ化に使う。 */
function createContextResponseBranches(
  visibleItems: readonly typeParseDat[],
  includedIndexes: ReadonlySet<number>,
  targetsByResponse: ResponseAnchorTargetIndexes,
  parents: readonly (number | undefined)[],
) {
  const { childrenByParent, roots } = createResponseRelations(visibleItems, parents);
  const conversationGroups = new Map<number, number>();
  // 根が一つなら全行が同じ会話に属し、複数安価の再走査は不要。
  if (roots.length <= 1) return { childrenByParent, roots, conversationGroups };
  for (const item of visibleItems) {
    const references = targetsByResponse.get(item.index);
    if (!references?.length) continue;
    let conversationGroup = findResponseGroup(item.index, conversationGroups);
    for (const target of references) {
      if (target === item.index || !includedIndexes.has(target)) continue;
      const targetGroup = findResponseGroup(target, conversationGroups);
      if (targetGroup !== conversationGroup) {
        conversationGroups.set(conversationGroup, targetGroup);
        conversationGroup = targetGroup;
      }
    }
  }
  return { childrenByParent, roots, conversationGroups };
}

/** 小さな会話は対象位置だけを並べ、元のレス列の順で返す。 */
function collectContextResponses(
  items: readonly typeParseDat[],
  includedIndexes: ReadonlySet<number>,
  positions: ResponsePositions,
) {
  if (includedIndexes.size === items.length && positions.size === items.length) return items;
  if (includedIndexes.size > items.length / 8 || positions.size !== items.length) {
    return items.filter((item) => includedIndexes.has(item.index));
  }
  const selected: number[] = [];
  for (const index of includedIndexes) {
    const position = positions.get(index);
    if (position !== undefined) selected.push(position);
  }
  return selected.sort((left, right) => left - right).map((position) => items[position]);
}

/** 枝の並びを保ったまま、同じ会話の各行に最初の根の番号を付ける。 */
function appendConversation(
  result: TreeResponse[],
  roots: readonly typeParseDat[],
  childrenByParent: ReadonlyMap<number, ResponseChildren>,
  previous?: readonly TreeResponse[],
) {
  if (!roots.length) return;
  appendResponseBranches(
    createConversationAppender(result, roots[0].index, previous),
    roots,
    childrenByParent,
    (item) => item,
  );
}

/** 会話ごとに根を集め、親に続けて返信の枝全体を深さ優先順で追加する。 */
function appendContextResponseGroups(
  result: TreeResponse[],
  roots: readonly typeParseDat[],
  childrenByParent: ReadonlyMap<number, ResponseChildren>,
  conversationGroups: Map<number, number>,
  previous?: readonly TreeResponse[],
) {
  if (roots.length === 1) {
    appendConversation(result, roots, childrenByParent, previous);
    return;
  }
  const rootsByConversation = new Map<number, typeParseDat[]>();
  for (const root of roots) {
    const group = findResponseGroup(root.index, conversationGroups);
    const groupRoots = rootsByConversation.get(group) ?? [];
    groupRoots.push(root);
    rootsByConversation.set(group, groupRoots);
  }
  for (const groupRoots of rootsByConversation.values())
    appendConversation(result, groupRoots, childrenByParent, previous);
}

/**
 * レスアンカーを親子関係として並べ替え、平坦なレスツリーを作成する。
 *
 * @remarks
 * 複数アンカーがあるレスは、存在する過去レスのうち番号が最大のものを親とする。過去に候補がなければ未来への接続を一度だけ許す。
 * 返信の深さに応じて10段まで字下げし、それ以降も実際の深さと返信先を保持する。
 *
 * @param items - 通常の投稿順に並んだレス一覧。
 * @param rootIndex - 指定時はそのレスを根とする枝だけを返す。
 * @param targetsByResponse - 通常画面で解析済みなら再利用する安価索引。
 * @param previous - 同じスレッドの前回表示行。ポップアップの会話情報とは共有しない。
 * @returns 親レスの直後へ子レスを再帰的に配置した表示用レス一覧。
 */
export function createResponseTree(
  items: typeParseDat[],
  rootIndex?: number,
  targetsByResponse: ResponseAnchorTargetIndexes = createResponseAnchorTargetIndexes(items),
  previous?: DisplayedResponseLookup,
): TreeResponse[] {
  // 安価のない一覧では親子索引も探索用スタックも必要ない。
  if (!targetsByResponse.size && rootIndex === undefined) {
    return items.map((item) => createTreeRow(item, 0, null, previous));
  }
  const positions = createResponsePositions(items);
  const parents = createResponseParentIndexes(items, targetsByResponse, positions);
  const { childrenByParent, roots } = createResponseRelations(items, parents);

  const result: TreeResponse[] = [];
  const append = (item: typeParseDat, depth: number, parent: number | null) => {
    result.push(createTreeRow(item, depth, parent, previous));
  };
  if (rootIndex !== undefined) {
    const position = positions.get(rootIndex);
    if (position !== undefined) appendResponseBranches(append, [items[position]], childrenByParent, (item) => item);
    return result;
  }
  appendResponseBranches(append, roots, childrenByParent, (item) => item);
  return result;
}

/**
 * 指定レスの返信元を起点まで遡り、指定レスへの返信も続けて並べる。
 *
 * @param items - 通常の投稿順に並んだレス一覧。
 * @param targetIndex - ポップアップで選択されたレス番号。
 * @returns 祖先と返信を会話・返信先ごとにまとめた表示列。
 */
export function createResponseContextTree(items: typeParseDat[], targetIndex: number): TreeResponse[] {
  return createResponseContextTrees(items, [targetIndex]);
}

/**
 * ポップアップ内の安価移動で、存在確認と返信の逆引き、直前の表示列を共有する。
 * @param items NG表示を反映した不変のレス列。並び順はツリーの表示順に使う。
 * @param targetsByResponse 解析済みの安価先。省略時は最初のツリー作成時に算出する。
 * @returns レスの存在確認と、指定レスを起点にツリーを作る操作。
 */
export function createResponseContextModel(
  items: readonly typeParseDat[],
  targetsByResponse?: ResponseAnchorTargetIndexes,
) {
  let anchorTargets = targetsByResponse;
  let responsePositions: ResponsePositions | undefined;
  let parents: readonly (number | undefined)[] | undefined;
  let replies: ReplyIndex | undefined;
  let lastTree: TreeResponse[] | undefined;
  let lastTarget: number | undefined;

  /** 親への返信がこの子だけなら、どちらからたどっても祖先と返信の和集合は同じ。 */
  function isOnlyReply(parent: number, child: number, positions: ResponsePositions) {
    if (replies?.sources.get(parent) !== child) return false;
    const position = positions.get(child);
    return position !== undefined && parents?.[position] === parent;
  }

  return {
    /** 現在のポップアップで指定レスを表示できるか判定する。 */
    hasResponse(index: number) {
      responsePositions ??= createResponsePositions(items);
      return responsePositions.has(index);
    },
    /** 同じ会話では直前の配列を返すため、呼び出し側では表示列を変更しない。 */
    createTree(targetIndexes: readonly number[]): TreeResponse[] {
      if (targetIndexes.length === 0) return [];
      responsePositions ??= createResponsePositions(items);
      const positions = responsePositions;
      anchorTargets ??= createResponseAnchorTargetIndexes(items);
      replies ??= createReplyIndex(positions, anchorTargets.size);
      parents ??= createResponseParentIndexes(items, anchorTargets, positions, replies);
      const target = targetIndexes.length === 1 ? targetIndexes[0] : undefined;
      const previous = positions.size === items.length ? lastTree : undefined;
      if (
        previous &&
        target !== undefined &&
        lastTarget !== undefined &&
        (lastTarget === target ||
          isOnlyReply(lastTarget, target, positions) ||
          isOnlyReply(target, lastTarget, positions))
      ) {
        lastTarget = target;
        return previous;
      }
      if (
        target !== undefined &&
        replies.kind === "singlePast" &&
        positions.size === items.length &&
        positions.has(target)
      ) {
        lastTree = buildSingleParentTree(
          items,
          target,
          positions,
          replies.sources,
          parents,
          lastTarget === undefined ? undefined : previous,
        );
      } else {
        lastTree = buildResponseContextTrees(
          items,
          targetIndexes,
          anchorTargets,
          positions,
          replies,
          parents,
          previous,
        );
      }
      lastTarget = target;
      return lastTree;
    },
  };
}

/**
 * 複数の指定レスについて祖先列と返信枝を統合し、重複のないレスツリー群を返す。
 *
 * @remarks
 * 共通の祖先・返信は1回だけ表示する。表示対象内で通常一覧と同じ規則で親を選ぶ。
 * 全安価でつながる会話を集め、親から返信の枝全体を深さ優先順にたどる。別の親の枝を途中に挟まない。
 *
 * @param items - 通常の投稿順に並んだレス一覧。
 * @param targetIndexes - ポップアップで選択されたレス番号群。
 * @returns 各指定レスの文脈を統合した表示用レス一覧。
 */
export function createResponseContextTrees(
  items: readonly typeParseDat[],
  targetIndexes: readonly number[],
): TreeResponse[] {
  return createResponseContextModel(items).createTree(targetIndexes);
}

/** 単一の過去安価だけなら逆引きがそのまま子一覧になる。祖先から別の枝には広げない。 */
function buildSingleParentTree(
  items: readonly typeParseDat[],
  target: number,
  positions: ResponsePositions,
  sources: ResponseSources,
  parents: readonly (number | undefined)[],
  previous?: TreeResponse[],
) {
  /** 逆引きに登録する時点で存在確認済みの番号だけを参照する。 */
  const positionOf = (index: number) => {
    const position = positions.get(index);
    if (position === undefined) throw new Error("返信索引に存在しないレス番号です");
    return position;
  };
  const path: typeParseDat[] = [];
  let parent = parents[positionOf(target)];
  // 全件表示から、分岐を経ずに着く単一の子孫へ移る場合は同じ全件表示になる。
  let coversAll = previous?.length === items.length;
  while (parent !== undefined) {
    const position = positionOf(parent);
    path.push(items[position]);
    if (coversAll && Array.isArray(sources.get(parent))) coversAll = false;
    parent = parents[position];
  }
  if (previous && coversAll) return previous;
  const resolve = (index: number) => items[positionOf(index)];
  const result: TreeResponse[] = [];
  const append = createConversationAppender(result, path.at(-1)?.index ?? target, previous);
  for (let i = path.length - 1; i >= 0; i--) {
    append(path[i], result.length, path[i + 1]?.index ?? null);
  }
  appendResponseBranches(append, [target], sources, resolve, path[0]?.index ?? null, path.length);
  return result;
}

/** 親番号のない行が指定位置だけなら、その根から全件に到達できる。 */
function isOnlyRoot(parents: readonly (number | undefined)[], position: number | undefined) {
  if (position === undefined || parents[position] !== undefined) return false;
  for (let i = 0; i < parents.length; i++) {
    if (i !== position && parents[i] === undefined) return false;
  }
  return true;
}

/** 索引を使い、指定レスの祖先・返信と各会話の表示順を求める。 */
function buildResponseContextTrees(
  items: readonly typeParseDat[],
  targetIndexes: readonly number[],
  targetsByResponse: ResponseAnchorTargetIndexes,
  positions: ResponsePositions,
  replyIndex: ReplyIndex,
  parents: readonly (number | undefined)[],
  previous?: TreeResponse[],
): TreeResponse[] {
  // 唯一の根を開いた場合は全行がその子孫。逆引きの再走査と全件分の集合を省く。
  if (positions.size === items.length && isOnlyRoot(parents, positions.get(targetIndexes[0]))) {
    if (previous?.length === items.length) return previous;
    const { childrenByParent, roots } = createResponseRelations(items, parents);
    const tree: TreeResponse[] = [];
    appendConversation(tree, roots, childrenByParent, previous);
    return tree;
  }
  const ancestors = new Set<number>();
  const replies = new Set<number>();
  for (const targetIndex of targetIndexes) {
    if (replies.has(targetIndex) || !positions.has(targetIndex)) continue;
    replies.add(targetIndex);
    let current: number | undefined = targetIndex;
    while (current !== undefined && !ancestors.has(current)) {
      ancestors.add(current);
      const position = positions.get(current);
      current = position === undefined ? undefined : parents[position];
    }
  }

  // 祖先だけの行からは別の枝へ広げない。全件が集まった時点で逆引きは不要。
  for (const index of replies) {
    if (replies.size === positions.size) break;
    const sources = replyIndex.sources.get(index);
    if (typeof sources === "number") replies.add(sources);
    else if (sources) for (const source of sources) replies.add(source);
  }
  // 多い方をそのまま表示集合に使い、大きな会話を二重に保持しない。
  const includedIndexes = replies.size >= ancestors.size ? replies : ancestors;
  if (includedIndexes.size < positions.size) {
    for (const index of includedIndexes === replies ? ancestors : replies) includedIndexes.add(index);
  }

  // 元のレス列と返信索引はモデル内で不変。同じ集合なら親・深さ・表示順も変わらない。
  if (
    previous?.length === includedIndexes.size &&
    (includedIndexes.size === items.length || previous.every((row) => includedIndexes.has(row.index)))
  )
    return previous;
  const result: TreeResponse[] = [];
  const visibleItems = collectContextResponses(items, includedIndexes, positions);
  // 過去への安価だけなら循環は起きない。元の親を除外した行だけ、表示集合から選び直す。
  let visibleParents = parents;
  if (visibleItems !== items) {
    if (replyIndex.kind === "future" || positions.size !== items.length) {
      visibleParents = createResponseParentIndexes(
        visibleItems,
        targetsByResponse,
        createResponsePositions(visibleItems),
      );
    } else {
      visibleParents = visibleItems.map(({ index }) => {
        const position = positions.get(index);
        const parent = position === undefined ? undefined : parents[position];
        if (parent === undefined || includedIndexes.has(parent)) return parent;
        return indexResponseAnchors(index, targetsByResponse.get(index) ?? [], includedIndexes);
      });
    }
  }
  const { childrenByParent, roots, conversationGroups } = createContextResponseBranches(
    visibleItems,
    includedIndexes,
    targetsByResponse,
    visibleParents,
  );
  appendContextResponseGroups(result, roots, childrenByParent, conversationGroups, previous);
  return result;
}
