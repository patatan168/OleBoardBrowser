import {
  sanitizeThreadLayoutTraceEvent,
  sanitizeThreadLayoutTraceFields,
  type ThreadLayoutTraceFields,
  type ThreadLayoutTraceShareResult,
  type ThreadLayoutTraceStatus,
} from "@/functions/thread/threadLayoutTracePolicy";
import { THREAD_LAYOUT_AUDIT_RUN_ID, threadLayoutAudit } from "./threadLayoutAudit";

export type { ThreadLayoutTraceFields, ThreadLayoutTraceShareResult, ThreadLayoutTraceStatus };

const FORCE_THREAD_LAYOUT_TRACE = process.env.EXPO_PUBLIC_THREAD_LAYOUT_TRACE === "1";
let runtimeThreadLayoutTraceEnabled = false;
let testThreadLayoutTraceEnabled = false;

/** ビルド・通常設定・検証スレッドのいずれかが要求した場合だけ計測する。 */
export function isThreadLayoutTraceEnabled() {
  return FORCE_THREAD_LAYOUT_TRACE || runtimeThreadLayoutTraceEnabled || testThreadLayoutTraceEnabled;
}

/** 検証スレッドだけ自動計測する。通常の計測設定は保存・変更しない。 */
export function setTestThreadLayoutTraceEnabled(enabled: boolean) {
  testThreadLayoutTraceEnabled = enabled;
}

/** 現在のプラットフォームで計測を有効または無効にする。 */
export function setThreadLayoutTraceEnabled(enabled: boolean) {
  runtimeThreadLayoutTraceEnabled = enabled;
}

/** 現在の計測可否と保存済みログの状態を返す。 */
export function getThreadLayoutTraceStatus(): ThreadLayoutTraceStatus {
  return {
    enabled: isThreadLayoutTraceEnabled(),
    exists: false,
    size: 0,
  };
}

/** ファイル保存に非対応のプラットフォームで計測ログを消去する。 */
export function clearThreadLayoutTrace() {
  threadLayoutAudit.clear();
}

/** ファイル共有に非対応のプラットフォームで未対応状態を返す。 */
export async function shareThreadLayoutTrace(): Promise<ThreadLayoutTraceShareResult> {
  return "unavailable";
}

/**
 * 開発者設定または診断ビルドで、可変高リストの状態遷移をコンソールへ記録する。
 * @param event 計測イベント名。
 * @param fields イベント固有の数値・識別子。
 */
export function traceThreadLayout(event: string, fields: ThreadLayoutTraceFields = {}) {
  if (!isThreadLayoutTraceEnabled()) return;
  threadLayoutAudit.record(event, { ...fields, runId: THREAD_LAYOUT_AUDIT_RUN_ID });
  console.info(
    `[THREAD_LAYOUT_TRACE] ${JSON.stringify({
      ...sanitizeThreadLayoutTraceFields(fields),
      event: sanitizeThreadLayoutTraceEvent(event),
      runId: THREAD_LAYOUT_AUDIT_RUN_ID,
      epochMs: Date.now(),
      monotonicMs: Math.round(performance.now() * 10) / 10,
    })}`,
  );
}
