/** 履歴のタイトル編集を、閉じている・編集中・保存中の3状態で管理する。 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { HistoryOperationScope } from "./historyOperationScope";

type Editor<T> = { phase: "closed" } | { phase: "editing" | "saving"; entry: T; draft: string };
type Options<T> = {
  visible: boolean;
  entries: readonly T[];
  getKey: (entry: T) => string;
  scope: HistoryOperationScope;
  save: (key: string, title: string) => Promise<T[]>;
  onSaved: (entries: T[]) => void;
  onSuccess: (title: string) => void;
  onError: () => void;
};
/** 保存失敗時は入力を保持し、閉じた画面や消えた対象へ完了結果を適用しない。 */
export function useHistoryTitleEditor<T>({
  visible,
  entries,
  getKey,
  scope,
  save,
  onSaved,
  onSuccess,
  onError,
}: Options<T>) {
  const [editor, setEditor] = useState<Editor<T>>({ phase: "closed" });
  const current = useRef(editor);
  current.current = editor;
  const update = useCallback((next: Editor<T>) => {
    current.current = next;
    setEditor(next);
  }, []);
  const reset = useCallback(() => {
    scope.invalidate("title");
    update({ phase: "closed" });
  }, [scope, update]);
  const targetKey = editor.phase === "closed" ? null : getKey(editor.entry);
  const exists = targetKey === null || entries.some((entry) => getKey(entry) === targetKey);
  useEffect(() => {
    if (!visible || !exists) reset();
  }, [visible, exists, reset]);
  const openTitleEditor = useCallback(
    (entry: T, draft: string) => {
      if (current.current.phase === "saving") return;
      update({ phase: "editing", entry, draft });
    },
    [update],
  );
  const setTitleDraft = useCallback(
    (draft: string) => {
      const value = current.current;
      if (value.phase === "editing") update({ ...value, draft });
    },
    [update],
  );
  const closeTitleEditor = useCallback(() => {
    if (current.current.phase !== "saving") reset();
  }, [reset]);
  const saveTitle = useCallback(async () => {
    const value = current.current;
    if (value.phase !== "editing") return;
    if (!entries.some((entry) => getKey(entry) === getKey(value.entry))) {
      reset();
      return;
    }
    const operation = scope.begin("title");
    if (!operation) return;
    update({ ...value, phase: "saving" });
    try {
      const next = await save(getKey(value.entry), value.draft);
      if (!operation.isCurrent()) return;
      onSaved(next);
      update({ phase: "closed" });
      if (next.some((entry) => getKey(entry) === getKey(value.entry))) onSuccess(value.draft);
      else onError();
    } catch {
      if (operation.isCurrent()) {
        update({ ...value, phase: "editing" });
        onError();
      }
    } finally {
      operation.finish();
    }
  }, [entries, getKey, onError, onSaved, onSuccess, reset, save, scope, update]);
  return {
    titleEditEntry: editor.phase === "closed" ? null : editor.entry,
    titleDraft: editor.phase === "closed" ? "" : editor.draft,
    savingTitle: editor.phase === "saving",
    openTitleEditor,
    closeTitleEditor,
    setTitleDraft,
    saveTitle,
  };
}
