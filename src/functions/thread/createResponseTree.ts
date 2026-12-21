/** 通常一覧とポップアップの参照関係を、重複しない返信ツリーへ組み立てる。 */
import type { typeParseDat } from "@/functions/dat/parseDat";
import { createResponseAnchorSourceIndexes } from "@/functions/thread/responseAnchor";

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
  let existingIndexes: Set<number> | undefined;
  const targetsByResponse = new Map<number, readonly number[]>();
  for (const item of items) {
    if (!item.anchorTargets?.length) continue;
    if (!existingIndexes) {
      existingIndexes = new Set();
      for (const response of items) existingIndexes.add(response.index);
    }
    const targets = filterExistingAnchorTargets(item.anchorTargets, existingIndexes);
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
      const uniqueTargets = targets.length > 1 ? new Set(targets) : targets;
      for (const target of uniqueTargets) {
        if (target < item.index) {
          responseReferenceCounts.set(target, (responseReferenceCounts.get(target) ?? 0) + 1);
        }
      }
    }
  }
  return { responseAnchorTargetIndexes, responseReferenceCounts };
}

/** 最初の不在番号より前の順序を維持し、除外がある場合だけ配列を作る。 */
function filterExistingAnchorTargets(targets: readonly number[], existingIndexes: ReadonlySet<number>) {
  const firstMissingPosition = targets.findIndex((target) => !existingIndexes.has(target));
  if (firstMissingPosition < 0) return targets;
  const existingTargets = targets.slice(0, firstMissingPosition);
  for (let position = firstMissingPosition + 1; position < targets.length; position += 1) {
    const target = targets[position];
    if (existingIndexes.has(target)) existingTargets.push(target);
  }
  return existingTargets;
}

/** 本文で最初に参照された、実在する過去レスを返信元にする。 */
function findResponseParentIndex(
  index: number,
  targetsByResponse: ResponseAnchorTargetIndexes,
  existingIndexes: Pick<ReadonlySet<number>, "has">,
): number | undefined {
  return targetsByResponse.get(index)?.find((target) => target < index && existingIndexes.has(target));
}

/** レス一覧と解析済み安価索引から、親子関係と起点レスを構築する。 */
function createResponseRelations(
  items: typeParseDat[],
  targetsByResponse: ResponseAnchorTargetIndexes = createResponseAnchorTargetIndexes(items),
) {
  const itemByIndex = new Map(items.map((item) => [item.index, item]));
  const childrenByParent = new Map<number, typeParseDat[]>();
  const roots: typeParseDat[] = [];

  for (const item of items) {
    const parentIndex = findResponseParentIndex(item.index, targetsByResponse, itemByIndex);
    if (parentIndex === undefined) {
      roots.push(item);
      continue;
    }
    const children = childrenByParent.get(parentIndex) ?? [];
    children.push(item);
    childrenByParent.set(parentIndex, children);
  }

  return { itemByIndex, childrenByParent, roots };
}

/** 一覧・検索・ポップアップ・新着で共通の表示段を設定し、上限を超えた深さも保持する。 */
export function createTreeRow(item: typeParseDat, depth: number, parent: number | null): TreeResponse {
  return { ...item, treeDepth: depth, treeParent: parent, treeIndentLevel: Math.min(depth, MAX_TREE_INDENT_LEVEL) };
}

