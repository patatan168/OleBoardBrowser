/** 背景計測の反映で表示中の行を変えず、既存の実測を推定で置き換えないことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";
import * as boards from "./boardVirtualizedList.ts";

const { createBoardVirtualizedLayout, getBoardVirtualizedRange } = boards;
const { getPreparedBoardHeightCorrection } = loadTypeScriptModule(
  new URL("./preparedBoardHeightCorrection.ts", import.meta.url),
  { "./boardVirtualizedList": boards },
);

test("4000行の未観測高が変わっても、表示中の行とその内側の位置を維持する", () => {
  const keys = Array.from({ length: 4000 }, (_, i) => String(i));
  const observed = new Map([["5", 100]]);
  const before = createBoardVirtualizedLayout(keys, observed, () => 50);
  const prepared = new Map(keys.map((key) => [key, 80]));
  const offset = before.offsets[3000] + 12;
  const delta = getPreparedBoardHeightCorrection(keys, before, observed, prepared, offset, 1000);
  const after = createBoardVirtualizedLayout(keys, observed, (i) => prepared.get(keys[i]));
  assert.equal(after.heights[5], 100);
  assert.equal(getBoardVirtualizedRange(after, offset + delta, 1000, 0).start, 3000);
  assert.equal(offset + delta - after.offsets[3000], 12);
});

test("途中までの結果と空一覧でも、現在の実測と未対象行を保持する", () => {
  const keys = ["a", "b", "c"];
  const before = createBoardVirtualizedLayout(keys, new Map(), () => 50);
  assert.equal(getPreparedBoardHeightCorrection(keys, before, new Map(), new Map([["a", 70]]), 105, 100), 20);
  assert.equal(
    getPreparedBoardHeightCorrection(
      [],
      createBoardVirtualizedLayout([], new Map(), () => 50),
      new Map(),
      new Map(),
      0,
      100,
    ),
    0,
  );
});
