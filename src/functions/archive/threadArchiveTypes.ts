import { BOARD_ENCODINGS, type BoardEncoding } from "../common/boardEncoding.ts";

export type DatTextEncoding = BoardEncoding;

export type ThreadArchiveEntry = {
  id: string;
  title: string;
  originalFileName: string;
  responseCount: number;
  byteLength: number;
  importedAt: number;
  encoding: DatTextEncoding;
};

export type ThreadArchiveContent = {
  entry: ThreadArchiveEntry;
  datText: string;
};

/** アーカイブIDはファイル名の単一の構成要素として扱える値に限定する。 */
export function isArchiveId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(id);
}

/** JSONから復元した値を検証し、有効なアーカイブ索引だけを返す。 */
export function normalizeThreadArchiveEntries(value: unknown): ThreadArchiveEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is ThreadArchiveEntry =>
      Boolean(item) &&
      typeof item === "object" &&
      isArchiveId((item as ThreadArchiveEntry).id) &&
      typeof (item as ThreadArchiveEntry).title === "string" &&
      typeof (item as ThreadArchiveEntry).originalFileName === "string" &&
      typeof (item as ThreadArchiveEntry).responseCount === "number" &&
      typeof (item as ThreadArchiveEntry).byteLength === "number" &&
      typeof (item as ThreadArchiveEntry).importedAt === "number" &&
      BOARD_ENCODINGS.includes((item as ThreadArchiveEntry).encoding),
  );
}
