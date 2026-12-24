/** スレッド一覧で利用できる板操作を定義する。 */

import { useState } from "react";
import { OperationsMenu } from "@/components/common/OperationsMenu";
import type { Board } from "@/functions/board/fetchBoards";
import { BoardLocalRuleModal } from "./BoardLocalRuleModal";

type Props = {
  visible: boolean;
  board: Board | null;
  onSearchBoardResponses: () => void;
  onOpenBoardSettings: () => void;
  onOpenNgSettings: () => void;
  onOpenAliasSettings: () => void;
  listViewSwitchLabel: "現在の板" | "閲覧履歴";
  onSwitchListView: () => void;
  onClose: () => void;
};

/**
 * スレッド一覧上部の低頻度な板操作を、画面下部のメニューへまとめて表示する。
 * @param props 表示状態、板内レス検索、終了処理。
 * @returns 板操作用のモーダルメニュー。
 */
export function BoardScreenActionMenu({
  visible,
  board,
  onSearchBoardResponses,
  onOpenBoardSettings,
  onOpenNgSettings,
  onOpenAliasSettings,
  listViewSwitchLabel,
  onSwitchListView,
  onClose,
}: Props) {
  const [localRuleBoard, setLocalRuleBoard] = useState<Board | null>(null);
  return (
    <>
      <OperationsMenu
        visible={visible}
        title="掲示板操作"
        closeLabel="板操作メニューを閉じる"
        onClose={onClose}
        actions={[
          {
            title: listViewSwitchLabel,
            description:
              listViewSwitchLabel === "閲覧履歴"
                ? "閲覧したスレッドの一覧へ切り替えます"
                : "現在の板のスレッド一覧へ戻ります",
            run: onSwitchListView,
          },
          { title: "板内レス検索", description: "本文・名前・ID・ワッチョイを横断します", run: onSearchBoardResponses },
          {
            title: "この板のローカルルール",
            description: "掲示板が公開しているルールを確認します",
            run: board ? () => setLocalRuleBoard(board) : undefined,
          },
          {
            title: "板別設定",
            description: "この掲示板の名前・メール・検索候補を設定します",
            run: onOpenBoardSettings,
          },
          { title: "NG設定", description: "この掲示板を対象にNGルールを設定します", run: onOpenNgSettings },
          { title: "名付け設定", description: "この掲示板の名前付けルールを設定します", run: onOpenAliasSettings },
        ]}
      />
      <BoardLocalRuleModal board={localRuleBoard} onClose={() => setLocalRuleBoard(null)} />
    </>
  );
}