/** 深さ優先順でレスを追加し、親子を1段ずつ最大10段まで字下げする。 */
function appendResponseBranches(
  result: TreeResponse[],
  roots: readonly typeParseDat[],
  childrenByParent: ReadonlyMap<number, readonly typeParseDat[]>,
) {
  const stack: Array<{
    item: typeParseDat;
    depth: number;
    parentIndex: number | null;
  }> = [];
  for (let index = roots.length - 1; index >= 0; index -= 1) {
    const item = roots[index];
    if (item) stack.push({ item, depth: 0, parentIndex: null });
  }
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    result.push(createTreeRow(current.item, current.depth, current.parentIndex));
    const children = childrenByParent.get(current.item.index);
    if (!children) continue;
    for (let index = children.length - 1; index >= 0; index -= 1) {
      stack.push({
        item: children[index],
        depth: current.depth + 1,
        parentIndex: current.item.index,
      });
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

/** 表示するレス間の参照で枝をつなぎ、複数参照・未来参照から生じる循環を避ける。 */
function createContextResponseBranches(
  visibleItems: readonly typeParseDat[],
  includedIndexes: ReadonlySet<number>,
  targetsByResponse: ResponseAnchorTargetIndexes,
) {
  const cycleGroups = new Map<number, number>();
  const conversationGroups = new Map<number, number>();
  const children = new Set<number>();
  const childrenByParent = new Map<number, typeParseDat[]>();
  for (const item of visibleItems) {
    const references = targetsByResponse.get(item.index);
    if (!references?.length) continue;
    let conversationGroup = findResponseGroup(item.index, conversationGroups);
    const childGroup = findResponseGroup(item.index, cycleGroups);
    let pastParent: number | undefined;
    let futureParent: number | undefined;
    for (const target of references) {
      if (target === item.index || !includedIndexes.has(target)) continue;
      // 親には選ばれない安価も、会話のまとまりには反映する。
      const targetGroup = findResponseGroup(target, conversationGroups);
      if (targetGroup !== conversationGroup) {
        conversationGroups.set(conversationGroup, targetGroup);
        conversationGroup = targetGroup;
      }
      if (pastParent !== undefined || (target > item.index && futureParent !== undefined)) continue;
      if (findResponseGroup(target, cycleGroups) === childGroup) continue;
      if (target < item.index) pastParent = target;
      else futureParent = target;
    }
    const parentIndex = pastParent ?? futureParent;
    if (parentIndex === undefined) continue;
    cycleGroups.set(childGroup, findResponseGroup(parentIndex, cycleGroups));
    children.add(item.index);
    const siblings = childrenByParent.get(parentIndex);
    if (siblings) siblings.push(item);
    else childrenByParent.set(parentIndex, [item]);
  }
  return { childrenByParent, roots: visibleItems.filter((item) => !children.has(item.index)), conversationGroups };
}

/** 小さな会話は対象位置だけを並べ、元のレス列の順で返す。 */
function collectContextResponses(
  items: readonly typeParseDat[],
  includedIndexes: ReadonlySet<number>,
  positions: ReadonlyMap<number, number>,
) {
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

/** 会話ごとに根を集め、親に続けて返信の枝全体を深さ優先順で追加する。 */
function appendContextResponseGroups(
  result: TreeResponse[],
  roots: readonly typeParseDat[],
  childrenByParent: ReadonlyMap<number, readonly typeParseDat[]>,
  conversationGroups: Map<number, number>,
) {
  const rootsByConversation = new Map<number, typeParseDat[]>();
  for (const root of roots) {
    const group = findResponseGroup(root.index, conversationGroups);
    const groupRoots = rootsByConversation.get(group) ?? [];
    groupRoots.push(root);
    rootsByConversation.set(group, groupRoots);
  }
  for (const groupRoots of rootsByConversation.values()) {
    const conversationRoot = groupRoots[0]?.index;
    const start = result.length;
    appendResponseBranches(result, groupRoots, childrenByParent);
    for (let position = start; position < result.length; position += 1) {
      const item = result[position];
      if (item) item.treeConversationRoot = conversationRoot;
    }
  }
}

/**
 * レスアンカーを親子関係として並べ替え、平坦なレスツリーを作成する。
 *
 * @remarks
 * 複数アンカーがあるレスは、存在する過去レスのうち本文で最初に現れるものを親とする。
 * 返信の深さに応じて10段まで字下げし、それ以降も実際の深さと返信先を保持する。
 *
 * @param items - 通常の投稿順に並んだレス一覧。
 * @param rootIndex - 指定時はそのレスを根とする枝だけを返す。
 * @param targetsByResponse - 通常画面で解析済みなら再利用する安価索引。
 * @returns 親レスの直後へ子レスを再帰的に配置した表示用レス一覧。
 */
export function createResponseTree(
  items: typeParseDat[],
  rootIndex?: number,
  targetsByResponse: ResponseAnchorTargetIndexes = createResponseAnchorTargetIndexes(items),
): TreeResponse[] {
  const { itemByIndex, childrenByParent, roots } = createResponseRelations(items, targetsByResponse);

  const result: TreeResponse[] = [];
  if (rootIndex !== undefined) {
    const root = itemByIndex.get(rootIndex);
    if (root) appendResponseBranches(result, [root], childrenByParent);
    return result;
  }
  appendResponseBranches(result, roots, childrenByParent);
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
 * 画面上の同じレス列を使うポップアップ間で、存在確認と返信の逆引きを共有する。
 * @param items NG表示を反映した不変のレス列。並び順はツリーの表示順に使う。
 * @param targetsByResponse 解析済みの安価先。省略時は最初のツリー作成時に算出する。
 * @returns レスの存在確認と、指定レスを起点にツリーを作る操作。
 */
export function createResponseContextModel(
  items: readonly typeParseDat[],
  targetsByResponse?: ResponseAnchorTargetIndexes,
) {
  let anchorTargets = targetsByResponse;
  let responsePositions: Map<number, number> | undefined;
  let sourcesByTarget: ReadonlyMap<number, readonly number[]> | undefined;

  /** 初回アクセス時に登録し、存在確認と元の表示順の復元に使う。 */
  const getResponsePositions = () => {
    if (responsePositions) return responsePositions;
    const positions = new Map<number, number>();
    items.forEach((item, position) => {
      positions.set(item.index, position);
    });
    responsePositions = positions;
    return positions;
  };

  return {
    /** 現在のポップアップで指定レスを表示できるか判定する。 */
    hasResponse: (index: number) => getResponsePositions().has(index),
    /** 返信の逆引きを初回だけ作り、次に別の安価を開いたときも使う。 */
    createTree(targetIndexes: readonly number[]): TreeResponse[] {
      if (targetIndexes.length === 0) return [];
      const positions = getResponsePositions();
      anchorTargets ??= createResponseAnchorTargetIndexes(items);
      sourcesByTarget ??= createResponseAnchorSourceIndexes(positions.keys(), anchorTargets, positions);
      return buildResponseContextTrees(items, targetIndexes, anchorTargets, positions, sourcesByTarget);
    },
  };
}

/**
 * 複数の指定レスについて祖先列と返信枝を統合し、重複のないレスツリー群を返す。
 *
 * @remarks
 * 共通の祖先・返信は1回だけ表示する。表示対象内の別の安価先や未来レスへも枝をつなぎ、循環する辺は採用しない。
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

/** 索引を使い、指定レスの祖先・返信と各会話の表示順を求める。 */
function buildResponseContextTrees(
  items: readonly typeParseDat[],
  targetIndexes: readonly number[],
  targetsByResponse: ResponseAnchorTargetIndexes,
  positions: ReadonlyMap<number, number>,
  sourcesByTarget: ReadonlyMap<number, readonly number[]>,
): TreeResponse[] {
  const includedIndexes = new Set<number>();
  const expandedAncestorIndexes = new Set<number>();
  const expandedReplyIndexes = new Set<number>();

  const includeReplies = (parentIndex: number) => {
    const stack = [parentIndex];
    while (stack.length > 0) {
      const currentParent = stack.pop();
      if (currentParent === undefined || expandedReplyIndexes.has(currentParent)) continue;
      expandedReplyIndexes.add(currentParent);
      for (const sourceIndex of sourcesByTarget.get(currentParent) ?? []) {
        includedIndexes.add(sourceIndex);
        stack.push(sourceIndex);
      }
    }
  };

  for (const targetIndex of new Set(targetIndexes)) {
    if (!positions.has(targetIndex)) continue;

    let current: number | undefined = targetIndex;
    // 返信として含まれただけのレスは祖先が未走査なので、返信側の集合とは分ける。
    while (current !== undefined && !expandedAncestorIndexes.has(current)) {
      expandedAncestorIndexes.add(current);
      includedIndexes.add(current);
      current = findResponseParentIndex(current, targetsByResponse, positions);
    }
    includeReplies(targetIndex);
  }

  const result: TreeResponse[] = [];
  const visibleItems = collectContextResponses(items, includedIndexes, positions);
  const { childrenByParent, roots, conversationGroups } = createContextResponseBranches(
    visibleItems,
    includedIndexes,
    targetsByResponse,
  );
  appendContextResponseGroups(result, roots, childrenByParent, conversationGroups);
  return result;
}
