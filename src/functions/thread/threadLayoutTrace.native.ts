import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import {
  MAX_PENDING_THREAD_LAYOUT_TRACE_BYTES,
  MAX_THREAD_LAYOUT_TRACE_BYTES,
  sanitizeThreadLayoutTraceEvent,
  sanitizeThreadLayoutTraceFields,
  type ThreadLayoutTraceFields,
  type ThreadLayoutTraceShareResult,
  type ThreadLayoutTraceStatus,
} from "@/functions/thread/threadLayoutTracePolicy";
import { THREAD_LAYOUT_AUDIT_RUN_ID, threadLayoutAudit } from "./threadLayoutAudit";

export type { ThreadLayoutTraceFields, ThreadLayoutTraceShareResult, ThreadLayoutTraceStatus };

const FORCE_THREAD_LAYOUT_TRACE = process.env.EXPO_PUBLIC_THREAD_LAYOUT_TRACE === "1";
const TRACE_FLUSH_DELAY_MS = 1_200;
const TRACE_FILE_NAME = "thread-layout-trace.jsonl";

const traceFile = new File(Paths.cache, TRACE_FILE_NAME);
const pendingLines: string[] = [];
let pendingMaximumEncodedBytes = 0;
let droppedPendingLineCount = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let runtimeThreadLayoutTraceEnabled = false;
let testThreadLayoutTraceEnabled = false;

/** 現在のビルド指定と開発者設定を合わせた実効状態を返す。 */
export function isThreadLayoutTraceEnabled() {
  return FORCE_THREAD_LAYOUT_TRACE || runtimeThreadLayoutTraceEnabled || testThreadLayoutTraceEnabled;
}

/** 検証スレッドだけ自動計測する。通常の計測設定は保存・変更しない。 */
export function setTestThreadLayoutTraceEnabled(enabled: boolean) {
  testThreadLayoutTraceEnabled = enabled;
}

/** 機密文字列を除いたJSON Lines形式の計測イベントを作る。 */
function createTraceLine(event: string, fields: ThreadLayoutTraceFields = {}) {
  return JSON.stringify({
    ...sanitizeThreadLayoutTraceFields(fields),
    event: sanitizeThreadLayoutTraceEvent(event),
    runId: THREAD_LAYOUT_AUDIT_RUN_ID,
    epochMs: Date.now(),
    monotonicMs: Math.round(performance.now() * 10) / 10,
  });
}

/** 計測イベントをメモリ上の書き込み待ちへ追加する。 */
function enqueueTraceLine(event: string, fields: ThreadLayoutTraceFields = {}) {
  const line = createTraceLine(event, fields);
  const lineMaximumEncodedBytes = line.length * 3 + 1;
  if (
    pendingLines.length > 0 &&
    pendingMaximumEncodedBytes + lineMaximumEncodedBytes > MAX_PENDING_THREAD_LAYOUT_TRACE_BYTES
  ) {
    droppedPendingLineCount += 1;
    scheduleTraceFlush();
    return;
  }
  pendingLines.push(line);
  pendingMaximumEncodedBytes += lineMaximumEncodedBytes;
  scheduleTraceFlush();
  if (FORCE_THREAD_LAYOUT_TRACE) console.info(`[THREAD_LAYOUT_TRACE] ${line}`);
}

