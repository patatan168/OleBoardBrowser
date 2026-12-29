/** 端末ファイルとIndexedDBでアーカイブ索引の更新順序を共有する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { parseStoredSettingsJson } from "@/functions/common/parseStoredSettingsJson";
import { createSerialTaskQueue } from "@/functions/common/serialTaskQueue";
import {
  isArchiveId,
  normalizeThreadArchiveEntries,
  type ThreadArchiveContent,
  type ThreadArchiveEntry,
} from "./threadArchiveTypes";

const ARCHIVE_INDEX_KEY = "thread-archive-index-v1";

type DatStorage = {
  write: (id: string, datText: string) => Promise<void>;
  read: (id: string) => Promise<string | undefined>;
  remove: (id: string) => Promise<void>;
  missingMessage: string;
};

/** 索引の復元を通らない直接操作でも、不正なIDは永続領域へ渡さない。 */
function assertArchiveId(id: string) {
  if (!isArchiveId(id)) throw new Error("アーカイブIDが正しくありません");
}

/** 保存済みの索引を読み込み、破損していればDAT本文を変更する前にエラーを返す。 */
async function readArchiveEntries(): Promise<ThreadArchiveEntry[]> {
  const value = await AsyncStorage.getItem(ARCHIVE_INDEX_KEY);
  if (value === null) return [];
  return normalizeThreadArchiveEntries(parseStoredSettingsJson(value, "array", "DATアーカイブ"));
}

/** 索引を保存し、空の場合は保存キー自体を削除する。 */
async function writeArchiveEntries(entries: readonly ThreadArchiveEntry[]) {
  if (entries.length === 0) await AsyncStorage.removeItem(ARCHIVE_INDEX_KEY);
  else await AsyncStorage.setItem(ARCHIVE_INDEX_KEY, JSON.stringify(entries));
}

/** 本文と索引の変更を直列化し、先に始まった操作の完了を後続の読み込みから観測できるようにする。 */
export function createThreadArchiveRepository(dat: DatStorage) {
  const enqueue = createSerialTaskQueue();

  /** 先行する変更を待ってから、確定した索引を返す。 */
  const loadArchiveEntries = () => enqueue(readArchiveEntries);

  /** DAT本文の保存後に索引へ登録し、失敗時は本文を可能な範囲で元に戻す。 */
  const saveArchiveContent = ({ entry, datText }: ThreadArchiveContent) =>
    enqueue(async () => {
      assertArchiveId(entry.id);
      const entries = await readArchiveEntries();
      const previousDat = entries.some((current) => current.id === entry.id) ? await dat.read(entry.id) : undefined;
      try {
        await dat.write(entry.id, datText);
        await writeArchiveEntries([entry, ...entries.filter((current) => current.id !== entry.id)]);
      } catch (reason) {
        if (previousDat === undefined) await dat.remove(entry.id).catch(() => undefined);
        else await dat.write(entry.id, previousDat).catch(() => undefined);
        throw reason;
      }
    });

  /** 指定のDAT本文を読み込み、保存領域から消えていた場合はエラーを返す。 */
  const loadArchiveContent = (entry: ThreadArchiveEntry) =>
    enqueue(async () => {
      assertArchiveId(entry.id);
      const datText = await dat.read(entry.id);
      if (datText === undefined) throw new Error(dat.missingMessage);
      return { entry, datText };
    });

  /** 現在の索引を読み直してから指定IDの表示名を変更する。 */
  const renameArchiveEntry = (id: string, title: string) =>
    enqueue(async () => {
      assertArchiveId(id);
      const entries = (await readArchiveEntries()).map((entry) => (entry.id === id ? { ...entry, title } : entry));
      await writeArchiveEntries(entries);
      return entries;
    });

  /** 索引の保存が済んでから本文を削除し、本文の削除に失敗したら索引を復元する。 */
  const deleteArchiveEntry = (id: string) =>
    enqueue(async () => {
      assertArchiveId(id);
      const entries = await readArchiveEntries();
      const next = entries.filter((entry) => entry.id !== id);
      const indexChanged = next.length !== entries.length;
      if (indexChanged) await writeArchiveEntries(next);
      try {
        await dat.remove(id);
      } catch (reason) {
        if (indexChanged) {
          try {
            await writeArchiveEntries(entries);
          } catch (restoreError) {
            throw new AggregateError([reason, restoreError], "DATを削除できず、アーカイブ一覧の復元にも失敗しました。");
          }
        }
        throw reason;
      }
      return next;
    });

  return { loadArchiveEntries, saveArchiveContent, loadArchiveContent, renameArchiveEntry, deleteArchiveEntry };
}
