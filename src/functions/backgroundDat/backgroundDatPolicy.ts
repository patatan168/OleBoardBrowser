/** 背景取得と一覧表示で共通の、板別タイトル条件を準備・照合する。 */
import { getBoardUrlKey } from "../board/boardDisplay.ts";

export const BACKGROUND_DAT_INTERVAL_OPTIONS = [15, 30, 60, 120, 180, 240, 360, 720, 1_440] as const;

export type BackgroundDatTitleRule = {
  pattern: string;
  regex: boolean;
};

export type BackgroundDatBoardSetting = {
  boardUrl: string;
  boardName: string;
  titleRules: BackgroundDatTitleRule[];
};

export type BackgroundDatSettings = {
  enabled: boolean;
  intervalMinutes: number;
  boards: BackgroundDatBoardSetting[];
};

/** 有効な設定から指定した板のスレタイ条件を取得する。 */
export function getEnabledBackgroundDatTitleRules(
  settings: BackgroundDatSettings,
  boardUrl: string,
): readonly BackgroundDatTitleRule[] {
  if (!settings.enabled) return [];
  const boardKey = getBoardUrlKey(boardUrl);
  return settings.boards.find((board) => getBoardUrlKey(board.boardUrl) === boardKey)?.titleRules ?? [];
}

/**
 * 条件の小文字化と正規表現の準備を一度だけ行い、板内の全タイトルへ再利用する。
 * @param rules OR条件。壊れた正規表現は一致しない条件として扱う。
 * @returns タイトルがいずれかの条件に一致すればtrue。条件が空ならfalse。
 */
export function createBackgroundDatTitleMatcher(rules: readonly BackgroundDatTitleRule[]) {
  const patterns: (string | RegExp)[] = [];
  for (const rule of rules) {
    if (!rule.regex) {
      patterns.push(rule.pattern.toLocaleLowerCase());
      continue;
    }
    try {
      patterns.push(new RegExp(rule.pattern, "iu"));
    } catch {
      // 保存済みの不正な式があっても、残りの条件は使う。
    }
  }
  return (title: string): boolean => {
    let normalizedTitle: string | undefined;
    for (const pattern of patterns) {
      if (typeof pattern === "string") {
        normalizedTitle ??= title.toLocaleLowerCase();
        if (normalizedTitle.includes(pattern)) return true;
      } else if (pattern.test(title)) return true;
    }
    return false;
  };
}

/** 単一タイトルを判定する。一覧の照合にはcreateBackgroundDatTitleMatcherを共有する。 */
export function matchesBackgroundDatTitle(title: string, rules: readonly BackgroundDatTitleRule[]): boolean {
  return createBackgroundDatTitleMatcher(rules)(title);
}
