export type DatPreviewBoundaries = {
  newlineCount: number;
  endOffsets: number[];
};

/**
 * 受信中の先行解析を続けられるよう、後続の行数境界を1.5倍ずつ増やす。
 * @param targets 正の昇順の境界。既存要素を保ち、末尾へ追加する。
 * @param maximumResponseCount 今回のchunkで到達し得る行数の上限。
 */
export function extendDatPreviewTargets(targets: number[], maximumResponseCount: number): void {
  let lastTarget = targets.at(-1);
  if (lastTarget === undefined) return;
  while (lastTarget < maximumResponseCount) {
    lastTarget = Math.ceil(lastTarget * 1.5);
    targets.push(lastTarget);
  }
}

/** 最初の表示は初期境界までとし、以降は受信中に到達した最新の解析境界を選ぶ。 */
export function getDatPreviewTargetIndex(
  boundaries: DatPreviewBoundaries,
  nextTargetIndex: number,
  initialTargetCount: number,
): number {
  const targetCount =
    nextTargetIndex === 0 ? Math.min(boundaries.endOffsets.length, initialTargetCount) : boundaries.endOffsets.length;
  return targetCount - 1;
}

/**
 * 受信chunkを一度だけ走査し、先行表示の指定行までの絶対バイト位置を保持する。
 * @param state 同じ応答で共有する走査状態。改行数と到達済み境界を更新する。
 * @param chunk 今回受信したバイト列。
 * @param receivedByteLength 今回のchunkを含む累積バイト数。
 * @param targets 昇順の先行表示レス数。
 */
export function scanDatPreviewBoundaries(
  state: DatPreviewBoundaries,
  chunk: Uint8Array,
  receivedByteLength: number,
  targets: readonly number[],
): void {
  const start = receivedByteLength - chunk.length;
  for (let index = chunk.indexOf(0x0a); index >= 0; index = chunk.indexOf(0x0a, index + 1)) {
    state.newlineCount += 1;
    if (state.newlineCount === targets[state.endOffsets.length]) state.endOffsets.push(start + index + 1);
  }
}
