/** 破損した保存設定を初期値扱いせず、機密値を含めない読込エラーへ変換する。 */
export function parseStoredSettingsJson(
  value: string,
  kind: "array" | "object" | "collection",
  label: string,
): unknown {
  try {
    const parsed: unknown = JSON.parse(value);
    const isArray = Array.isArray(parsed);
    const valid =
      kind === "array" ? isArray : parsed !== null && typeof parsed === "object" && (kind === "collection" || !isArray);
    if (valid) return parsed;
  } catch {
    // JSONのエラーメッセージには認証情報などの保存値が含まれる場合がある。
  }
  throw new Error(`${label}の保存データを読み込めませんでした。保存済みデータは変更していません。`);
}
