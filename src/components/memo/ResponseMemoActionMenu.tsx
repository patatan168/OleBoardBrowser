/** メモの長押し対象に応じて履歴メニューの操作を選ぶ。 */
import { HistoryEntryActionMenu } from "@/components/history/HistoryEntryActionMenu";
import {
  getResponseMemoDisplayTitle,
  hasResponseMemoMetadata,
  type ResponseMemoEntry,
} from "@/functions/memo/responseMemo";

type Props = {
  entry: ResponseMemoEntry | null;
  copyError?: string;
  onClose: () => void;
  onCopyWithMetadata: () => void;
  onDelete: () => void;
  onEdit: () => void;
  onInsert?: () => void;
};

/** メモの長押し対象へ、挿入・編集・利用可能なコピー・削除操作を提供する。 */
export function ResponseMemoActionMenu({
  entry,
  copyError,
  onClose,
  onCopyWithMetadata,
  onDelete,
  onEdit,
  onInsert,
}: Props) {
  const actions = [
    {
      title: "メモを編集",
      description: "本文と検索用タイトルを変更します",
      onPress: onEdit,
    },
  ];
  if (onInsert) {
    actions.unshift({ title: "投稿本文に挿入", description: "選択したメモの本文を追加します", onPress: onInsert });
  }
  if (entry && hasResponseMemoMetadata(entry)) {
    actions.push({
      title: "メタ情報ありでコピー",
      description: "本文にスレッド、ヘッダー、レスURLを付けてコピーします",
      onPress: onCopyWithMetadata,
    });
  }
  return (
    <HistoryEntryActionMenu
      visible={entry !== null}
      closeLabel="メモの操作メニューを閉じる"
      errorMessage={copyError}
      title={entry ? getResponseMemoDisplayTitle(entry) : ""}
      subtitle={entry?.threadTitle}
      actions={[...actions, { title: "このメモを削除", destructive: true, onPress: onDelete }]}
      onClose={onClose}
    />
  );
}
