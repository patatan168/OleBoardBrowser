/** アップロード履歴の長押し対象に対応する操作を共通メニューに渡す。 */
import { HistoryEntryActionMenu } from "@/components/history/HistoryEntryActionMenu";
import type { UploadHistoryEntry } from "@/functions/upload/uploadHistory";

type Props = {
  entry: UploadHistoryEntry | null;
  title: string;
  useUrlLabel: string;
  onClose: () => void;
  onDelete: () => void;
  onEditTitle: () => void;
  onUseUrl: () => void;
  onView: () => void;
};

/** アップロード履歴の長押し対象へ、画像ビューとURL・削除操作を提供する。 */
export function UploadHistoryActionMenu({
  entry,
  title,
  useUrlLabel,
  onClose,
  onDelete,
  onEditTitle,
  onUseUrl,
  onView,
}: Props) {
  return (
    <HistoryEntryActionMenu
      visible={entry !== null}
      closeLabel="アップロード履歴の操作メニューを閉じる"
      title={title}
      selectableUrl={entry?.url}
      actions={[
        {
          title: "画像ビューで見る",
          description: "拡大・スワイプ・保存ができるビューアーを開きます",
          onPress: onView,
        },
        {
          title: "タイトルを編集",
          description: "履歴と画像ビューに表示する名前を変更します",
          onPress: onEditTitle,
        },
        { title: useUrlLabel, description: "この履歴のURLを利用します", onPress: onUseUrl },
        { title: "この履歴を削除", destructive: true, onPress: onDelete },
      ]}
      onClose={onClose}
    />
  );
}
