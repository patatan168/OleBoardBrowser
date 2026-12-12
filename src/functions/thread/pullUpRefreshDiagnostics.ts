/** 実測した末尾判定を通信なしで再生し、更新成立と取消条件を照合する。 */
import {
  createPullUpRefreshGesture,
  createPullUpResponseEndSnapshot,
  measureResponseEndGeometry,
  observePullUpRefreshGesture,
  type PullUpRefreshRelease,
  resolvePullUpRefreshRelease,
  resolvePullUpResponseEndGeometry,
} from "./pullUpRefresh.ts";

type Outcome = PullUpRefreshRelease["outcome"];
export type PullUpRefreshDiagnosticResult = {
  label: string;
  expected: Outcome;
  actual: Outcome;
  passed: boolean;
};

const END_OFFSET = 412733.32928466797;
const START_OFFSET = 412733.46875;
const RELEASE_OFFSET = 412821.1875;
const VIEWPORT_HEIGHT = 667.0769653320312;

/** 末尾は固定し、nativeの再レイアウトだけが89回進んだ実機値を共通の判定へ渡す。 */
export function runPullUpRefreshDiagnostics(): PullUpRefreshDiagnosticResult[] {
  const geometry = resolvePullUpResponseEndGeometry(
    measureResponseEndGeometry({
      correctionPending: false,
      footerHeight: 88,
      logicalCorrection: 0,
      nativeContentHeight: 413489.5625,
      responseContentHeight: END_OFFSET + VIEWPORT_HEIGHT,
      tailLayoutReady: true,
      viewportHeight: VIEWPORT_HEIGHT,
    }),
  );
  const start = createPullUpResponseEndSnapshot({ geometry, itemCount: 3000, modelRevision: 1 });
  const gesture = observePullUpRefreshGesture(createPullUpRefreshGesture(START_OFFSET), start, START_OFFSET);
  let current = start;
  for (let index = 0; index < 89; index += 1) {
    current = createPullUpResponseEndSnapshot({ geometry: { ...geometry }, itemCount: 3000, modelRevision: 1 });
  }
  const changedModel = createPullUpResponseEndSnapshot({ geometry, itemCount: 3001, modelRevision: 2 });
  const cases: { label: string; expected: Outcome; actual: Outcome }[] = [
    {
      label: "再レイアウト89回・末尾位置は同じ",
      expected: "refresh",
      actual: resolvePullUpRefreshRelease(gesture, current, RELEASE_OFFSET).outcome,
    },
    {
      label: "末尾が18px移動しても引っ張り距離は十分",
      expected: "refresh",
      actual: resolvePullUpRefreshRelease(gesture, { ...current, offset: END_OFFSET + 18 }, RELEASE_OFFSET).outcome,
    },
    {
      label: "末尾が28px移動し、引っ張り距離が不足",
      expected: "recover",
      actual: resolvePullUpRefreshRelease(gesture, { ...current, offset: END_OFFSET + 28 }, RELEASE_OFFSET).outcome,
    },
    {
      label: "ドラッグ中にレス一覧が変更",
      expected: "recover",
      actual: resolvePullUpRefreshRelease(gesture, changedModel, RELEASE_OFFSET).outcome,
    },
    {
      label: "末尾のレイアウトが未確定",
      expected: "recover",
      actual: resolvePullUpRefreshRelease(gesture, { ...current, ready: false }, RELEASE_OFFSET).outcome,
    },
    {
      label: "引っ張り距離が40pxで不足",
      expected: "settle",
      actual: resolvePullUpRefreshRelease(gesture, current, START_OFFSET + 40).outcome,
    },
  ];
  return cases.map((result) => ({ ...result, passed: result.actual === result.expected }));
}
