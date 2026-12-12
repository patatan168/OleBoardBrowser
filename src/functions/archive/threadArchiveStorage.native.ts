/** アーカイブのDAT本文を端末内のUTF-8ファイルに保存する。 */
import { Directory, File, Paths } from "expo-file-system";
import { createThreadArchiveRepository } from "./threadArchiveRepository";

const archiveDirectory = new Directory(Paths.document, "thread-archives");

/** アーカイブIDに対応するUTF-8内部ファイルを取得する。 */
function getArchiveFile(id: string) {
  return new File(archiveDirectory, `${id}.dat`);
}

export const { loadArchiveEntries, saveArchiveContent, loadArchiveContent, renameArchiveEntry, deleteArchiveEntry } =
  createThreadArchiveRepository({
    async write(id, datText) {
      if (!archiveDirectory.exists) archiveDirectory.create({ idempotent: true, intermediates: true });
      const file = getArchiveFile(id);
      file.create({ overwrite: true, intermediates: true });
      file.write(datText);
    },
    async read(id) {
      const file = getArchiveFile(id);
      return file.exists ? file.text() : undefined;
    },
    async remove(id) {
      const file = getArchiveFile(id);
      if (file.exists) file.delete();
    },
    missingMessage: "アーカイブのDATファイルが見つかりません",
  });
