/** 板ごとの比較元。nullは未取得で、空配列の取得成功とは区別する。 */
export type BoardThreadBaseline = { boardUrl: string; threads: readonly { key: string }[] };

export type BoardUpdateSoundSettings = {
  enabled: boolean;
  customSound: { id: string; name: string } | null;
};

export const DEFAULT_BOARD_UPDATE_SOUND_SETTINGS: BoardUpdateSoundSettings = { enabled: false, customSound: null };
export const MAX_BOARD_SOUND_BYTES = 50 * 1024 * 1024;

/** 保存ファイル名だけを許容し、ディレクトリ外を参照できないようにする。 */
export function isBoardSoundId(value: unknown): value is string {
  return typeof value === "string" && /^sound-[a-z0-9]+-[a-z0-9]+\.[a-z0-9]{1,8}$/u.test(value);
}

/** 不正な保存値を無効化し、未設定時は通知音をオフにする。 */
export function normalizeBoardUpdateSoundSettings(value: unknown): BoardUpdateSoundSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_BOARD_UPDATE_SOUND_SETTINGS };
  const stored = value as Partial<BoardUpdateSoundSettings>;
  const custom = stored.customSound;
  return {
    enabled: stored.enabled === true,
    customSound:
      custom && isBoardSoundId(custom.id) && typeof custom.name === "string"
        ? { id: custom.id, name: custom.name.slice(0, 200) }
        : null,
  };
}

/** 同じ板の取得済み一覧に存在しなかったスレッドIDがある場合だけ、新着と判定する。 */
export function hasNewBoardThreads(
  previous: BoardThreadBaseline | null,
  boardUrl: string,
  next: readonly { key: string }[],
): boolean {
  if (!previous || previous.boardUrl.replace(/\/+$/u, "") !== boardUrl.replace(/\/+$/u, "")) return false;
  const keys = new Set(previous.threads.map((thread) => thread.key));
  return next.some((thread) => !keys.has(thread.key));
}
