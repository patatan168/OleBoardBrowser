import { decodeHtmlEntities } from "@/functions/common/decodeHtmlEntities";
import { assertImportFileSize, MAX_DAT_IMPORT_BYTES } from "@/functions/common/importFileSizePolicy";
import {
  decodeImportedDat,
  encodeDatText,
  getFirstArchiveDatLine,
  validateAndCountDatResponses,
} from "./datArchiveFormat";
import { downloadDatFile, downloadDatFiles, pickDatFile } from "./datFileTransfer";
import {
  deleteArchiveEntry,
  loadArchiveContent,
  loadArchiveEntries,
  renameArchiveEntry,
  saveArchiveContent,
} from "./threadArchiveStorage";
import type { DatTextEncoding, ThreadArchiveContent, ThreadArchiveEntry } from "./threadArchiveTypes";

export type { DatTextEncoding, ThreadArchiveContent, ThreadArchiveEntry };
export {
  decodeImportedDat,
  deleteArchiveEntry,
  encodeDatText,
  loadArchiveContent,
  loadArchiveEntries,
  renameArchiveEntry,
};

const DAT_IMPORT_SIZE_ERROR = "25MBを超えるDATファイルはインポートできません";

/** ファイル名として扱いにくい記号を除いたDAT出力名を作る。 */
function createDatFileName(title: string) {
  const controlSafeTitle = Array.from(title, (character) =>
    (character.codePointAt(0) ?? 0) < 32 ? "_" : character,
  ).join("");
  const safeTitle = controlSafeTitle
    .replace(/[\\/:*?"<>|]/gu, "_")
    .replace(/\s+/gu, " ")
    .trim()
    .slice(0, 80);
  return `${safeTitle || "thread"}.dat`;
}

/** DATの先頭行または元ファイル名からアーカイブ表示名を決める。 */
function inferArchiveTitle(datText: string, fileName: string) {
  const firstLine = getFirstArchiveDatLine(datText);
  const parts = firstLine.split("<>");
  const titleField = /^\d+$/u.test(parts[0] ?? "") && parts.length >= 7 ? parts[5] : parts[4];
  const title = decodeHtmlEntities((titleField ?? "").replace(/<[^>]+>/gu, "")).trim();
  if (title) return title;
  return fileName.replace(/\.dat$/iu, "").trim() || "インポートしたスレッド";
}

/**
 * ファイル選択からDATを検証し、独立したオフラインアーカイブへ保存する。
 * @returns キャンセル時はnull、保存時は作成したアーカイブ情報。
 * @throws サイズ超過、DAT形式不正、ファイル操作失敗時。
 */
export async function importThreadArchive(hint?: DatTextEncoding): Promise<ThreadArchiveEntry | null> {
  const selected = await pickDatFile();
  if (!selected) return null;
  if (selected.bytes.byteLength === 0) throw new Error("空のDATファイルはインポートできません");
  assertImportFileSize(selected.bytes.byteLength, MAX_DAT_IMPORT_BYTES, DAT_IMPORT_SIZE_ERROR);

  const { datText, encoding } = decodeImportedDat(selected.bytes, hint);
  const responseCount = validateAndCountDatResponses(datText);
  const entry: ThreadArchiveEntry = {
    id: `archive-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    title: inferArchiveTitle(datText, selected.name),
    originalFileName: selected.name,
    responseCount,
    byteLength: selected.bytes.byteLength,
    importedAt: Date.now(),
    encoding,
  };
  await saveArchiveContent({ entry, datText });
  return entry;
}

/**
 * 取得済みDATを独立したアーカイブへ保存する。
 * @param datText 保存するDAT本文。
 * @param title アーカイブに表示するスレッドタイトル。
 * @param encoding 元掲示板で使われるDATの文字コード。
 * @returns 保存したアーカイブ情報。
 * @throws DATが空、形式不正、または保存に失敗した場合。
 */
export async function archiveDatText(
  datText: string,
  title: string,
  encoding: DatTextEncoding,
): Promise<ThreadArchiveEntry> {
  if (!datText) throw new Error("アーカイブできるDATがありません");
  const encodedDat = encodeDatText(datText, encoding);
  const entry: ThreadArchiveEntry = {
    id: `archive-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    title,
    originalFileName: createDatFileName(title),
    responseCount: validateAndCountDatResponses(datText),
    byteLength: encodedDat.byteLength,
    importedAt: Date.now(),
    encoding,
  };
  await saveArchiveContent({ entry, datText });
  return entry;
}

/** 指定したアーカイブを元文字コードのDATファイルとしてダウンロードする。 */
export async function exportThreadArchive(entry: ThreadArchiveEntry) {
  const content = await loadArchiveContent(entry);
  return downloadDatFile(encodeDatText(content.datText, entry.encoding), createDatFileName(entry.title));
}

/**
 * 指定した複数アーカイブを元文字コードの個別DATファイルとして一括ダウンロードする。
 * @param entries 一覧順を維持して出力するアーカイブ。
 * @returns 全件の保存完了、または保存先選択のキャンセル。
 * @throws 対象が空、アーカイブ読込、変換、ファイル保存に失敗した場合。
 */
export async function exportThreadArchives(entries: readonly ThreadArchiveEntry[]) {
  if (entries.length === 0) throw new Error("書き出すアーカイブを選択してください");
  return downloadDatFiles(
    entries.map((entry) => ({
      fileName: createDatFileName(entry.title),
      mimeType: "application/octet-stream",
      loadContents: async () => {
        const content = await loadArchiveContent(entry);
        return encodeDatText(content.datText, entry.encoding);
      },
    })),
  );
}
