/** 画面で共用する一時エラーの表示状態を管理する。 */
import { useCallback, useState } from "react";

/** 開発者向け詳細と通常利用者向け要約を一つの寿命で管理する。 */
export function useTransientErrorState() {
  const [error, setError] = useState<string | null>(null);
  const [errorSummary, setErrorSummary] = useState<string | null>(null);

  const dismissError = useCallback(() => {
    setError(null);
    setErrorSummary(null);
  }, []);

  const reportError = useCallback((summary: string, detail: string) => {
    setErrorSummary(summary);
    setError(detail);
  }, []);

  return { dismissError, error, errorSummary, reportError };
}
