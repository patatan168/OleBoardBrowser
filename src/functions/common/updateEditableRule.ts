/** 設定画面のルール編集で作成情報と有効状態を引き継ぐ。 */
type EditableRule = { id: string; enabled: boolean; createdAt: number };

/** 新規ルールを末尾へ追加し、既存ルールの編集では一覧の位置と管理情報を保つ。 */
export function updateEditableRule<T extends EditableRule>(rules: readonly T[], next: T, editingRuleId: string | null) {
  if (!editingRuleId) return [...rules, next];
  return rules.map((rule) =>
    rule.id === editingRuleId ? { ...next, id: rule.id, enabled: rule.enabled, createdAt: rule.createdAt } : rule,
  );
}
