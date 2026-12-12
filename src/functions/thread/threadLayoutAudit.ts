import type { ThreadLayoutTraceFields } from "./threadLayoutTracePolicy";

const MAX_MODELS = 16;
const MAX_ITEMS_PER_MODEL = 10_000;
export const THREAD_LAYOUT_AUDIT_TOLERANCE = 1;
export const THREAD_LAYOUT_AUDIT_RUN_ID = Date.now();
const modelIds = new WeakMap<object, number>();
let nextModelId = 1;

/** 本文・URL・キャッシュキーを記録せず、表示条件ごとの高さモデルを識別する。 */
export function getThreadLayoutAuditModelId(model: object) {
  let id = modelIds.get(model);
  if (id === undefined) {
    id = nextModelId++;
    modelIds.set(model, id);
  }
  return id;
}

type ItemAudit = {
  itemKey: string;
  observations: number;
  estimateDelta: number | null;
  maxRemeasureDelta: number;
  measuredHeight: number;
  nativeHeight: number | null;
  modelHeight: number | null;
  residual: number | null;
  maxResidual: number;
};
type ModelAudit = {
  runId: number;
  modelId: number;
  itemCount: number;
  truncated: boolean;
  items: Map<string, ItemAudit>;
};

/** 1レスの観測と独立した照合値を、別々の統計へ反映する。 */
function recordItemMeasurement(item: ItemAudit, event: string, fields: ThreadLayoutTraceFields) {
  if (event === "item-layout") {
    const { measuredHeight, previousHeight } = fields;
    if (
      typeof measuredHeight !== "number" ||
      typeof previousHeight !== "number" ||
      !Number.isFinite(measuredHeight) ||
      !Number.isFinite(previousHeight) ||
      measuredHeight <= 0
    )
      return;
    const delta = measuredHeight - previousHeight;
    item.observations += 1;
    item.measuredHeight = measuredHeight;
    if (fields.wasMeasured === false && item.estimateDelta === null) item.estimateDelta = delta;
    else item.maxRemeasureDelta = Math.max(item.maxRemeasureDelta, Math.abs(delta));
  } else {
    const { nativeHeight, modelHeight } = fields;
    if (
      typeof nativeHeight !== "number" ||
      typeof modelHeight !== "number" ||
      !Number.isFinite(nativeHeight) ||
      !Number.isFinite(modelHeight) ||
      nativeHeight <= 0 ||
      modelHeight <= 0
    )
      return;
    item.nativeHeight = nativeHeight;
    item.modelHeight = modelHeight;
    item.residual = nativeHeight - modelHeight;
    item.maxResidual = Math.max(item.maxResidual, Math.abs(item.residual));
  }
}

/** 記録上限を守りながらレス番号に対応する計測枠を返す。 */
function getAuditItem(model: ModelAudit, itemKey: string) {
  let item = model.items.get(itemKey);
  if (!item) {
    if (model.items.size >= MAX_ITEMS_PER_MODEL) {
      model.truncated = true;
      return null;
    }
    item = {
      itemKey,
      observations: 0,
      estimateDelta: null,
      maxRemeasureDelta: 0,
      measuredHeight: 0,
      nativeHeight: null,
      modelHeight: null,
      residual: null,
      maxResidual: 0,
    };
    model.items.set(itemKey, item);
  }
  return item;
}

/** 高さ測定イベントを上限付きで集計する。予測差と確定後の照合差を分ける。 */
export function createThreadLayoutAudit() {
  const models = new Map<string, ModelAudit>();
  let correctionCount = 0;
  let maxCorrectionDebt = 0;

  /** 数値計測だけを取り込み、本文を含む未知フィールドは保持しない。 */
  const record = (event: string, fields: ThreadLayoutTraceFields) => {
    if (event === "layout-commit" && typeof fields.correctionDebt === "number") {
      correctionCount += 1;
      maxCorrectionDebt = Math.max(maxCorrectionDebt, Math.abs(fields.correctionDebt));
      return;
    }
    if (!["height-model-build", "item-layout", "height-audit"].includes(event)) return;
    const modelId = fields.modelId;
    if (typeof modelId !== "number" || !Number.isFinite(modelId)) return;
    const runId = typeof fields.runId === "number" && Number.isFinite(fields.runId) ? fields.runId : 0;
    const key = `${runId}:${modelId}`;
    let model = models.get(key);
    if (!model) {
      model = { runId, modelId, itemCount: 0, truncated: false, items: new Map() };
      models.set(key, model);
      if (models.size > MAX_MODELS) models.delete(models.keys().next().value as string);
    }
    if (typeof fields.itemCount === "number") model.itemCount = fields.itemCount;
    const itemKey = fields.itemKey;
    if (event === "height-model-build" || typeof itemKey !== "string" || !/^\d{1,12}$/u.test(itemKey)) return;
    const item = getAuditItem(model, itemKey);
    if (!item) return;
    recordItemMeasurement(item, event, fields);
  };

  /** 未照合を成功扱いせず、最新値と期間中の最大差をJSON化できる形で返す。 */
  const snapshot = () => ({
    schemaVersion: 1,
    tolerancePx: THREAD_LAYOUT_AUDIT_TOLERANCE,
    correctionCount,
    maxCorrectionDebt,
    models: Array.from(models.values(), (model) => {
      const items = Array.from(model.items.values());
      const observed = items.filter((item) => item.observations > 0 || item.nativeHeight !== null);
      const checked = items.filter((item) => item.residual !== null);
      const estimates = items.flatMap((item) => (item.estimateDelta === null ? [] : [Math.abs(item.estimateDelta)]));
      const mismatches = checked.filter((item) => Math.abs(item.residual ?? 0) > THREAD_LAYOUT_AUDIT_TOLERANCE);
      return {
        runId: model.runId,
        modelId: model.modelId,
        itemCount: model.itemCount,
        truncated: model.truncated,
        observedCount: observed.length,
        checkedCount: checked.length,
        uncheckedCount: Math.max(0, model.itemCount - checked.length),
        estimateCount: estimates.length,
        meanEstimateDelta: estimates.length ? estimates.reduce((sum, value) => sum + value, 0) / estimates.length : 0,
        maxEstimateDelta: Math.max(0, ...estimates),
        maxRemeasureDelta: Math.max(0, ...items.map((item) => item.maxRemeasureDelta)),
        maxResidual: Math.max(0, ...checked.map((item) => item.maxResidual)),
        currentMismatchCount: mismatches.length,
        mismatchItems: mismatches
          .sort((a, b) => Math.abs(b.residual ?? 0) - Math.abs(a.residual ?? 0))
          .slice(0, 10)
          .map((item) => ({ ...item })),
        largestChanges: [...items]
          .sort(
            (a, b) =>
              Math.max(Math.abs(b.estimateDelta ?? 0), b.maxRemeasureDelta, b.maxResidual) -
              Math.max(Math.abs(a.estimateDelta ?? 0), a.maxRemeasureDelta, a.maxResidual),
          )
          .slice(0, 10)
          .map((item) => ({ ...item })),
      };
    }),
  });
  return {
    record,
    snapshot,
    clear: () => {
      models.clear();
      correctionCount = 0;
      maxCorrectionDebt = 0;
    },
  };
}

export const threadLayoutAudit = createThreadLayoutAudit();
export type ThreadLayoutAuditReport = ReturnType<typeof threadLayoutAudit.snapshot>;
