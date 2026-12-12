export type DatTextEncoding = "UTF-8" | "Shift_JIS" | "EUC-JP";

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

/** JSONから復元した値を検証し、有効なアーカイブ索引だけを返す。 */
export function normalizeThreadArchiveEntries(value: unknown): ThreadArchiveEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is ThreadArchiveEntry =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as ThreadArchiveEntry).id === "string" &&
      typeof (item as ThreadArchiveEntry).title === "string" &&
      typeof (item as ThreadArchiveEntry).originalFileName === "string" &&
      typeof (item as ThreadArchiveEntry).responseCount === "number" &&
      typeof (item as ThreadArchiveEntry).byteLength === "number" &&
      typeof (item as ThreadArchiveEntry).importedAt === "number" &&
      ["UTF-8", "Shift_JIS", "EUC-JP"].includes((item as ThreadArchiveEntry).encoding),
  );
}
