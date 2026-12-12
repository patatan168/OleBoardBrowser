/** filterと同じ要素・順序を保ち、除外がない場合だけ入力配列を共有することを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { filterArrayPreservingIdentity } from "./filterArrayPreservingIdentity.ts";

test("除外なしと空配列は入力参照を返し、各要素の判定は一度だけ行う", () => {
  for (const items of [[], [1, 2, 3]]) {
    const visited = [];
    assert.equal(
      filterArrayPreservingIdentity(items, (item) => {
        visited.push(item);
        return true;
      }),
      items,
    );
    assert.deepEqual(visited, items);
  }
});

test("先頭・途中・末尾・全件の除外でfilterと一致し、入力配列は変更しない", () => {
  const items = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  for (const excluded of [1, 2, 4, null]) {
    const predicate = (item) => excluded !== null && item.id !== excluded;
    const result = filterArrayPreservingIdentity(items, predicate);
    assert.deepEqual(result, items.filter(predicate));
    assert.notEqual(result, items);
    for (const item of result) assert.equal(item, items[item.id - 1]);
  }
  assert.deepEqual(
    items.map((item) => item.id),
    [1, 2, 3, 4],
  );
});

test("疎な配列では欠落要素をfilterと同じく読み飛ばして詰める", () => {
  const items = new Array(5);
  items[0] = 1;
  items[2] = 3;
  items[4] = 5;
  assert.deepEqual(
    filterArrayPreservingIdentity(items, () => true),
    [1, 3, 5],
  );
});
