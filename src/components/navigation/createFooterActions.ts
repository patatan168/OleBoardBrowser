/** 各画面のフッター操作に、保存した順序と幅を適用する。 */
import type { FooterActionWeights } from "@/functions/settings/interactionSettings";
import type { FooterMenuAction } from "./FooterMenu";

export type FooterActionContent = Omit<FooterMenuAction, "key" | "weight">;

/**
 * 設定された順序で表示可能な操作だけを組み立てる。
 * @param order フッター操作の表示順。
 * @param weights 操作ごとの幅の比率。未指定の操作は1。
 * @param resolve 画面の状態から操作内容を返す関数。非表示の場合はundefined。
 * @returns フッターに渡す操作。
 */
export function createFooterActions<Action extends string>(
  order: readonly Action[],
  weights: FooterActionWeights<Action>,
  resolve: (action: Action) => FooterActionContent | undefined,
): FooterMenuAction[] {
  const actions: FooterMenuAction[] = [];
  for (const key of order) {
    const content = resolve(key);
    if (content) actions.push({ ...content, key, weight: weights[key] ?? 1 });
  }
  return actions;
}
