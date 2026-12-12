/** 直前の実測幅を初期計算へ渡し、別ウィンドウ条件への流用を防ぐ。 */
type ViewportWindow = Readonly<{ width: number; height: number; scale: number; fontScale: number }>;
let measured: { window: ViewportWindow; scrollbarWidth: number; width: number } | null = null;

/** 直前の実測幅を、同じウィンドウ・文字倍率・スクロールバー幅の初期計算だけへ返す。 */
export function getCachedThreadViewportWidth(window: ViewportWindow, scrollbarWidth: number): number {
  if (!measured || measured.scrollbarWidth !== scrollbarWidth) return 0;
  for (const key of ["width", "height", "scale", "fontScale"] as const) {
    if (measured.window[key] !== window[key]) return 0;
  }
  return measured.width;
}

/** 正の実測幅を直近1件だけ保持し、未計測の0幅や不正値は採用しない。 */
export function rememberThreadViewportWidth(window: ViewportWindow, scrollbarWidth: number, width: number): void {
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(scrollbarWidth) || scrollbarWidth < 0) return;
  if (Object.values(window).some((value) => !Number.isFinite(value) || value <= 0)) return;
  measured = { window: { ...window }, scrollbarWidth, width };
}
