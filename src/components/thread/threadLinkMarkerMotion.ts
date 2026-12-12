/** 描画中の座標を起点に、継続するリンクマーカーの移動を組み立てる。 */

/** 同じレスの識別子、一覧内の位置とトラック内の描画座標。 */
export type ThreadLinkMarkerPoint = { responseKey: string; position: number; y: number };

/** リンクマーカーの直径と、補間を始める最小の移動距離。 */
export const THREAD_LINK_MARKER_DIAMETER = 3;

/**
 * 更新前後にある丸印だけを補間し、途中結果による追加後も既存の移動を続ける。
 * @param previousPoints 前回確定した丸印の到達座標。
 * @param previousOrigins 移動中なら前回の開始座標。
 * @param progress 前回の移動の進み具合。
 * @param nextPoints 今回確定した丸印の到達座標。
 * @param animate 更新による位置変更を補間する場合はtrue。
 * @returns 次の開始座標と、レスの並びが変わって補間を始め直すかどうか。
 */
export function resolveThreadLinkMarkerMotion(
  previousPoints: readonly ThreadLinkMarkerPoint[],
  previousOrigins: readonly number[] | null,
  progress: number,
  nextPoints: readonly ThreadLinkMarkerPoint[],
  animate: boolean,
): { origins: number[] | null; restart: boolean } {
  "worklet";
  const moving = progress < 1 && previousOrigins !== null;
  if ((!animate && !moving) || previousPoints.length === 0 || nextPoints.length === 0) {
    return { origins: null, restart: false };
  }

  const previousIndexes = new Map<string, number>();
  for (let index = 0; index < previousPoints.length; index += 1) {
    previousIndexes.set(previousPoints[index].responseKey, index);
  }
  let restart = false;
  const matchedIndexes = nextPoints.map(({ responseKey, position, y }) => {
    const previousIndex = previousIndexes.get(responseKey);
    if (previousIndex === undefined) return undefined;
    const previous = previousPoints[previousIndex];
    const stillMoving = moving && previousOrigins[previousIndex] !== previous.y;
    const beginsMoving =
      animate && previous.position !== position && Math.abs(previous.y - y) >= THREAD_LINK_MARKER_DIAMETER;
    restart ||= beginsMoving;
    // つまみ高だけの変化で、新着の丸印を移動中のレイヤーへ移さない。
    return stillMoving || beginsMoving ? previousIndex : undefined;
  });
  const origins = nextPoints.map(({ y }, index) => {
    const previousIndex = matchedIndexes[index];
    if (previousIndex === undefined) return y;
    const previousY = previousPoints[previousIndex].y;
    const start = moving ? previousOrigins[previousIndex] : previousY;
    if (restart) return start + (previousY - start) * progress;
    if (start === previousY) return y;
    // 到達点だけが変わったら、今の描画座標と進捗を保てる開始座標を逆算する。
    return start + ((previousY - y) * progress) / (1 - progress);
  });
  return { origins: origins.some((y, index) => y !== nextPoints[index].y) ? origins : null, restart };
}
