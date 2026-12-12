/** 同じcommit前の連続計測、並替え・世代変更、保持行の重複通知を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const { createBoardItemMeasurements } = loadTypeScriptModule(new URL("./boardItemMeasurements.ts", import.meta.url));
const initial = {
  modelId: 1,
  keys: ["a", "b"],
  layout: { heights: [50, 60], offsets: [0, 50], totalHeight: 110 },
  measuredHeights: new Map(),
};

test("commit前に同じ行の計測が重複しても、差分と補正を二度加算しない", () => {
  const observer = createBoardItemMeasurements(initial);
  assert.equal(observer.observe("a", 0, 1, 70).delta, 20);
  assert.equal(observer.observe("a", 0, 1, 70), null);
  assert.equal(observer.observe("a", 0, 1, 80).delta, 10);
  observer.commit({ ...initial, measuredHeights: new Map([["a", 80]]) });
  assert.equal(observer.observe("a", 0, 1, 80), null);
  assert.equal(initial.measuredHeights.size, 0, "Reactのstate用Mapを直接変更しない");
});

test("並替え・世代変更後の旧通知と無効高を破棄し、新しい計測は受け付ける", () => {
  const observer = createBoardItemMeasurements(initial);
  observer.observe("a", 0, 1, 80);
  observer.commit({ ...initial, modelId: 2, keys: ["b", "a"] });
  assert.equal(observer.observe("a", 0, 1, 100), null);
  assert.equal(observer.observe("a", 0, 2, 100), null);
  for (const height of [0, -1, NaN, Infinity]) assert.equal(observer.observe("a", 1, 2, height), null);
  assert.equal(observer.observe("a", 1, 2, 75).delta, 15);
});

test("可変高の完了判定に必要な1ピクセル差を保存し、板行の従来許容差は維持する", () => {
  const density = 2.625,
    estimate = 81 + 1 / density,
    actual = 213 / density;
  const context = { ...initial, keys: ["a"], layout: { heights: [estimate], offsets: [0], totalHeight: estimate } };
  const normal = createBoardItemMeasurements(context);
  assert.equal(normal.observe("a", 0, 1, actual), null);
  const measured = createBoardItemMeasurements({ ...context, heightTolerance: 0.5 / density });
  assert.notEqual(Math.round(estimate * density), Math.round(actual * density));
  const update = measured.observe("a", 0, 1, actual);
  assert.ok(update);
  assert.ok(Math.abs(update.delta - (actual - estimate)) < 0.000001);
  assert.equal(measured.observe("a", 0, 1, actual), null);
});

test("外寸同期では半ピクセル未満の自然高差も保存し、重複した数値通知だけを除く", () => {
  const estimate = 81.38095238095238,
    actual = 81.5238037109375;
  const context = {
    ...initial,
    keys: ["a"],
    layout: { heights: [estimate], offsets: [0], totalHeight: estimate },
    heightTolerance: 0.001,
  };
  const observer = createBoardItemMeasurements(context);
  const update = observer.observe("a", 0, 1, actual);
  assert.ok(update);
  assert.ok(update.delta > 0.14 && update.delta < 0.15);
  observer.commit({ ...context, measuredHeights: new Map([["a", actual]]) });
  assert.equal(observer.observe("a", 0, 1, actual), null);
  assert.equal(observer.observe("a", 0, 1, actual + 0.00001), null);
});
