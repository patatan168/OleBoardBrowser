import { useLayoutEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { loadBoardPostDraft, saveBoardPostDraft } from "@/functions/post/boardPostDraft";

/** 連続入力は200msごとにまとめ、閉じるときや送信時には最新の本文をすぐ保存する。 */
function createAutosave(boardUrl: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: string | undefined;

  /** 予約中の書き込みを置き換え、送信前には完了を待てるようにする。 */
  function save(text: string) {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
    return saveBoardPostDraft(boardUrl, text).catch(() => undefined);
  }

  /** 保存待ちの入力がある場合だけ書き込む。 */
  function flush() {
    if (pending !== undefined) void save(pending);
  }

  return {
    save,
    flush,
    edited: false,
    text: "",
    /** 復元による変更は保存せず、利用者が編集した後の遅い復元を無効にする。 */
    edit(text: string) {
      if (text === this.text) return;
      this.edited = true;
      this.text = text;
      pending = text;
      timer ??= setTimeout(flush, 200);
    },
  };
}

/** 表示する板の下書きを復元し、画面を閉じるときと背面移行時に保存する。 */
export function usePostBodyAutosave(
  boardUrl: string | null,
  message: string,
  setMessage: (text: string) => void,
  hasThreadTemplate: boolean,
) {
  const active = useRef<ReturnType<typeof createAutosave> | null>(null);
  const [loadedBoard, setLoadedBoard] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!boardUrl) {
      setLoadedBoard(null);
      return;
    }
    const saver = createAutosave(boardUrl);
    active.current = saver;
    setMessage("");
    if (hasThreadTemplate) {
      setLoadedBoard(boardUrl);
    } else {
      setLoadedBoard(null);
      void loadBoardPostDraft(boardUrl)
        .catch(() => "")
        .then((body) => {
          if (active.current !== saver) return;
          if (!saver.edited) {
            saver.text = body;
            setMessage(body);
          }
          setLoadedBoard(boardUrl);
        });
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") saver.flush();
    });
    return () => {
      subscription.remove();
      saver.flush();
      active.current = null;
    };
  }, [boardUrl, hasThreadTemplate, setMessage]);

  useLayoutEffect(() => {
    active.current?.edit(message);
  }, [message]);

  return { active, ready: !boardUrl || loadedBoard === boardUrl };
}
