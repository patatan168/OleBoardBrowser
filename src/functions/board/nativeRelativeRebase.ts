/** 同じReact commitに入る相対補正をまとめ、まだnativeへ渡していない差分を失わない。 */
type Rebase = { sequence: number; offset: number; relative: boolean };

/**
 * 反映済みの補正を再加算せず、同じcommit内の差分だけ合算する。
 * @param current 最新のReact側命令。
 * @param committedSequence 最後にcommitへ渡した命令の世代。
 * @param delta 新しく必要な相対補正。
 * @returns 次の相対命令。絶対移動・取消の古い位置は加算しない。
 */
export function createNativeRelativeRebase(current: Rebase, committedSequence: number, delta: number): Rebase {
  const pending = current.relative && current.sequence > committedSequence ? current.offset : 0;
  return { sequence: current.sequence + 1, offset: pending + delta, relative: true };
}
