/** スレッド閲覧中に利用できる操作を定義する。 */
import { OperationsMenu } from "@/components/common/OperationsMenu";
import { threadTitleNgSeed } from "@/functions/ng/threadTitleNgSeed";
import type { ThreadScreenProps } from "./ThreadScreen.types";
import { useThreadFavoritePicker } from "./useThreadFavoritePicker";

type Props = Pick<ThreadScreenProps, "title" | "boardUrl" | "onOpenNgSettings" | "rating" | "onRate"> & {
  visible: boolean;
  nextThreadDisabled: boolean;
  onCreateNextThread: () => void;
  onSearchNextThread: () => void;
  onSearchBoardResponses: () => void;
  onClose: () => void;
};

/** 表示中のタイトルと板を使い、スレタイNGの編集画面を開けるようにする。 */
export function ThreadActionMenu({
  visible,
  title,
  boardUrl,
  rating,
  onRate,
  onOpenNgSettings,
  nextThreadDisabled,
  onCreateNextThread,
  onSearchNextThread,
  onSearchBoardResponses,
  onClose,
}: Props) {
  const { picker, dragging } = useThreadFavoritePicker(
    rating,
    (level) => {
      onClose();
      onRate(level);
    },
    { useMenuColors: true },
  );
  return (
    <OperationsMenu
      visible={visible}
      title="スレッド操作"
      closeLabel="スレッド操作メニューを閉じる"
      onClose={onClose}
      scrollEnabled={!dragging}
      actions={[
        {
          title: "次スレを作成",
          description: "現在のスレッドからタイトルと本文を準備します",
          disabled: nextThreadDisabled,
          run: onCreateNextThread,
        },
        {
          title: "次スレを検索",
          description: "レス内のURLと板のスレッド一覧から候補を探します",
          run: onSearchNextThread,
        },
        {
          title: "スレタイをNGに設定",
          description: "タイトルを入力済みのNG設定を開きます",
          run: () => onOpenNgSettings(threadTitleNgSeed(title, boardUrl)),
        },
        {
          title: "板内レス検索",
          description: "この掲示板のスレッドを横断して検索します",
          run: onSearchBoardResponses,
        },
      ]}
    >
      {picker}
    </OperationsMenu>
  );
}