/** 未保存の診断イベントをキャッシュへまとめて追記し、容量超過分の破棄件数も残す。 */
function flushPendingTraceLines() {
  flushTimer = null;
  if (pendingLines.length === 0 && droppedPendingLineCount === 0) return;
  if (droppedPendingLineCount > 0) {
    const droppedLine = createTraceLine("trace-lines-dropped", { count: droppedPendingLineCount });
    const droppedLineMaximumEncodedBytes = droppedLine.length * 3 + 1;
    if (pendingMaximumEncodedBytes + droppedLineMaximumEncodedBytes <= MAX_THREAD_LAYOUT_TRACE_BYTES) {
      pendingLines.push(droppedLine);
    }
  }
  droppedPendingLineCount = 0;
  const newestLines: string[] = [];
  let maximumEncodedBytes = 0;
  while (pendingLines.length > 0) {
    const line = pendingLines.pop();
    if (line === undefined) break;
    const lineMaximumEncodedBytes = line.length * 3 + 1;
    if (newestLines.length > 0 && maximumEncodedBytes + lineMaximumEncodedBytes > MAX_THREAD_LAYOUT_TRACE_BYTES) break;
    newestLines.push(line);
    maximumEncodedBytes += lineMaximumEncodedBytes;
  }
  pendingLines.length = 0;
  pendingMaximumEncodedBytes = 0;
  const contents = `${newestLines.reverse().join("\n")}\n`;
  try {
    const shouldRotate = traceFile.exists && traceFile.size + maximumEncodedBytes > MAX_THREAD_LAYOUT_TRACE_BYTES;
    if (!traceFile.exists || shouldRotate) traceFile.create({ overwrite: true });
    traceFile.write(contents, { append: true });
  } catch {
    // 診断失敗でアプリ本体の動作を止めない。
  }
}

/** 最初の未保存イベントから一定時間後にファイルI/Oを行い、連続操作中も定期保存する。 */
function scheduleTraceFlush() {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(flushPendingTraceLines, TRACE_FLUSH_DELAY_MS);
}

/** 開発者設定から計測状態を反映し、状態の境界をログへ残す。 */
export function setThreadLayoutTraceEnabled(enabled: boolean) {
  const wasEnabled = isThreadLayoutTraceEnabled();
  runtimeThreadLayoutTraceEnabled = enabled;
  const isEnabled = isThreadLayoutTraceEnabled();
  if (!wasEnabled && isEnabled) enqueueTraceLine("trace-session-start", { forced: FORCE_THREAD_LAYOUT_TRACE });
  if (wasEnabled && !isEnabled) {
    enqueueTraceLine("trace-session-stop", { forced: FORCE_THREAD_LAYOUT_TRACE });
    if (flushTimer !== null) clearTimeout(flushTimer);
    flushPendingTraceLines();
  }
}

/** 現在の計測可否とアプリ専用キャッシュ上のログ容量を返す。 */
export function getThreadLayoutTraceStatus(): ThreadLayoutTraceStatus {
  try {
    return {
      enabled: isThreadLayoutTraceEnabled(),
      exists: traceFile.exists,
      size: traceFile.exists ? traceFile.size : 0,
    };
  } catch {
    return { enabled: isThreadLayoutTraceEnabled(), exists: false, size: 0 };
  }
}

/** 未書き込み分を破棄して、保存済み計測ログを削除する。 */
export function clearThreadLayoutTrace() {
  threadLayoutAudit.clear();
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushTimer = null;
  pendingLines.length = 0;
  pendingMaximumEncodedBytes = 0;
  droppedPendingLineCount = 0;
  try {
    if (traceFile.exists) traceFile.delete();
  } catch {
    // 診断失敗でアプリ本体の動作を止めない。
  }
}

/** 保存済み計測ログをOSの共有画面へ渡す。 */
export async function shareThreadLayoutTrace(): Promise<ThreadLayoutTraceShareResult> {
  if (flushTimer !== null) clearTimeout(flushTimer);
  flushPendingTraceLines();
  if (!traceFile.exists || traceFile.size === 0) return "empty";
  if (!(await Sharing.isAvailableAsync())) return "unavailable";
  await Sharing.shareAsync(traceFile.uri, {
    dialogTitle: "スレッドレイアウト計測ログを共有",
    mimeType: "application/x-ndjson",
    UTI: "public.json",
  });
  return "shared";
}

/**
 * 開発者設定または診断ビルドで、可変高リストの状態遷移をアプリ内部キャッシュへ記録する。
 * @param event 計測イベント名。
 * @param fields イベント固有の数値・識別子。
 */
export function traceThreadLayout(event: string, fields: ThreadLayoutTraceFields = {}) {
  if (!isThreadLayoutTraceEnabled()) return;
  threadLayoutAudit.record(event, { ...fields, runId: THREAD_LAYOUT_AUDIT_RUN_ID });
  enqueueTraceLine(event, fields);
}
