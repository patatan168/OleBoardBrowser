/** 本文・選択範囲と、返信と次スレ作成を切り替えた際の下書きを管理する。 */
import { type SetStateAction, useCallback, useEffect, useRef, useState } from "react";

import { usePostBodyAutosave } from "./usePostBodyAutosave";

export type PostMessageInsertion = { id: number; text: string };
export type PostThreadDraft = { id: number; subject: string; message: string };

type DraftSelection = { start: number; end: number };

type DraftOptions = {
  boardUrl: string | null;
  visible: boolean;
  messageInsertion?: PostMessageInsertion | null;
  initialThreadDraft?: PostThreadDraft | null;
  onDraftModeChange: () => void;
};

/**
 * フォームが開いている間に、引用・次スレ下書きの各要求を一度だけ適用する。
 * @param options 表示状態、挿入要求、次スレ下書き、投稿結果のリセット通知先。
 * @returns 入力値、選択範囲と、本文を編集する関数。
 */
export function usePostComposerDraft({
  visible,
  boardUrl,
  messageInsertion,
  initialThreadDraft,
  onDraftModeChange,
}: DraftOptions) {
  const [subject, setSubject] = useState("");
  const [messageDraft, setMessageDraft] = useState<{
    text: string;
    selection?: DraftSelection;
  }>({ text: "" });
  const message = messageDraft.text;
  // ユーザー操作のカーソルは入力欄に任せ、挿入で移動させるときだけ selection を指定する。
  const nativeSelection = useRef<DraftSelection | undefined>(undefined);
  /**
   * 本文を変更し、変更前の選択範囲をリセットする。
   * @param next 新しい本文、または最新の本文から次の値を計算する関数。
   */
  const setMessage = useCallback((next: SetStateAction<string>) => {
    nativeSelection.current = undefined;
    setMessageDraft((current) => ({ text: typeof next === "function" ? next(current.text) : next }));
  }, []);
  const { active: autosave, ready } = usePostBodyAutosave(
    visible ? boardUrl : null,
    message,
    setMessage,
    !!initialThreadDraft,
  );
  const appliedMessageInsertionRef = useRef<number | null>(null);
  const appliedThreadDraftRef = useRef<number | null>(null);
  const threadDraftModeRef = useRef(false);
  const preservedReplyDraftRef = useRef({ subject: "", message: "" });

  /**
   * 引用または貼り付けテキストを最新の本文末尾に追加する。
   * @param text 追加する本文。
   */
  const appendText = useCallback(
    (text: string) => {
      setMessage((current) => `${current}${current && !current.endsWith("\n") ? "\n" : ""}${text}`);
    },
    [setMessage],
  );

  useEffect(() => {
    if (!ready || !visible || !messageInsertion || appliedMessageInsertionRef.current === messageInsertion.id) return;
    appliedMessageInsertionRef.current = messageInsertion.id;
    appendText(messageInsertion.text);
  }, [messageInsertion, visible, appendText, ready]);

  useEffect(() => {
    if (!visible) return;
    if (initialThreadDraft) {
      if (appliedThreadDraftRef.current === initialThreadDraft.id) return;
      if (!threadDraftModeRef.current) preservedReplyDraftRef.current = { subject, message };
      threadDraftModeRef.current = true;
      appliedThreadDraftRef.current = initialThreadDraft.id;
      setSubject(initialThreadDraft.subject);
      setMessage(initialThreadDraft.message);
      onDraftModeChange();
      return;
    }
    if (!threadDraftModeRef.current) return;
    threadDraftModeRef.current = false;
    setSubject(preservedReplyDraftRef.current.subject);
    setMessage(preservedReplyDraftRef.current.message);
    onDraftModeChange();
  }, [initialThreadDraft, message, subject, visible, setMessage, onDraftModeChange]);

  /**
   * 最新の選択範囲をメモや添付URLで置き換え、残る本文との間を改行で区切る。
   * @param blocks 指定順に改行でつなぐ挿入テキスト。
   */
  const insertTextBlocks = useCallback((blocks: readonly string[]) => {
    const text = blocks.join("\n");
    if (!text) return;
    const lastSelection = nativeSelection.current;
    nativeSelection.current = undefined;
    setMessageDraft((current) => {
      const selection = lastSelection ?? current.selection;
      const start = Math.max(0, Math.min(selection?.start ?? current.text.length, current.text.length));
      const end = Math.max(start, Math.min(selection?.end ?? start, current.text.length));
      const before = current.text.slice(0, start);
      const after = current.text.slice(end);
      const separatorBefore = before && !before.endsWith("\n") && !text.startsWith("\n") ? "\n" : "";
      const separatorAfter = after && !after.startsWith("\n") && !text.endsWith("\n") ? "\n" : "";
      const inserted = `${before}${separatorBefore}${text}`;
      return {
        text: `${inserted}${separatorAfter}${after}`,
        selection: { start: inserted.length, end: inserted.length },
      };
    });
  }, []);

  /**
   * 次の本文挿入に備え、入力欄で選択された位置を保持する。
   * @param selection 最新の選択範囲。位置はUTF-16コード単位。
   */
  const setSelection = useCallback((selection: DraftSelection) => {
    nativeSelection.current = selection;
    // 挿入直後だけ制御を解除する。通常の選択変更ではフォームの状態を変更しない。
    setMessageDraft((current) => (current.selection ? { text: current.text } : current));
  }, []);

  return {
    autosave,
    subject,
    setSubject,
    message,
    selection: messageDraft.selection,
    setMessage,
    setSelection,
    appendText,
    insertTextBlocks,
  };
}
