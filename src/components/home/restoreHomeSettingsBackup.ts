/** バックアップ復元を各保存キューと同期し、確認できた実値だけをホームへ反映する。 */
import { syncBackgroundDatTaskRegistration } from "@/functions/backgroundDat/backgroundDatTask";
import { restoreSettingsBackup } from "@/functions/settings/restoreSettingsBackup";
import type { SettingsBackupSnapshot } from "@/functions/settings/settingsBackup";
import type { ThemeSettings } from "@/functions/settings/themeSettings";

type Fields = Awaited<ReturnType<typeof restoreSettingsBackup>>["fields"];
type Value<K extends keyof Fields> = Exclude<NonNullable<Fields[K]>["value"], undefined>;
type Queue<T> = { waitForPending(): Promise<unknown>; replace(value: T): void; invalidate(): void };
type QueueKey = "sources" | "favorites" | "media" | "interaction" | "upload" | "ng" | "aliases" | "wordMarkers";
type Queues = { [K in QueueKey]: Queue<Value<K>> } & {
  media: { getLoaded(): Promise<Value<"media">> };
};
type Dependencies = {
  queues: Queues;
  beforeRestore(): void;
  waitForOtherSaves(): Promise<unknown>;
  replaceThemeSettings(settings: ThemeSettings): Promise<void>;
  applyFavoriteTop(value: Value<"favoriteTop">): void;
  applyBackground(value: Value<"background">): void;
  applySort(value: Value<"sort">): void;
  applySources(value: Value<"sources">): Promise<void>;
};

/** 読み戻しに失敗した項目を、復元前の表示値のまま保存可能にしない。 */
function reconcileQueue<T>(queue: Queue<T>, field: { value: T | undefined } | null) {
  if (!field) return;
  if (field.value !== undefined) queue.replace(field.value);
  else queue.invalidate();
}

/**
 * 保存待ちを終え、端末専用設定を実値から引き継いで復元する。
 * @throws 読込・復元・OS登録に失敗した場合。部分成功時も各キューは確認できた実値へ同期する。
 */
export async function restoreHomeSettingsBackup(snapshot: SettingsBackupSnapshot, dependencies: Dependencies) {
  const { queues } = dependencies;
  dependencies.beforeRestore();
  await Promise.all([
    ...Object.values(queues).map((queue) => queue.waitForPending()),
    dependencies.waitForOtherSaves(),
  ]);
  const mediaSettings = await queues.media.getLoaded();
  const { fields, message } = await restoreSettingsBackup(snapshot, {
    mediaSettings,
    replaceThemeSettings: dependencies.replaceThemeSettings,
  });
  reconcileQueue(queues.favorites, fields.favorites);
  reconcileQueue(queues.media, fields.media);
  reconcileQueue(queues.interaction, fields.interaction);
  reconcileQueue(queues.upload, fields.upload);
  reconcileQueue(queues.ng, fields.ng);
  reconcileQueue(queues.aliases, fields.aliases);
  reconcileQueue(queues.wordMarkers, fields.wordMarkers);
  reconcileQueue(queues.sources, fields.sources);
  if (fields.favoriteTop.value !== undefined) dependencies.applyFavoriteTop(fields.favoriteTop.value);
  if (fields.background.value !== undefined) dependencies.applyBackground(fields.background.value);
  if (fields.sort.value !== undefined) dependencies.applySort(fields.sort.value);
  if (fields.sources.value !== undefined) await dependencies.applySources(fields.sources.value);
  let registrationMessage = "";
  try {
    if (fields.background.value !== undefined) await syncBackgroundDatTaskRegistration();
  } catch {
    registrationMessage = "設定は保存しましたが、バックグラウンド取得の登録を更新できませんでした。";
  }
  if (message || registrationMessage) throw new Error([message, registrationMessage].filter(Boolean).join("\n"));
}
