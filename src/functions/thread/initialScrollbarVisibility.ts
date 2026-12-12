type InitialScrollbarVisibilityInput = {
  initialCacheAbsent?: boolean;
  initialThreadLoadResolved: boolean;
  restoreCompleted: boolean;
};

/**
 * 初回DAT取得と表示位置復元の完了順序を問わず、つまみを表示できるか返す。
 *
 * @param input 初回キャッシュ有無、DAT取得完了、表示位置復元完了の状態。
 * @returns キャッシュ表示、または未キャッシュDATの全件確定後に位置復元まで完了していればtrue。
 */
export function shouldRevealInitialScrollbar(input: InitialScrollbarVisibilityInput) {
  if (!input.restoreCompleted) return false;
  return input.initialCacheAbsent !== true || input.initialThreadLoadResolved;
}
