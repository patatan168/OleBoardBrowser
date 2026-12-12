export const MAX_THREAD_LAYOUT_TRACE_BYTES = 8 * 1024 * 1024;
export const MAX_PENDING_THREAD_LAYOUT_TRACE_BYTES = 512 * 1024;

export type ThreadLayoutTraceFields = Readonly<Record<string, boolean | number | string | null>>;

export type ThreadLayoutTraceStatus = {
  enabled: boolean;
  exists: boolean;
  size: number;
};

export type ThreadLayoutTraceShareResult = "shared" | "empty" | "unavailable";

const SAFE_EVENT_PATTERN = /^[a-z0-9-]{1,64}$/;
const SAFE_IDENTITY_PATTERN = /^v2-[0-9a-f]{16}$/;
const SAFE_ITEM_KEY_PATTERN = /^\d{1,12}$/;

/** 開発者モード外で永続設定から計測が有効にならないよう判定する。 */
export function shouldEnableThreadLayoutTrace(developerMode: boolean, requested: boolean) {
  return developerMode && requested;
}

/** ログへ本文やURL相当の任意文字列が混入しない形へイベント名を制限する。 */
export function sanitizeThreadLayoutTraceEvent(event: string) {
  return SAFE_EVENT_PATTERN.test(event) ? event : "invalid-event";
}

/** 計測に必要な識別子だけを許可し、それ以外の文字列を伏せる。 */
export function sanitizeThreadLayoutTraceFields(fields: ThreadLayoutTraceFields) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => {
      if (typeof value !== "string") return [key, value];
      if (key === "identity" && SAFE_IDENTITY_PATTERN.test(value)) return [key, value];
      if (key === "itemKey" && SAFE_ITEM_KEY_PATTERN.test(value)) return [key, value];
      return [key, "[redacted]"];
    }),
  ) as Record<string, boolean | number | string | null>;
}
