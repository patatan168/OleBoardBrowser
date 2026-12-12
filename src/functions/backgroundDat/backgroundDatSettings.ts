/** バックグラウンドDAT取得の設定形式と端末への保存を管理する。 */
import { getBoardFallbackName } from "@/functions/board/boardDisplay";
import { getSearchRegexError } from "@/functions/common/searchQuery";
import { createStoredObjectSettings } from "../common/storedObjectSettings.ts";
import {
  BACKGROUND_DAT_INTERVAL_OPTIONS,
  type BackgroundDatBoardSetting,
  type BackgroundDatSettings,
  type BackgroundDatTitleRule,
} from "./backgroundDatPolicy";

export {
  BACKGROUND_DAT_INTERVAL_OPTIONS,
  type BackgroundDatBoardSetting,
  type BackgroundDatSettings,
  type BackgroundDatTitleRule,
} from "./backgroundDatPolicy";

const MAX_BOARDS = 100;
const MAX_RULES_PER_BOARD = 30;

export const DEFAULT_BACKGROUND_DAT_SETTINGS: BackgroundDatSettings = {
  enabled: false,
  intervalMinutes: 60,
  boards: [],
};

function normalizeBoardUrl(boardUrl: string) {
  const parsed = new URL(boardUrl.trim());
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("板URLが不正です");
  parsed.hash = "";
  parsed.search = "";
  parsed.pathname = `/${parsed.pathname.split("/").filter(Boolean).join("/")}/`;
  return parsed.toString();
}

function normalizeTitleRule(value: unknown): BackgroundDatTitleRule | null {
  if (!value || typeof value !== "object") return null;
  const rule = value as Partial<BackgroundDatTitleRule>;
  const pattern = typeof rule.pattern === "string" ? rule.pattern.trim() : "";
  if (!pattern || pattern.length > 500 || typeof rule.regex !== "boolean") return null;
  if (rule.regex && getSearchRegexError(pattern)) return null;
  return { pattern, regex: rule.regex };
}

/** 保存値を安全なバックグラウンドDAT取得設定へ変換する。 */
export function normalizeBackgroundDatSettings(value: unknown): BackgroundDatSettings {
  if (!value || typeof value !== "object") return DEFAULT_BACKGROUND_DAT_SETTINGS;
  const settings = value as Partial<BackgroundDatSettings>;
  const intervalMinutes = BACKGROUND_DAT_INTERVAL_OPTIONS.includes(
    settings.intervalMinutes as (typeof BACKGROUND_DAT_INTERVAL_OPTIONS)[number],
  )
    ? (settings.intervalMinutes as number)
    : DEFAULT_BACKGROUND_DAT_SETTINGS.intervalMinutes;
  const boardsByUrl = new Map<string, BackgroundDatBoardSetting>();
  if (Array.isArray(settings.boards)) {
    for (const value of settings.boards.slice(0, MAX_BOARDS)) {
      if (!value || typeof value !== "object") continue;
      const board = value as Partial<BackgroundDatBoardSetting>;
      if (typeof board.boardUrl !== "string") continue;
      try {
        const boardUrl = normalizeBoardUrl(board.boardUrl);
        const titleRules = Array.isArray(board.titleRules)
          ? board.titleRules
              .slice(0, MAX_RULES_PER_BOARD)
              .map(normalizeTitleRule)
              .filter((rule): rule is BackgroundDatTitleRule => rule !== null)
          : [];
        if (titleRules.length === 0) continue;
        boardsByUrl.set(boardUrl, {
          boardUrl,
          boardName:
            typeof board.boardName === "string" && board.boardName.trim()
              ? board.boardName.trim()
              : getBoardFallbackName(boardUrl),
          titleRules: [...new Map(titleRules.map((rule) => [`${rule.regex}:${rule.pattern}`, rule])).values()],
        });
      } catch {
        // 不正な板URLだけを除外し、残りの設定は利用する。
      }
    }
  }
  return {
    enabled: settings.enabled === true,
    intervalMinutes,
    boards: [...boardsByUrl.values()],
  };
}

/** バックグラウンドDAT取得設定を読み込み、編集元を照合して保存する。 */
export const { load: loadBackgroundDatSettings, save: saveBackgroundDatSettings } = createStoredObjectSettings({
  key: "background-dat-settings-v1",
  label: "バックグラウンド取得設定",
  normalize: normalizeBackgroundDatSettings,
});
