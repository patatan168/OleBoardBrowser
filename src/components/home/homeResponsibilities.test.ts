/** 担当外の保存処理や画面状態を操作フックへ公開しないことを型検査する。 */
import type { useHomeHistoryActions } from "./useHomeHistoryActions";
import type { useHomeLayoutTest } from "./useHomeLayoutTest";
import type { useHomeStartup } from "./useHomeStartup";
import type { useHomeThreadNavigation } from "./useHomeThreadNavigation";

/** 各フックの実際の引数型に、禁止した依存が追加されないことを確認する。実行しない。 */
export function checkHomeBoundaries(
  history: Parameters<typeof useHomeHistoryActions>[0],
  diagnostic: Parameters<typeof useHomeLayoutTest>[0],
  startup: Parameters<typeof useHomeStartup>[0],
  navigation: Parameters<typeof useHomeThreadNavigation>[0],
) {
  // @ts-expect-error 履歴操作にソース保存を公開しない。
  history.sourcesQueue.update([]);
  // @ts-expect-error 一時診断に永続NGルールの保存を公開しない。
  diagnostic.updateNgRules([]);
  // @ts-expect-error 起動処理に投稿設定の保存を公開しない。
  startup.updateUploadSettings({});
  // @ts-expect-error 遷移処理に設定バックアップの復元を公開しない。
  navigation.importSettingsBackup({});
}
