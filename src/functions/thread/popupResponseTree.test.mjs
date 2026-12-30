/** ポップアップ内の参照関係を、欠落・重複・循環なしに同じ会話の枝へまとめる。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

const { createResponseContextModel, createResponseContextTrees, createResponseTree } = loadProjectModule(
  new URL("./createResponseTree.ts", import.meta.url),
);
const item = (index, anchorTargets = []) => ({ index, anchorTargets, body: "検証本文" });

test("別の安価を開く場合も返信索引を共有し、NGで表示対象が変われば隠れたレスを除外する", () => {
  const items = [item(1), item(2, [1]), item(3), item(4, [3])];
  let indexBuildReads = 0;
  const targets = new Map(items.map((row) => [row.index, row.anchorTargets]));
  const getTargets = targets.get.bind(targets);
  targets.get = (index) => {
    if (index === 3) indexBuildReads += 1;
    return getTargets(index);
  };

  const context = createResponseContextModel(items, targets);
  assert.equal(context.hasResponse(2), true);
  assert.equal(indexBuildReads, 0);
  assert.deepEqual(
    Array.from(context.createTree([1]), (row) => row.index),
    [1, 2],
  );
  const firstReads = indexBuildReads;
  assert.equal(firstReads, 1, "表示範囲外の親選択と逆引きは同じ走査で作る");
  assert.deepEqual(
    Array.from(context.createTree([1]), (row) => row.index),
    [1, 2],
  );
  assert.equal(indexBuildReads, firstReads);
  assert.deepEqual(
    Array.from(context.createTree([3]), (row) => row.index),
    [3, 4],
  );

  const filteredContext = createResponseContextModel([items[0], items[2], items[3]], targets);
  assert.equal(filteredContext.hasResponse(2), false);
  assert.deepEqual(
    Array.from(filteredContext.createTree([1]), (row) => row.index),
    [1],
  );
});

test("重なる祖先が多い複数安価でも各枝と並びを保つ", () => {
  const items = Array.from({ length: 4000 }, (_, i) => item(i + 1, i ? [i] : []));
  const targets = Array.from({ length: 100 }, (_, i) => 4000 - i);
  const tree = createResponseContextTrees(items, targets);
  assert.deepEqual(
    Array.from(tree, (row) => row.index),
    items.map((row) => row.index),
  );
  assert.ok(tree.every((row) => row.treeParent === (row.index === 1 ? null : row.index - 1)));
});

test("大きいレス列から一部の枝を開いても元の列の兄弟順を保つ", () => {
  const items = [item(2), item(8, [2]), item(5, [2]), ...Array.from({ length: 80 }, (_, i) => item(20 + i))];
  const tree = createResponseContextModel(items).createTree([2]);
  assert.deepEqual(
    Array.from(tree, (row) => [row.index, row.treeParent]),
    [
      [2, null],
      [8, 2],
      [5, 2],
    ],
  );
});

test("返信として含めたレスでも新たな安価対象になったら未走査の祖先を補う", () => {
  const items = [item(1), item(2), item(3, [1, 2]), item(4, [3])];
  assert.deepEqual(
    Array.from(createResponseContextTrees(items, [1, 4]), (row) => row.index).sort((a, b) => a - b),
    [1, 2, 3, 4],
  );
});

test("最大の参照先が表示対象外なら、ポップアップ内の次に大きい過去レスへつなぐ", () => {
  const items = [item(1), item(2), item(3, [1, 2]), item(4, [3])];
  const tree = createResponseContextTrees(items, [1]);
  assert.deepEqual(
    Array.from(tree, (row) => [row.index, row.treeParent, row.treeDepth]),
    [
      [1, null, 0],
      [3, 1, 1],
      [4, 3, 2],
    ],
  );
});

test("過去の候補がなければ未来レスの子になり、その下に通常の返信が続く", () => {
  const items = [item(5, [8]), item(6, [5]), item(8)];
  const tree = createResponseContextTrees(items, [8]);
  assert.deepEqual(
    Array.from(tree, (row) => [row.index, row.treeParent, row.treeDepth]),
    [
      [8, null, 0],
      [5, 8, 1],
      [6, 5, 2],
    ],
  );
  assert.deepEqual(
    Array.from(createResponseTree(items), (row) => row.index),
    [8, 5, 6],
  );
});

test("循環・自己参照・重複参照でもレスを一度ずつ表示し、親は必ず先に現れる", () => {
  const items = [item(1, [1, 2, 2]), item(2, [1]), item(3, [2]), item(10), item(11, [10])];
  const tree = createResponseContextTrees(items, [1, 10, 1]);
  assert.deepEqual(
    [...tree.map((row) => row.index)].sort((a, b) => a - b),
    [1, 2, 3, 10, 11],
  );
  const seen = new Set();
  for (const row of tree) {
    if (row.treeParent !== null) assert.ok(seen.has(row.treeParent), `${row.index}の親が先にある`);
    seen.add(row.index);
  }
  assert.equal(tree.filter((row) => row.treeDepth === 0).length, 2);
});

test("長い未来参照の連鎖でも枝ごとに未来への接続は一度までにする", () => {
  const items = Array.from({ length: 10000 }, (_, i) => item(i + 1, i === 9999 ? [] : [i + 2]));
  const tree = createResponseContextTrees(items, [10000]);
  assert.equal(tree.length, 10000);
  assert.equal(tree[0].index, 2);
  assert.equal(new Set(tree.map((row) => row.index)).size, 10000);
  assert.ok(
    tree.every(
      (row, i) =>
        row.index === (i % 2 ? i : i + 2) && row.treeParent === (i % 2 ? i + 1 : null) && row.treeDepth === i % 2,
    ),
  );
});

test("通常一覧とポップアップとも10段まで字下げし、枝を戻る行の返信先を保持する", () => {
  const items = Array.from({ length: 16 }, (_, i) => item(i + 1, i ? [i] : []));
  const branchParents = [14, 12, 10, 8, 6, 4, 2];
  items.push(...branchParents.map((parent, offset) => item(17 + offset, [parent])));
  const expected = [
    [1, 0, null],
    [2, 1, 1],
    [3, 2, 2],
    [4, 3, 3],
    [5, 4, 4],
    [6, 5, 5],
    [7, 6, 6],
    [8, 7, 7],
    [9, 8, 8],
    [10, 9, 9],
    [11, 10, 10],
    [12, 10, 11],
    [13, 10, 12],
    [14, 10, 13],
    [15, 10, 14],
    [16, 10, 15],
    [17, 10, 14],
    [18, 10, 12],
    [19, 10, 10],
    [20, 8, 8],
    [21, 6, 6],
    [22, 4, 4],
    [23, 2, 2],
  ];
  for (const tree of [createResponseTree(items), createResponseContextTrees(items, [1])]) {
    assert.deepEqual(
      Array.from(tree, (row) => [row.index, row.treeIndentLevel, row.treeParent]),
      expected,
    );
  }
});

test("親から返信の枝を読み切り、4の直後へ7を置く", () => {
  const items = [item(1), item(2, [1]), item(3, [2]), item(4, [1]), item(5, [2]), item(6, [1]), item(7, [4])];
  const tree = createResponseContextTrees(items, [1]);
  assert.deepEqual(
    Array.from(tree, (row) => row.index),
    [1, 2, 3, 5, 4, 7, 6],
  );
  assert.deepEqual(
    Array.from(createResponseTree(items), (row) => row.index),
    [1, 2, 3, 5, 4, 7, 6],
  );
});

test("複数安価でつながる根を同じ会話に集め、無関係な根を間に挟まない", () => {
  const items = [item(1), item(10), item(20), item(21, [1, 20]), item(22, [1]), item(23, [10])];
  const tree = createResponseContextTrees(items, [1, 10, 20]);
  assert.deepEqual(
    Array.from(tree, (row) => row.index),
    [1, 22, 20, 21, 10, 23],
  );
  assert.deepEqual(
    Array.from(tree, (row) => row.treeConversationRoot),
    [1, 1, 1, 1, 10, 10],
  );
  assert.equal(tree.find((row) => row.index === 20).treeParent, null, "関連する根を偽の親子関係にしない");
});

test("深い枝全体が連続し、途中に別の親の返信を挟まない", () => {
  const items = Array.from({ length: 2000 }, (_, i) => item(i + 1, i === 0 ? [] : [Math.floor((i + 1) / 2)]));
  const tree = createResponseContextTrees(items, [1]);
  const positions = new Map(),
    seen = new Set();
  for (const [position, row] of tree.entries()) {
    if (row.treeParent !== null) assert.ok(seen.has(row.treeParent));
    seen.add(row.index);
    // 入力の二分木から祖先を求め、祖先ごとの枝が表示列で途切れないことを確かめる。
    for (let ancestor = row.index; ancestor > 0; ancestor = Math.floor(ancestor / 2)) {
      const descendants = positions.get(ancestor) ?? [];
      descendants.push(position);
      positions.set(ancestor, descendants);
    }
  }
  assert.equal(seen.size, 2000);
  for (const descendants of positions.values())
    assert.equal(descendants.at(-1) - descendants[0] + 1, descendants.length);
});

test("実機用DATでも2の枝と4の枝を分け、4の直後へ7を置く", async () => {
  const { createResponseLayoutTestContent, DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS } = loadProjectModule(
    new URL("./responseLayoutTestData.ts", import.meta.url),
  );
  const { parseDat } = loadProjectModule(new URL("../dat/parseDat.ts", import.meta.url));
  const content = createResponseLayoutTestContent(
    { ...DEFAULT_RESPONSE_LAYOUT_TEST_OPTIONS, header: "normal", body: "conversation", repetitions: 20 },
    "conversation-order",
  );
  const posts = await parseDat(content.datText);
  assert.deepEqual(
    Array.from(createResponseContextTrees(posts, [1]), (row) => row.index),
    [1, 2, 3, 5, 4, 7, 6],
  );
  assert.deepEqual(
    Array.from(createResponseContextTrees(posts, [8]), (row) => row.index),
    [8, 9],
  );
});

test("通常一覧・ポップアップ・祖先探索は、複数の未来番号や自己、不在番号を飛ばして最大の過去番号を選ぶ", () => {
  for (const targets of [
    [2, 7, 12, 6, 10, 11, 9],
    [12, 11, 10, 9, 7, 6, 2],
    [2, 6, 7, 7],
  ]) {
    const items = [item(2), item(6), item(7), item(10, targets), item(11), item(12)];
    for (const tree of [createResponseTree(items), createResponseContextTrees(items, [2, 6, 7, 10, 11, 12])]) {
      assert.equal(tree.find((row) => row.index === 10).treeParent, 7);
    }
    assert.deepEqual(
      Array.from(createResponseContextTrees(items, [10]), (row) => row.index),
      [7, 10],
    );
  }
});

test("過去に候補がない場合だけ、存在する最も先の未来の親を一つ選ぶ", () => {
  const items = [item(10, [15, 9, 10, 12, 99]), item(12), item(15)];
  for (const tree of [createResponseTree(items), createResponseContextTrees(items, [10])]) {
    assert.equal(tree.find((row) => row.index === 10).treeParent, 15);
  }
  assert.deepEqual(
    Array.from(createResponseContextTrees(items, [10]), (row) => row.index),
    [15, 10],
  );
});

test("未来の親から過去の返信をたどって循環する場合も、過去への返信を優先する", () => {
  const items = [item(10, [15]), item(12, [10]), item(15, [12])];
  for (const tree of [createResponseTree(items), createResponseContextTrees(items, [10])]) {
    assert.deepEqual(
      Array.from(tree, (row) => row.treeParent),
      [null, 10, 12],
    );
  }
});

test("全件を含むポップアップは親を再計算せず、部分表示では存在する親を選び直す", () => {
  const items = [item(2), item(7), item(10, [2, 7]), item(12, [10])];
  const targets = new Map(items.map((row) => [row.index, row.anchorTargets]));
  let reads = 0;
  const get = targets.get.bind(targets);
  targets.get = (index) => {
    if (index === 10) reads++;
    return get(index);
  };
  const context = createResponseContextModel(items, targets);
  const parent = (indexes) => context.createTree(indexes).find((row) => row.index === 10).treeParent;
  assert.equal(parent([2, 7]), 7);
  assert.equal(reads, 2, "初回の索引作成と会話のグループ化");
  assert.equal(parent([2, 7]), 7);
  assert.equal(reads, 2, "同じ表示列では会話のグループ化も繰り返さない");
  assert.equal(parent([2]), 2);
  assert.equal(parent([2, 7]), 7);
});

test("多数の返信経路が一つの根に集まるとき、会話の再分類や重複展開をしない", () => {
  const items = Array.from({ length: 600 }, (_, i) =>
    item(
      i + 1,
      Array.from({ length: Math.min(i, 80) }, (_, j) => i - j),
    ),
  );
  const targets = new Map(items.map((row) => [row.index, row.anchorTargets]));
  let reads = 0;
  const get = targets.get.bind(targets);
  targets.get = (index) => {
    reads++;
    return get(index);
  };
  const model = createResponseContextModel(items, targets);
  const rows = model.createTree([1, 30, 60, 60]);
  assert.equal(rows.length, items.length);
  assert.equal(new Set(rows.map((row) => row.index)).size, items.length);
  assert.ok(rows.every((row) => row.treeConversationRoot === 1));
  assert.equal(reads, items.length);
});

test("未来への返信で唯一の根が先頭以外でも、別の根があれば対象外の枝を含めない", () => {
  const rows = [item(1, [2]), item(2), item(3, [2]), item(4, [3, 2])];
  const indexes = (items) =>
    Array.from(createResponseContextTrees(items, [2]), (row) => [row.index, row.treeConversationRoot]);
  const expected = [
    [2, 2],
    [1, 2],
    [3, 2],
    [4, 2],
  ];
  assert.deepEqual(indexes(rows), expected);
  assert.deepEqual(indexes([...rows, item(5)]), expected);
  assert.deepEqual(
    indexes([item(1), ...rows.slice(1)]),
    expected.filter(([index]) => index !== 1),
  );
});

test("一本道の安価を往復しても同じ表示列を再利用する", () => {
  const items = Array.from({ length: 4000 }, (_, i) => item(i + 1, i ? [i] : []));
  const context = createResponseContextModel(items);
  const first = context.createTree([1]);
  assert.equal(first.length, items.length);
  for (const target of [2, 3, 1, 2000, 1999, 1]) assert.equal(context.createTree([target]), first);
});

test("同じ件数でも別の枝に移れば列を更新し、以前の枝を保持しない", () => {
  const context = createResponseContextModel([item(1), item(2, [1]), item(3, [1]), item(4, [2]), item(5, [3])]);
  assert.equal(context.createTree([1]).length, 5);
  const left = context.createTree([2]);
  assert.deepEqual(
    Array.from(left, (row) => row.index),
    [1, 2, 4],
  );
  assert.deepEqual(
    Array.from(context.createTree([3]), (row) => row.index),
    [1, 3, 5],
  );
  assert.notEqual(context.createTree([2]), left);
});

test("独立した会話をまとめて表示した後は、単一の安価へ余分な会話を持ち越さない", () => {
  const context = createResponseContextModel([item(1), item(2, [1]), item(3), item(4, [3])]);
  assert.equal(context.createTree([1, 3]).length, 4);
  assert.deepEqual(
    Array.from(context.createTree([2]), (row) => row.index),
    [1, 2],
  );
});

test("欠番のある一本道から分岐に移っても、祖先や兄弟の返信を取り違えない", () => {
  const items = [item(1), item(4, [1]), item(5, [4]), item(8, [4]), item(10, [5]), item(11, [5]), item(12, [10])];
  const context = createResponseContextModel(items);
  for (const target of [1, 5, 10, 4, 8, 12]) {
    assert.deepEqual(context.createTree([target]), createResponseContextTrees(items, [target, target]));
  }
});

test("深い枝の往復は直前の共通祖先だけを共有し、元の表示列を書き換えない", () => {
  for (const parents of [[3500], [3500, 3499]]) {
    const rows = Array.from({ length: 4000 }, (_, i) => item(i + 1, i === 0 ? [] : i < 3500 ? [i] : parents));
    const context = createResponseContextModel(rows);
    const first = context.createTree([3501]);
    const next = context.createTree([4000]);
    assert.equal(next.length, 3501);
    assert.equal(first.at(-1).index, 3501);
    assert.equal(next.at(-1).index, 4000);
    for (let i = 0; i < 3500; i++) assert.equal(next[i], first[i]);
    assert.notEqual(next.at(-1), first.at(-1));
    assert.deepEqual(next, createResponseContextTrees(rows, [4000]));
  }
});

test("同じ位置・同じ親でも会話の起点が変われば表示行を作り直す", () => {
  const rows = [item(1), item(2), item(3), item(4, [1, 3])];
  const context = createResponseContextModel(rows);
  const first = context.createTree([2, 3]);
  const next = context.createTree([1, 3]);
  assert.equal(first[1].index, 3);
  assert.equal(next[1].index, 3);
  assert.equal(first[1].treeConversationRoot, 3);
  assert.equal(next[1].treeConversationRoot, 1);
  assert.notEqual(first[1], next[1]);
});
