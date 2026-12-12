import assert from "node:assert/strict";
import test from "node:test";
import { mapArrayInBatches, mapSelectedArrayItemsInBatches } from "./mapArrayInBatches.ts";

test("配列を指定件数ずつ変換してバッチ間だけ制御を返す", async () => {
  let yieldCount = 0;
  const mapped = await mapArrayInBatches([1, 2, 3, 4, 5], (value, index) => `${index}:${value * 2}`, {
    batchSize: 2,
    yieldControl: async () => {
      yieldCount += 1;
    },
  });

  assert.deepEqual(mapped, ["0:2", "1:4", "2:6", "3:8", "4:10"]);
  assert.equal(yieldCount, 2);
});

test("継続条件がfalseになった場合は次のバッチを処理しない", async () => {
  const mappedIndexes = [];
  let canContinue = true;
  const mapped = await mapArrayInBatches(
    [1, 2, 3, 4],
    (value, index) => {
      mappedIndexes.push(index);
      return value * 2;
    },
    {
      batchSize: 2,
      shouldContinue: () => canContinue,
      yieldControl: async () => {
        canContinue = false;
      },
    },
  );

  assert.equal(mapped, null);
  assert.deepEqual(mappedIndexes, [0, 1]);
});

test("undefinedを含む配列も要素を飛ばさず変換する", async () => {
  const mapped = await mapArrayInBatches([undefined, 2], (value, index) => `${index}:${String(value)}`, {
    batchSize: 10,
  });

  assert.deepEqual(mapped, ["0:undefined", "1:2"]);
});

test("選択変換は対象件数だけをバッチに数え、対象外の参照を維持する", async () => {
  const items = Array.from({ length: 10 }, (_, index) => ({ index, complete: index < 5 }));
  let yieldCount = 0;
  const mapped = await mapSelectedArrayItemsInBatches(
    items,
    (item) => !item.complete,
    (item) => ({ ...item, complete: true }),
    {
      batchSize: 2,
      yieldControl: async () => {
        yieldCount += 1;
      },
    },
  );

  assert.ok(mapped);
  assert.equal(yieldCount, 2);
  assert.equal(mapped[0], items[0]);
  assert.notEqual(mapped[5], items[5]);
  assert.equal(
    mapped.every((item) => item.complete),
    true,
  );
});
