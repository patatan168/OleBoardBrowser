/** 大量の行高通知を集約し、並べ替えと画面破棄後の旧通知を確定しないことを検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import { loadTypeScriptModule } from "../../../scripts/helpers/loadTypeScriptModule.mjs";

const { createBoardMeasurementBatch } = loadTypeScriptModule(new URL("./boardMeasurementBatch.ts", import.meta.url));

test("可視行の計測を即時確定しても配置commitを待ち、取消済みRAFは後続の計測を取り込まない", () => {
  const jobs = [],
    results = [],
    canceled = [];
  const batch = createBoardMeasurementBatch({
    schedule: (fn) => {
      jobs.push(fn);
      return jobs.length;
    },
    cancel: (id) => canceled.push(id),
    getModelId: () => 1,
    commit: (value) => results.push(value),
  });
  for (let i = 0; i < 1000; i++) batch.enqueue(String(i % 10), 1, 70 + i);
  batch.flush();
  assert.equal(results.length, 1);
  assert.equal(results[0].size, 10);
  assert.deepEqual(canceled, [1]);
  assert.equal(batch.hasPending(), true);
  batch.acknowledge(results[0]);
  assert.equal(batch.hasPending(), false);
  batch.enqueue("later", 1, 100);
  jobs[0]();
  assert.equal(results.length, 1);
  jobs[1]();
  assert.equal(results.length, 2);
  assert.equal(results[1].get("later"), 100);
});

test("1万回の連続計測は1予約・1確定にまとめ、各行の最終高を使う", () => {
  const jobs = [],
    results = [];
  const batch = createBoardMeasurementBatch({
    schedule: (fn) => {
      jobs.push(fn);
      return jobs.length;
    },
    cancel() {},
    getModelId: () => 1,
    commit: (value) => results.push(value),
  });
  for (let i = 0; i < 10000; i++) batch.enqueue(String(i % 100), 1, 50 + i);
  assert.equal(jobs.length, 1);
  assert.equal(results.length, 0);
  jobs[0]();
  assert.equal(results.length, 1);
  assert.equal(results[0].size, 100);
  assert.equal(results[0].get("99"), 10049);
});

test("並び・幅の世代変更と取消後は旧通知を捨て、新しい世代だけ確定する", () => {
  let model = 1;
  const jobs = [],
    results = [],
    canceled = [];
  const batch = createBoardMeasurementBatch({
    schedule: (fn) => {
      jobs.push(fn);
      return jobs.length;
    },
    cancel: (id) => canceled.push(id),
    getModelId: () => model,
    commit: (value) => results.push(value),
  });
  batch.enqueue("a", 1, 70);
  model = 2;
  batch.enqueue("b", 2, 80);
  jobs[0]();
  assert.deepEqual(JSON.parse(JSON.stringify([...results[0]])), [["b", 80]]);
  batch.enqueue("a", 2, 90);
  batch.cancel();
  jobs[1]();
  assert.equal(results.length, 1);
  assert.deepEqual(canceled, [2]);
  batch.enqueue("c", 2, 100);
  jobs[2]();
  assert.deepEqual(JSON.parse(JSON.stringify([...results[1]])), [["c", 100]]);
});

test("更新予約後もReact配置commitまでは待ち、古い高さの確認で解除しない", () => {
  const jobs = [],
    values = [];
  let model = 1;
  const batch = createBoardMeasurementBatch({
    schedule: (fn) => {
      jobs.push(fn);
      return jobs.length;
    },
    cancel() {},
    getModelId: () => model,
    commit: (v) => values.push(v),
  });
  batch.enqueue("a", 1, 81.52);
  assert.equal(batch.hasPending(), true);
  jobs[0]();
  assert.equal(batch.hasPending(), true);
  batch.acknowledge(new Map([["a", 81.38]]));
  assert.equal(batch.hasPending(), true);
  batch.acknowledge(values[0]);
  assert.equal(batch.hasPending(), false);
  batch.enqueue("a", 1, 90);
  jobs[1]();
  model = 2;
  batch.acknowledge(new Map());
  assert.equal(batch.hasPending(), false);
});

test("同じ行の旧世代の計測が遅れても、現在の世代の高さを失わない", () => {
  const results = [];
  const batch = createBoardMeasurementBatch({
    schedule: () => 1,
    cancel() {},
    getModelId: () => 2,
    commit: (updates) => results.push(updates.get("same")),
  });
  batch.enqueue("same", 2, 80);
  batch.enqueue("same", 1, 60);
  batch.flush();
  assert.deepEqual(results, [80]);
});
