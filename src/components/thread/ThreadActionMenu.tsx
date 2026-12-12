/** スレッド閲覧中に利用できる操作を定義する。 */
import { BoardOperationsMenu } from "@/components/board/BoardOperationsMenu";

type Props = {
  visible: boolean;
  boardUrl: string;
  boardName: string;
  nextThreadDisabled: boolean;
  onCreateNextThread: () => void;
  onSearchNextThread: () => void;
  onSearchBoardResponses: () => void;
  onOpenBoardSettings: () => void;
  onOpenNgSettings: () => void;
  onOpenAliasSettings: () => void;
  onSwitchBoard: () => void;
  onClose: () => void;
};

/**
 * スレッド閲覧中の低頻度操作を、画面下部のメニューへまとめて表示する。
 * @param props 表示状態、操作可否、次スレ作成・掲示板切替・終了処理。
 * @returns スレッド操作用のモーダルメニュー。
 */
export function ThreadActionMenu({
  visible,
  boardUrl,
  boardName,
  nextThreadDisabled,
  onCreateNextThread,
  onSearchNextThread,
  onSearchBoardResponses,
  onOpenBoardSettings,
  onOpenNgSettings,
  onOpenAliasSettings,
  onSwitchBoard,
  onClose,
}: Props) {
  return (
    <BoardOperationsMenu
      visible={visible}
      title="スレッド操作"
      closeLabel="スレッド操作メニューを閉じる"
      board={{ name: boardName, url: boardUrl }}
      leadingActions={[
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
      ]}
      trailingActions={[
        {
          title: "板内レス検索",
          description: "この掲示板のスレッドを横断して検索します",
          run: onSearchBoardResponses,
        },
        { title: "掲示板を切り替える", description: "別の掲示板を選択します", run: onSwitchBoard },
      ]}
      onOpenBoardSettings={onOpenBoardSettings}
      onOpenNgSettings={onOpenNgSettings}
      onOpenAliasSettings={onOpenAliasSettings}
      onClose={onClose}
    />
  );
}
