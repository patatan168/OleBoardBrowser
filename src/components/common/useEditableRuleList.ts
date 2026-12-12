/** NGと名前付けのルール一覧で、編集対象と保存結果の扱いを揃える。 */
import { useState } from "react";

type Rule = { id: string; enabled: boolean };

/**
 * 一覧の変更を、画面に表示された保存元とともに永続化する。
 * @param rules 現在表示しているルール一覧。
 * @param onSave 次の一覧と編集元を照合して保存する処理。
 * @param label 保存・削除の通知に使うルール名。
 * @param resetDraft 編集中のルールを削除したときに入力を消す処理。
 */
export function useEditableRuleList<T extends Rule>(
  rules: readonly T[],
  onSave: (rules: T[], expected: readonly T[]) => Promise<void>,
  label: string,
  resetDraft: () => void,
) {
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /** 表示中のルール1件を有効・無効に切り替える。 */
  const toggleRule = async (ruleId: string) => {
    setSaving(true);
    try {
      await onSave(
        rules.map((rule) => (rule.id === ruleId ? { ...rule, enabled: !rule.enabled } : rule)),
        rules,
      );
      setMessage(null);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : `${label}を保存できませんでした`);
    } finally {
      setSaving(false);
    }
  };

  /** 削除の保存に成功した場合だけ、削除対象の編集を終了する。 */
  const deleteRule = async (ruleId: string) => {
    setSaving(true);
    try {
      await onSave(
        rules.filter((rule) => rule.id !== ruleId),
        rules,
      );
      if (editingRuleId === ruleId) {
        setEditingRuleId(null);
        resetDraft();
      }
      setMessage(`${label}を削除しました`);
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : `${label}を削除できませんでした`);
    } finally {
      setSaving(false);
    }
  };

  return { editingRuleId, setEditingRuleId, message, setMessage, saving, setSaving, toggleRule, deleteRule };
}
