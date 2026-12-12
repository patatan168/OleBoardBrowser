import assert from "node:assert/strict";
import test from "node:test";
import { createThreadLayoutAudit, getThreadLayoutAuditModelId } from "./threadLayoutAudit.ts";

const observe = (audit, fields = {}) =>
  audit.record("item-layout", {
    modelId: 1,
    itemCount: 10,
    itemKey: "1",
    measuredHeight: 100,
    previousHeight: 100,
    wasMeasured: false,
    ...fields,
  });
const check = (audit, fields = {}) =>
  audit.record("height-audit", {
    modelId: 1,
    itemKey: "1",
    nativeHeight: 100,
    modelHeight: 100,
    ...fields,
  });

test("予測と同じ高さも実測済みとして数え、未照合を成功扱いしない", () => {
  const audit = createThreadLayoutAudit();
  observe(audit);
  let report = audit.snapshot().models[0];
  assert.equal(report.observedCount, 1);
  assert.equal(report.checkedCount, 0);
  assert.equal(report.uncheckedCount, 10);
  check(audit);
  report = audit.snapshot().models[0];
  assert.equal(report.checkedCount, 1);
  assert.equal(report.uncheckedCount, 9);
  assert.equal(report.currentMismatchCount, 0);
  check(audit, { itemKey: "2" });
  assert.equal(audit.snapshot().models[0].observedCount, 2, "独立したネイティブ照合も実測として数える");
});

test("大きな予測差・NG展開と、ネイティブ照合の不整合を分ける", () => {
  const audit = createThreadLayoutAudit();
  observe(audit, { previousHeight: 400 });
  observe(audit, { previousHeight: 100, measuredHeight: 250, wasMeasured: true });
  check(audit, { nativeHeight: 250, modelHeight: 250 });
  const report = audit.snapshot().models[0];
  assert.equal(report.maxEstimateDelta, 300);
  assert.equal(report.maxRemeasureDelta, 150);
  assert.equal(report.maxResidual, 0);
  assert.equal(report.currentMismatchCount, 0);
});

test("1px以内の丸めを許容し、不整合が解消しても期間中の最大差を残す", () => {
  const audit = createThreadLayoutAudit();
  observe(audit);
  check(audit, { nativeHeight: 120 });
  const old = audit.snapshot();
  assert.equal(old.models[0].currentMismatchCount, 1);
  assert.equal(old.models[0].mismatchItems[0].residual, 20);
  check(audit, { nativeHeight: 100.5 });
  const report = audit.snapshot().models[0];
  assert.equal(report.currentMismatchCount, 0);
  assert.equal(report.maxResidual, 20);
  assert.equal(old.models[0].mismatchItems[0].residual, 20, "取得済みJSONは後の測定で変わらない");
});

test("設定変更やスレッド切り替えで同じレス番号の測定を混ぜない", () => {
  const first = {};
  const second = {};
  assert.equal(getThreadLayoutAuditModelId(first), getThreadLayoutAuditModelId(first));
  assert.notEqual(getThreadLayoutAuditModelId(first), getThreadLayoutAuditModelId(second));
  const audit = createThreadLayoutAudit();
  observe(audit, { modelId: 1 });
  check(audit, { modelId: 1, nativeHeight: 130 });
  observe(audit, { modelId: 2 });
  check(audit, { modelId: 2 });
  assert.deepEqual(
    audit.snapshot().models.map((model) => model.currentMismatchCount),
    [1, 0],
  );
  observe(audit, { runId: 2, modelId: 1 });
  assert.equal(audit.snapshot().models.length, 3, "再起動後に同じモデル番号が現れても混ぜない");
});

test("本文を保持せず、不正な測定値を採用せず、履歴を16条件に制限する", () => {
  const audit = createThreadLayoutAudit();
  observe(audit, { body: "private content", measuredHeight: Number.NaN });
  check(audit, { nativeHeight: -1 });
  assert.equal(audit.snapshot().models[0].observedCount, 0);
  assert.equal(audit.snapshot().models[0].checkedCount, 0);
  for (let modelId = 2; modelId <= 20; modelId += 1) observe(audit, { modelId });
  const report = audit.snapshot();
  assert.equal(report.models.length, 16);
  assert.equal(report.models[0].modelId, 5);
  assert.doesNotMatch(JSON.stringify(report), /private content/);
  audit.clear();
  assert.equal(audit.snapshot().models.length, 0);
});
