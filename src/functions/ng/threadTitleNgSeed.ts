/** スレッド一覧と閲覧画面から同じ初期値でスレタイNGを開く。 */
import type { NgRuleSeed } from "./ngRules";

/** 板とタイトルを設定し、保存前に対象や一致条件を編集できるようにする。 */
export function threadTitleNgSeed(title: string, boardUrl?: string): NgRuleSeed {
  return {
    index: 0,
    name: "",
    wacchoi: "",
    id: "",
    secondaryId: "",
    body: "",
    boardUrl,
    preferredField: "title",
    preferredPattern: title,
    sourceLabel: `スレッド「${title}」`,
  };
}
