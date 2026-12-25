const START_FRAME_MS = 1000 / 60;
const STANDARD_SPEED = 120;

/** フレーム間隔と物理ピクセルの端数を保持し、次のスクロール距離を算出する。 */
export function createAutoScrollMotion(android: boolean, density: number) {
  let previousTime: number | null = null;
  let pendingPixels = 0;
  let interval = 0;
  let frameDuration = 0;

  /** 停止中やネイティブ制御中の経過時間を次の移動に含めない。 */
  function reset() {
    previousTime = null;
    pendingPixels = interval = frameDuration = 0;
  }

  /** 描画時刻と毎秒の速度から今回進める距離をdpで返す。 */
  function advance(time: number, speed: number) {
    // 高密度画面では1dp未満でも進める。丸め誤差を次のフレームへ持ち越し、平均速度を保つ。
    let pixels = 0;
    if (previousTime !== null) {
      const elapsed = Math.max(0, Math.min(time - previousTime, 50));
      if (android && interval > 0) {
        // 長短が交互に続く揺れを2段の指数移動平均で抑える。
        interval += (elapsed - interval) / 3;
        frameDuration += (interval - frameDuration) / 3;
      } else if (android && frameDuration === 0 && elapsed > START_FRAME_MS * 1.5) {
        // 初回の遅れは1フレーム分だけ進め、平滑化の初期値には次の実測を使う。
        frameDuration = START_FRAME_MS;
      } else {
        interval = frameDuration = elapsed;
      }
      const step = (frameDuration * speed * density) / 1000;
      pendingPixels += step;
      // 端数が半ピクセル付近を往復しても、移動幅が1pxずつ増減しないようにする。
      const nearest = Math.round(step);
      pixels =
        android && speed > STANDARD_SPEED && nearest >= 2 && Math.abs(pendingPixels - nearest) < 0.75
          ? nearest
          : Math.round(pendingPixels);
    }
    previousTime = time;
    if (pixels <= 0) return 0;
    pendingPixels -= pixels;
    return pixels / density;
  }

  return { reset, advance };
}
