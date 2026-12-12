import { useCallback, useEffect, useRef, useState } from "react";

const SCROLL_PREPARATION_IDLE_MS = 120;

/**
 * 連続する配置付き移動では可視本文を優先し、最後の命令から120ms後に画面外の準備を再開する。
 * 命令自体や可視セルの配置は遅らせず、新しい命令は同じrenderから再び先読みを保留する。
 * @param sequence nativeへ渡す移動命令の世代。
 * @param active 配置と移動を同時commitする連続操作中か。
 * @returns 画面外の新規セル生成を保留するか。
 */
export function useScrollPreparationIdle(sequence: number, active: boolean) {
  const [idleSequence, setIdleSequence] = useState(sequence);
  const pending = useRef({
    sequence,
    deadline: 0,
    timer: null as ReturnType<typeof setTimeout> | null,
  });

  /** 操作が続く間は、ひとつのタイマーで直近の命令からの経過時間を確認する。 */
  const waitForIdle = useCallback(function waitForIdle(delay: number) {
    pending.current.timer = setTimeout(() => {
      const command = pending.current;
      command.timer = null;
      const remaining = command.deadline - performance.now();
      if (remaining > 0) waitForIdle(remaining);
      else setIdleSequence(command.sequence);
    }, delay);
  }, []);

  useEffect(() => {
    if (!active) return;
    const command = pending.current;
    command.sequence = sequence;
    command.deadline = performance.now() + SCROLL_PREPARATION_IDLE_MS;
    if (command.timer === null) waitForIdle(SCROLL_PREPARATION_IDLE_MS);
  }, [active, sequence, waitForIdle]);

  useEffect(() => {
    if (!active) return;
    return () => {
      const command = pending.current;
      if (command.timer !== null) clearTimeout(command.timer);
      command.timer = null;
    };
  }, [active]);

  return active && idleSequence !== sequence;
}
