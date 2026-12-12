/** レス操作の対象とポップアップ履歴の同一性を定義する。 */
import type { TreeResponse } from "@/functions/thread/createResponseTree";
import type { ResponseIdentityKind } from "@/functions/thread/responseIdentity";

/** 引用ツリーか、識別子で絞り込んだレス一覧の表示状態。 */
export type PopupState =
  | {
      type: "tree";
      targets: readonly number[];
      title?: string;
      sourceResponseNumber?: number;
      initialScrollToEnd?: boolean;
    }
  | {
      type: "identity";
      sourceResponseNumber?: number;
      identityKind: ResponseIdentityKind;
      key: string;
      value: string;
    };

export type ResponseActionTarget = Pick<
  TreeResponse,
  "index" | "name" | "donguri" | "wacchoi" | "date" | "id" | "secondaryId" | "hash" | "body"
>;
export type LinkActionTarget = { url: string; responseNumber: number };

/**
 * 履歴の末尾と次に開くポップアップが同じ表示対象か判定する。
 * @param left 現在の履歴の末尾。履歴が空なら undefined。
 * @param right 次に開くポップアップ。
 * @returns 識別子と起点、または順序込みのツリー対象と表示条件が一致すれば true。
 */
export function arePopupStatesEqual(left: PopupState | undefined, right: PopupState) {
  if (!left || left.type !== right.type) return false;
  if (left.type === "identity" && right.type === "identity") {
    return (
      left.identityKind === right.identityKind &&
      left.key === right.key &&
      left.sourceResponseNumber === right.sourceResponseNumber
    );
  }
  if (left.type !== "tree" || right.type !== "tree") return false;
  return (
    left.sourceResponseNumber === right.sourceResponseNumber &&
    left.title === right.title &&
    left.initialScrollToEnd === right.initialScrollToEnd &&
    left.targets.length === right.targets.length &&
    left.targets.every((target, index) => target === right.targets[index])
  );
}

/** 履歴の最古項目を破棄するまで保持するポップアップ数。 */
export const MAX_POPUP_HISTORY = 32;
