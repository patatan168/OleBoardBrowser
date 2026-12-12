/** 読み込み・書き出しで共通のファイル容量制限を管理する。 */
const MEBIBYTE = 1024 * 1024;

export const MAX_DAT_IMPORT_BYTES = 25 * MEBIBYTE;
export const MAX_JSON_IMPORT_BYTES = 8 * MEBIBYTE;

/**
 * ファイル全体をメモリへ読み込む前後で、既知のバイト数が上限内か検証する。
 * @param byteLength ファイル選択結果または読込後データのバイト数。不明時はnull。
 * @param maximumBytes 許可する最大バイト数。
 * @param errorMessage 上限超過時に利用者へ通知する文言。
 * @throws 有限な非負のバイト数が上限を超えた場合。
 */
export function assertImportFileSize(
  byteLength: number | null | undefined,
  maximumBytes: number,
  errorMessage: string,
) {
  if (typeof byteLength !== "number" || !Number.isFinite(byteLength) || byteLength < 0) return;
  if (byteLength > maximumBytes) throw new Error(errorMessage);
}

/** JSON文字列をUTF-8へ変換したバイト数で共通上限を検査する。 */
export function assertJsonFileContentsSize(contents: string): void {
  assertImportFileSize(
    new TextEncoder().encode(contents).byteLength,
    MAX_JSON_IMPORT_BYTES,
    "設定バックアップが大きすぎます（上限8MB）",
  );
}
