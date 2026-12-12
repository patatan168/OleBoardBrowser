/**
 * SETTING.TXTから指定項目の値を取得する。
 *
 * @param text SETTING.TXTの本文。
 * @param key 取得する設定名。
 * @returns 前後空白を除いた設定値。未設定または空の場合はnull。
 */
export function parseBoardSettingValue(text: string, key: string): string | null {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const value = text.match(new RegExp(`^${escapedKey}=(.*)$`, "m"))?.[1]?.trim();
  return value || null;
}

/**
 * SETTING.TXTから板固有の最大レス数を取得する。
 * @param text SETTING.TXTの本文。
 * @returns 正の安全な整数で指定された上限。未設定または不正な場合はnull。
 */
export function parseBoardResponseLimit(text: string): number | null {
  const value = parseBoardSettingValue(text, "BBS_RES_MAX");
  if (!value || !/^\d+$/u.test(value)) return null;
  const limit = Number(value);
  return Number.isSafeInteger(limit) && limit > 0 ? limit : null;
}
