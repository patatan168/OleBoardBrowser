/** 通常一覧とポップアップの参照関係を、重複しない返信ツリーへ組み立てる。 */
import type { typeParseDat } from "@/functions/dat/parseDat";
import { indexResponseAnchors } from "@/functions/thread/responseAnchor";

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

/** 連番の通常一覧では番号から直接引き、NGや欠番がある場合だけ集合を構築する。 */
function createIndexLookup(items: readonly typeParseDat[]) {
  if (items.every((item, position) => item.index === position + 1)) {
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

/** 欠番や絞り込みがあっても、親番号の配列は表示対象の件数分だけ確保する。 */
function createResponsePositions(items: readonly typeParseDat[]) {
  const positions = new Map<number, number>();
  for (let i = 0; i < items.length; i++) positions.set(items[i].index, i);
  return positions;
}

/** 過去への返信だけでできた木の根を調べ、未来から参照された経路だけ記憶する。 */
function findPastRoot(
  target: number,
  positions: ReadonlyMap<number, number>,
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

/** 親番号を表示位置順に集め、過去の親がない枝だけ最も先の未来番号へ一度つなぐ。 */
function createResponseParentIndexes(
  items: readonly typeParseDat[],
  targetsByResponse: ResponseAnchorTargetIndexes,
  positions: ReadonlyMap<number, number>,
  sourcesByTarget?: Map<number, number[]>,
) {
  const parents = new Array<number | undefined>(items.length);
  const futureCandidates: [number, number][] = [];
  for (let i = 0; i < items.length; i++) {
    const index = items[i].index;
    const targets = targetsByResponse.get(index);
    if (!targets?.length) continue;
    const parent = indexResponseAnchors(index, targets, positions, sourcesByTarget);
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

/** 選択済みの親から子の一覧と起点を作る。全件表示のポップアップでは親を再計算しない。 */
function createResponseRelations(items: readonly typeParseDat[], parents: readonly (number | undefined)[]) {
  const childrenByParent = new Map<number, typeParseDat[]>();
  const roots: typeParseDat[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const parentIndex = parents[i];
    if (parentIndex === undefined) {
      roots.push(item);
      continue;
    }
    const children = childrenByParent.get(parentIndex);
    if (children) children.push(item);
    else childrenByParent.set(parentIndex, [item]);
  }
  return { childrenByParent, roots };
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

/** 親子関係は通常一覧と共通にし、親に選ばれなかった参照も会話のグループ化に使う。 */
function createContextResponseBranches(
  visibleItems: readonly typeParseDat[],
  includedIndexes: ReadonlySet<number>,
  targetsByResponse: ResponseAnchorTargetIndexes,
  parents: readonly (number | undefined)[],
) {
  const { childrenByParent, roots } = createResponseRelations(visibleItems, parents);
  const conversationGroups = new Map<number, number>();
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
  positions: ReadonlyMap<number, number>,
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
 * 複数アンカーがあるレスは、存在する過去レスのうち番号が最大のものを親とする。過去に候補がなければ未来への接続を一度だけ許す。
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
  const positions = createResponsePositions(items);
  const parents = createResponseParentIndexes(items, targetsByResponse, positions);
  const { childrenByParent, roots } = createResponseRelations(items, parents);

  const result: TreeResponse[] = [];
  if (rootIndex !== undefined) {
    const position = positions.get(rootIndex);
    if (position !== undefined) appendResponseBranches(result, [items[position]], childrenByParent);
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
  let parents: readonly (number | undefined)[] | undefined;
  const sourcesByTarget = new Map<number, number[]>();

  return {
    /** 現在のポップアップで指定レスを表示できるか判定する。 */
    hasResponse(index: number) {
      responsePositions ??= createResponsePositions(items);
      return responsePositions.has(index);
    },
    /** 返信の逆引きを初回だけ作り、次に別の安価を開いたときも使う。 */
    createTree(targetIndexes: readonly number[]): TreeResponse[] {
      if (targetIndexes.length === 0) return [];
      responsePositions ??= createResponsePositions(items);
      const positions = responsePositions;
      anchorTargets ??= createResponseAnchorTargetIndexes(items);
      parents ??= createResponseParentIndexes(items, anchorTargets, positions, sourcesByTarget);
      return buildResponseContextTrees(items, targetIndexes, anchorTargets, positions, sourcesByTarget, parents);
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

/** 索引を使い、指定レスの祖先・返信と各会話の表示順を求める。 */
function buildResponseContextTrees(
  items: readonly typeParseDat[],
  targetIndexes: readonly number[],
  targetsByResponse: ResponseAnchorTargetIndexes,
  positions: ReadonlyMap<number, number>,
  sourcesByTarget: ReadonlyMap<number, readonly number[]>,
  parents: readonly (number | undefined)[],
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
      const position = positions.get(current);
      current = position === undefined ? undefined : parents[position];
    }
    includeReplies(targetIndex);
  }

  const result: TreeResponse[] = [];
  const visibleItems = collectContextResponses(items, includedIndexes, positions);
  const { childrenByParent, roots, conversationGroups } = createContextResponseBranches(
    visibleItems,
    includedIndexes,
    targetsByResponse,
    visibleItems === items
      ? parents
      : createResponseParentIndexes(visibleItems, targetsByResponse, createResponsePositions(visibleItems)),
  );
  appendContextResponseGroups(result, roots, childrenByParent, conversationGroups);
  return result;
}
