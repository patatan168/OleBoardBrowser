/** 操作とレス表示の設定を正規化し、端末へ保存する。 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  DEFAULT_HISTORY_SWIPE_DISTANCE,
  DEFAULT_HISTORY_SWIPE_MAPPING,
  HISTORY_SWIPE_DISTANCE_STEP,
  type HistorySwipeMapping,
  MAX_HISTORY_SWIPE_DISTANCE,
  MIN_HISTORY_SWIPE_DISTANCE,
  normalizeHistorySwipeMapping,
} from "@/functions/settings/historySwipe";
import {
  DEFAULT_RESPONSE_ACTION_FLICK_MAPPING,
  normalizeResponseActionFlickMapping,
  type ResponseActionFlickMapping,
} from "@/functions/thread/responseActionFlick";
import {
  DEFAULT_ANCHOR_TARGET_LIMIT,
  MAX_ANCHOR_TARGETS,
  MIN_ANCHOR_TARGET_LIMIT,
} from "@/functions/thread/responseAnchor";
import {
  DEFAULT_THREAD_ACTION_LONG_PRESS_DELAY_MS,
  MAX_THREAD_ACTION_LONG_PRESS_DELAY_MS,
  MIN_THREAD_ACTION_LONG_PRESS_DELAY_MS,
  THREAD_ACTION_LONG_PRESS_DELAY_STEP_MS,
} from "@/functions/thread/threadInteractionTiming";
import { shouldEnableThreadLayoutTrace } from "@/functions/thread/threadLayoutTracePolicy";

const STORAGE_KEY = "interaction-settings-v1";
export const MIN_RESPONSE_REFERENCE_THRESHOLD = 1;
export const MAX_RESPONSE_REFERENCE_THRESHOLD = 20;
export const MAX_RESPONSE_HIGHLIGHT_LEVELS = 4;
/** 設定画面、長押し、保存データの補正で同じ範囲と刻みを使う。 */
export const AUTO_SCROLL_SPEED = { minimum: 20, maximum: 600, step: 10 } as const;
export const AUTO_SCROLL_REFRESH_SECONDS = { minimum: 5, maximum: 300, step: 1 } as const;
export const MIN_THREAD_SCROLLBAR_WIDTH = 20;
export const MAX_THREAD_SCROLLBAR_WIDTH = 64;
export const THREAD_SCROLLBAR_WIDTH_STEP = 4;
export const MIN_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP = 2;
export const MAX_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP = 16;
export const THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP_STEP = 2;
export const MIN_EDGE_NAVIGATION_GESTURE_DISTANCE = 8;
export const MAX_EDGE_NAVIGATION_GESTURE_DISTANCE = 160;
export const EDGE_NAVIGATION_GESTURE_DISTANCE_STEP = 8;
export const MIN_THREAD_SCROLL_STOP_STRENGTH = 0;
export const MAX_THREAD_SCROLL_STOP_STRENGTH = 4;
export const THREAD_SCROLL_STOP_STRENGTH_STEP = 1;
export const MIN_PULL_UP_REFRESH_DISTANCE = 64;
export const MAX_PULL_UP_REFRESH_DISTANCE = 160;
export const PULL_UP_REFRESH_DISTANCE_STEP = 16;
export const MIN_RESPONSE_BODY_FONT_SIZE = 11;
export const MAX_RESPONSE_BODY_FONT_SIZE = 24;
export const RESPONSE_BODY_FONT_SIZE_STEP = 1;
export const MIN_RESPONSE_HEADER_FONT_SIZE = 9;
export const MAX_RESPONSE_HEADER_FONT_SIZE = 20;
export const RESPONSE_HEADER_FONT_SIZE_STEP = 1;
export const MIN_RESPONSE_HEADER_LINE_HEIGHT = 12;
export const MAX_RESPONSE_HEADER_LINE_HEIGHT = 34;
export const RESPONSE_HEADER_LINE_HEIGHT_STEP = 1;
export const MIN_RESPONSE_BODY_LINE_HEIGHT = 14;
export const MAX_RESPONSE_BODY_LINE_HEIGHT = 40;
export const RESPONSE_BODY_LINE_HEIGHT_STEP = 1;
export const MIN_RESPONSE_BODY_TOP_MARGIN = 0;
export const MAX_RESPONSE_BODY_TOP_MARGIN = 16;
export const RESPONSE_BODY_TOP_MARGIN_STEP = 1;
export const MIN_LONG_RESPONSE_THRESHOLD = 100;
export const MAX_LONG_RESPONSE_THRESHOLD = 900;
export const LONG_RESPONSE_THRESHOLD_STEP = 1;
export const MIN_RESPONSE_HORIZONTAL_PADDING = 4;
export const MAX_RESPONSE_HORIZONTAL_PADDING = 28;
export const RESPONSE_HORIZONTAL_PADDING_STEP = 1;
export const MIN_RESPONSE_VERTICAL_PADDING = 2;
export const MAX_RESPONSE_VERTICAL_PADDING = 24;
export const RESPONSE_VERTICAL_PADDING_STEP = 1;

export const RESPONSE_HIGHLIGHT_COLORS = [
  { value: "yellow", label: "黄", backgroundColor: "#fef9c3", accentColor: "#ca8a04", textColor: "#854d0e" },
  { value: "orange", label: "橙", backgroundColor: "#ffedd5", accentColor: "#ea580c", textColor: "#9a3412" },
  { value: "red", label: "赤", backgroundColor: "#fee2e2", accentColor: "#dc2626", textColor: "#991b1b" },
  { value: "blue", label: "青", backgroundColor: "#dbeafe", accentColor: "#2563eb", textColor: "#1e40af" },
  { value: "purple", label: "紫", backgroundColor: "#f3e8ff", accentColor: "#9333ea", textColor: "#6b21a8" },
] as const;

export type ResponseHighlightColor = (typeof RESPONSE_HIGHLIGHT_COLORS)[number]["value"];

type ResponseHighlightPalette = {
  value: ResponseHighlightColor;
  label: string;
  backgroundColor: string;
  accentColor: string;
  textColor: string;
};

const LIGHT_SEARCH_HIGHLIGHT_COLORS = [
  { value: "yellow", label: "黄", backgroundColor: "#fde68a", accentColor: "#ca8a04", textColor: "#854d0e" },
  { value: "orange", label: "橙", backgroundColor: "#fed7aa", accentColor: "#ea580c", textColor: "#9a3412" },
  { value: "red", label: "赤", backgroundColor: "#fecaca", accentColor: "#dc2626", textColor: "#991b1b" },
  { value: "blue", label: "青", backgroundColor: "#bfdbfe", accentColor: "#2563eb", textColor: "#1e40af" },
  { value: "purple", label: "紫", backgroundColor: "#e9d5ff", accentColor: "#9333ea", textColor: "#6b21a8" },
] as const satisfies readonly ResponseHighlightPalette[];

/** ダーク背景で発光しすぎず、通常面との違いを判別できる強調色。 */
export const DARK_RESPONSE_HIGHLIGHT_COLORS = [
  { value: "yellow", label: "黄", backgroundColor: "#504417", accentColor: "#a58b3b", textColor: "#ead58a" },
  { value: "orange", label: "橙", backgroundColor: "#60361a", accentColor: "#b86f3d", textColor: "#e7b184" },
  { value: "red", label: "赤", backgroundColor: "#5f2a33", accentColor: "#b75b65", textColor: "#e7a1a8" },
  { value: "blue", label: "青", backgroundColor: "#25436a", accentColor: "#557fad", textColor: "#a9c5e3" },
  { value: "purple", label: "紫", backgroundColor: "#4e3467", accentColor: "#8665a5", textColor: "#cbb2df" },
] as const satisfies readonly ResponseHighlightPalette[];

const DARK_SEARCH_HIGHLIGHT_COLORS = [
  { value: "yellow", label: "黄", backgroundColor: "#665515", accentColor: "#a58b3b", textColor: "#ead58a" },
  { value: "orange", label: "橙", backgroundColor: "#85451a", accentColor: "#b86f3d", textColor: "#e7b184" },
  { value: "red", label: "赤", backgroundColor: "#843441", accentColor: "#b75b65", textColor: "#e7a1a8" },
  { value: "blue", label: "青", backgroundColor: "#2b5990", accentColor: "#557fad", textColor: "#a9c5e3" },
  { value: "purple", label: "紫", backgroundColor: "#6b438f", accentColor: "#8665a5", textColor: "#cbb2df" },
] as const satisfies readonly ResponseHighlightPalette[];

export type ResponseHighlightLevel = {
  threshold: number;
  color: ResponseHighlightColor;
  showInScrollbar: boolean;
};

export type ThreadRefreshPosition = "stay" | "latest";
export type ThreadScrollbarSide = "left" | "right";

export const THREAD_FOOTER_ACTION_OPTIONS = [
  { value: "refresh", label: "レス更新" },
  { value: "search", label: "検索" },
  { value: "tree", label: "ツリー表示" },
  { value: "simple", label: "シンプル表示" },
  { value: "first", label: "先頭へ" },
  { value: "latest", label: "末尾へ" },
  { value: "autoScroll", label: "自動スクロール" },
  { value: "compose", label: "書き込む" },
] as const;

export type ThreadDisplayModeKey = "threadTreeMode" | "simpleResponseDisplay";
export type ThreadFooterAction = (typeof THREAD_FOOTER_ACTION_OPTIONS)[number]["value"];
export const MIN_THREAD_FOOTER_ACTIONS = 3;
export const MAX_THREAD_FOOTER_ACTIONS = 5;
export const DEFAULT_THREAD_FOOTER_ACTIONS: ThreadFooterAction[] = [
  "refresh",
  "tree",
  "latest",
  "autoScroll",
  "compose",
];

export const THREAD_LIST_FOOTER_ACTION_OPTIONS = [
  { value: "history", label: "閲覧履歴" },
  { value: "search", label: "検索" },
  { value: "refresh", label: "スレッド更新" },
  { value: "create", label: "スレッド作成" },
] as const;

export type ThreadListFooterAction = (typeof THREAD_LIST_FOOTER_ACTION_OPTIONS)[number]["value"];
export type FooterDisplayMode = "text" | "icon";
export type FooterActionWeights<Action extends string> = Partial<Record<Action, number>>;
export const MIN_FOOTER_ACTION_WEIGHT = 1;
export const MAX_FOOTER_ACTION_WEIGHT = 3;
export const MIN_THREAD_LIST_FOOTER_ACTIONS = 3;
export const MAX_THREAD_LIST_FOOTER_ACTIONS = THREAD_LIST_FOOTER_ACTION_OPTIONS.length;
export const DEFAULT_THREAD_LIST_FOOTER_ACTIONS: ThreadListFooterAction[] = ["history", "refresh", "create"];

export const COMPOSER_FOOTER_ACTION_OPTIONS = [
  { value: "video", label: "動画" },
  { value: "image", label: "画像" },
  { value: "uploadHistory", label: "アップロード履歴" },
  { value: "memo", label: "メモ帳" },
  { value: "submit", label: "送信" },
] as const;

export type ComposerFooterAction = (typeof COMPOSER_FOOTER_ACTION_OPTIONS)[number]["value"];
export const MIN_COMPOSER_FOOTER_ACTIONS = 3;
export const MAX_COMPOSER_FOOTER_ACTIONS = COMPOSER_FOOTER_ACTION_OPTIONS.length;
const LEGACY_DEFAULT_COMPOSER_FOOTER_ACTIONS = ["video", "image", "uploadHistory", "submit"] as const;
const COMPOSER_FOOTER_ACTIONS_VERSION = 2;
export const DEFAULT_COMPOSER_FOOTER_ACTIONS: ComposerFooterAction[] = [
  "video",
  "image",
  "uploadHistory",
  "memo",
  "submit",
];
export const REQUIRED_COMPOSER_FOOTER_ACTIONS: readonly ComposerFooterAction[] = ["submit"];

export const BOARD_LIST_FOOTER_ACTION_OPTIONS = [
  { value: "boardHistory", label: "閲覧履歴" },
  { value: "boardRefresh", label: "板更新" },
] as const;

export type BoardListFooterAction = (typeof BOARD_LIST_FOOTER_ACTION_OPTIONS)[number]["value"];
export const MIN_BOARD_LIST_FOOTER_ACTIONS = BOARD_LIST_FOOTER_ACTION_OPTIONS.length;
export const MAX_BOARD_LIST_FOOTER_ACTIONS = BOARD_LIST_FOOTER_ACTION_OPTIONS.length;
export const DEFAULT_BOARD_LIST_FOOTER_ACTIONS: BoardListFooterAction[] = ["boardHistory", "boardRefresh"];

export type InteractionSettings = {
  developerMode: boolean;
  simulateCellularNetwork: boolean;
  threadLayoutTraceEnabled: boolean;
  refreshPosition: ThreadRefreshPosition;
  pullUpRefreshDistance: number;
  collapseLargeResponseBlankLineRuns: boolean;
  trimResponseTrailingBlankLines: boolean;
  trimResponseLineEndWhitespace: boolean;
  longResponseCollapseEnabled: boolean;
  longResponseThreshold: number;
  responseBodyFontSize: number;
  responseBodyLineHeight: number;
  responseBodyTopMargin: number;
  hideDefaultResponseName: boolean;
  responseHeaderFontSize: number;
  responseHeaderLineHeight: number;
  responseHorizontalPadding: number;
  /** 旧版の上下余白。新しい仕切り線余白の移行元として保持する。 */
  responseVerticalPadding: number;
  responseSeparatorPaddingLinked: boolean;
  responseSeparatorTopPadding: number;
  responseSeparatorBottomPadding: number;
  threadScrollStopStrength: number;
  edgeNavigationGestureEnabled: boolean;
  edgeNavigationGestureDistance: number;
  historySwipeMapping: HistorySwipeMapping;
  historySwipeDistance: number;
  /** 全スレッドで最後に選んだ表示順を共有する。 */
  threadTreeMode: boolean;
  /** ツリーの並び順に関係なく、レス番号を本文の先頭に表示する。 */
  simpleResponseDisplay: boolean;
  anchorTargetLimitEnabled: boolean;
  anchorTargetLimit: number;
  autoScrollSpeed: number;
  /** 自動スクロールが末尾に到達してから新着レスを確認する間隔（秒）。 */
  autoScrollRefreshIntervalSeconds: number;
  threadActionLongPressDelay: number;
  responseActionFlickMapping: ResponseActionFlickMapping;
  /** 保存名を維持しつつ、レス・板・スレッド一覧で共用するスクロールバー設定。 */
  threadScrollbarEnabled: boolean;
  threadScrollbarWidth: number;
  threadScrollbarSide: ThreadScrollbarSide;
  threadScrollbarLinkMarkersEnabled: boolean;
  threadScrollbarTrackTapEnabled: boolean;
  threadScrollbarStationaryTouchSlop: number;
  responseHighlightLevels: ResponseHighlightLevel[];
  searchHighlightColor: ResponseHighlightColor;
  threadFooterActions: ThreadFooterAction[];
  threadListFooterActions: ThreadListFooterAction[];
  composerFooterActions: ComposerFooterAction[];
  /** 旧既定の並びと、メモ帳を外した新しい設定を区別する保存形式の版。 */
  composerFooterActionsVersion: number;
  boardListFooterActions: BoardListFooterAction[];
  threadFooterActionWeights: FooterActionWeights<ThreadFooterAction>;
  threadListFooterActionWeights: FooterActionWeights<ThreadListFooterAction>;
  composerFooterActionWeights: FooterActionWeights<ComposerFooterAction>;
  boardListFooterActionWeights: FooterActionWeights<BoardListFooterAction>;
  footerDisplayMode: FooterDisplayMode;
};

/** 長押しで編集する項目だけを現在の操作設定へ反映する。 */
export type AutoScrollSettings = Pick<InteractionSettings, "autoScrollSpeed" | "autoScrollRefreshIntervalSeconds">;

export const DEFAULT_INTERACTION_SETTINGS: InteractionSettings = {
  developerMode: false,
  simulateCellularNetwork: false,
  threadLayoutTraceEnabled: false,
  refreshPosition: "stay",
  pullUpRefreshDistance: MIN_PULL_UP_REFRESH_DISTANCE,
  collapseLargeResponseBlankLineRuns: false,
  trimResponseTrailingBlankLines: false,
  trimResponseLineEndWhitespace: false,
  longResponseCollapseEnabled: false,
  longResponseThreshold: 300,
  responseBodyFontSize: 15,
  responseBodyLineHeight: 23,
  responseBodyTopMargin: 4,
  hideDefaultResponseName: false,
  responseHeaderFontSize: 12,
  responseHeaderLineHeight: 20,
  responseHorizontalPadding: 14,
  responseVerticalPadding: 10,
  responseSeparatorPaddingLinked: true,
  responseSeparatorTopPadding: 10,
  responseSeparatorBottomPadding: 10,
  threadScrollStopStrength: 1,
  edgeNavigationGestureEnabled: false,
  edgeNavigationGestureDistance: 32,
  historySwipeMapping: DEFAULT_HISTORY_SWIPE_MAPPING,
  historySwipeDistance: DEFAULT_HISTORY_SWIPE_DISTANCE,
  threadTreeMode: false,
  simpleResponseDisplay: false,
  anchorTargetLimitEnabled: true,
  anchorTargetLimit: DEFAULT_ANCHOR_TARGET_LIMIT,
  autoScrollSpeed: 120,
  autoScrollRefreshIntervalSeconds: 15,
  threadActionLongPressDelay: DEFAULT_THREAD_ACTION_LONG_PRESS_DELAY_MS,
  responseActionFlickMapping: DEFAULT_RESPONSE_ACTION_FLICK_MAPPING,
  threadScrollbarEnabled: true,
  threadScrollbarWidth: 40,
  threadScrollbarSide: "right",
  threadScrollbarLinkMarkersEnabled: true,
  threadScrollbarTrackTapEnabled: true,
  threadScrollbarStationaryTouchSlop: 8,
  responseHighlightLevels: [
    { threshold: 1, color: "blue", showInScrollbar: false },
    { threshold: 3, color: "orange", showInScrollbar: false },
    { threshold: 7, color: "red", showInScrollbar: true },
  ],
  searchHighlightColor: "yellow",
  threadFooterActions: DEFAULT_THREAD_FOOTER_ACTIONS,
  threadListFooterActions: DEFAULT_THREAD_LIST_FOOTER_ACTIONS,
  composerFooterActions: DEFAULT_COMPOSER_FOOTER_ACTIONS,
  composerFooterActionsVersion: COMPOSER_FOOTER_ACTIONS_VERSION,
  boardListFooterActions: DEFAULT_BOARD_LIST_FOOTER_ACTIONS,
  threadFooterActionWeights: {},
  threadListFooterActionWeights: {},
  composerFooterActionWeights: {},
  boardListFooterActionWeights: {},
  footerDisplayMode: "text",
};

/**
 * 指定された強調色について、現在のテーマで読みやすい表示用パレットを返す。
 * @param color 設定された強調色。
 * @param theme 現在の表示テーマ。
 * @returns レスヘッダー用のパレット。
 */
export function getResponseHighlightPalette(color: ResponseHighlightColor, theme: "light" | "dark" = "light") {
  const colors = theme === "dark" ? DARK_RESPONSE_HIGHLIGHT_COLORS : RESPONSE_HIGHLIGHT_COLORS;
  return colors.find((option) => option.value === color) ?? colors[0];
}

/**
 * 検索一致箇所を、レスヘッダーとは独立したテーマ別パレットで返す。
 * @param color 設定された検索強調色。
 * @param theme 現在の表示テーマ。
 * @returns 検索一致箇所を描画するパレット。
 */
export function getSearchHighlightPalette(color: ResponseHighlightColor, theme: "light" | "dark" = "light") {
  const colors = theme === "dark" ? DARK_SEARCH_HIGHLIGHT_COLORS : LIGHT_SEARCH_HIGHLIGHT_COLORS;
  return colors.find((option) => option.value === color) ?? colors[0];
}

/**
 * 安価数が満たす最上位の強調段階を返す。
 * @param levels 有効な強調段階。
 * @param referenceCount このレスを参照するアンカーの数。
 * @returns 条件を満たす最上位の段階。未達の場合はnull。
 */
export function resolveResponseHighlightLevel(
  levels: readonly ResponseHighlightLevel[],
  referenceCount: number,
): ResponseHighlightLevel | null {
  let matched: ResponseHighlightLevel | null = null;
  for (const level of levels) {
    if (referenceCount >= level.threshold && (!matched || level.threshold >= matched.threshold)) matched = level;
  }
  return matched;
}

/**
 * 選択済みのスクロールバーマーカー段階を返し、未選択なら最大しきい値だけへ絞る。
 * @param levels しきい値の昇順で正規化された強調段階。
 * @returns スクロールバーで表示する段階。
 */
export function getScrollbarResponseHighlightLevels(levels: readonly ResponseHighlightLevel[]) {
  const selected = levels.filter((level) => level.showInScrollbar);
  if (selected.length > 0) return selected;
  const highest = levels.at(-1);
  return highest ? [highest] : [];
}

type StoredInteractionSettings = Partial<InteractionSettings> & {
  pullUpRefreshPosition?: ThreadRefreshPosition;
  refreshButtonPosition?: ThreadRefreshPosition;
};

/**
 * 不正な保存値を既定値へ戻し、指定範囲と刻みに合わせる。
 * @param value 保存値。有限の数値のみ受け付ける。
 * @param fallback 欠損・不正値に使う既定値。
 * @param minimum 許容下限。
 * @param maximum 許容上限。
 * @param step 刻み幅。
 * @param stepBase 刻みの基準点。従来0基準で保存された項目では0を渡す。
 * @returns 刻みに丸めてから上下限で制限した値。
 */
function normalizeSteppedNumber(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
  step: number,
  stepBase = minimum,
) {
  const numericValue = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  const steppedValue = stepBase + Math.round((numericValue - stepBase) / step) * step;
  return Math.min(maximum, Math.max(minimum, steppedValue));
}

/**
 * 保存された強調段階を範囲内のしきい値と色へ正規化する。
 * @param settings 保存済みの設定。
 * @returns しきい値順の強調段階。空の場合は既定の段階。
 */
function normalizeHighlightLevels(settings: StoredInteractionSettings): ResponseHighlightLevel[] {
  const candidates = Array.isArray(settings.responseHighlightLevels)
    ? settings.responseHighlightLevels
    : DEFAULT_INTERACTION_SETTINGS.responseHighlightLevels;
  const normalized = candidates
    .flatMap((candidate): ResponseHighlightLevel[] => {
      if (!candidate || typeof candidate !== "object") return [];
      const thresholdValue = Number((candidate as Partial<ResponseHighlightLevel>).threshold);
      const colorValue = (candidate as Partial<ResponseHighlightLevel>).color;
      const threshold = Number.isFinite(thresholdValue)
        ? Math.min(
            MAX_RESPONSE_REFERENCE_THRESHOLD,
            Math.max(MIN_RESPONSE_REFERENCE_THRESHOLD, Math.round(thresholdValue)),
          )
        : MIN_RESPONSE_REFERENCE_THRESHOLD;
      const color = RESPONSE_HIGHLIGHT_COLORS.some((option) => option.value === colorValue)
        ? (colorValue as ResponseHighlightColor)
        : DEFAULT_INTERACTION_SETTINGS.responseHighlightLevels[0].color;
      return [
        { threshold, color, showInScrollbar: (candidate as Partial<ResponseHighlightLevel>).showInScrollbar === true },
      ];
    })
    .sort((left, right) => left.threshold - right.threshold)
    .filter((level, index, levels) => index === 0 || level.threshold !== levels[index - 1].threshold)
    .slice(0, MAX_RESPONSE_HIGHLIGHT_LEVELS);

  if (normalized.length === 0) return DEFAULT_INTERACTION_SETTINGS.responseHighlightLevels;
  if (normalized.some((level) => level.showInScrollbar)) return normalized;
  return normalized.map((level, index) => ({ ...level, showInScrollbar: index === normalized.length - 1 }));
}

/**
 * 保存順を保って既知の操作を一度ずつ採用し、不足分を既定順で補う。
 * 必須操作を既定値による補充より先に追加する。
 * @param value 保存された操作の配列。
 * @param options 対象フッターで利用可能な操作。
 * @param defaults 欠落した場合の既定の表示順。
 * @param minimum 補充後の最小件数。
 * @param maximum 採用する最大件数。
 * @param required 配列に含める必須操作。
 * @returns 有効な操作の表示順。
 */
function normalizeFooterActions<Action extends string>(
  value: unknown,
  options: readonly { value: Action }[],
  defaults: readonly Action[],
  minimum: number,
  maximum: number,
  required: readonly Action[] = [],
): Action[] {
  if (!Array.isArray(value)) return [...defaults];

  const available = new Set<unknown>(options.map((option) => option.value));
  const actions = new Set(value.filter((action): action is Action => available.has(action)));
  for (const action of required) actions.add(action);
  for (const action of defaults) {
    if (actions.size >= minimum) break;
    actions.add(action);
  }
  return [...actions].slice(0, maximum);
}

/** 旧既定の並びだけにメモ帳を追加し、個別に選んだ操作と順序は引き継ぐ。 */
function normalizeComposerFooterActions(settings: StoredInteractionSettings): ComposerFooterAction[] {
  const actions = settings.composerFooterActions;
  if (
    settings.composerFooterActionsVersion === undefined &&
    Array.isArray(actions) &&
    actions.length === LEGACY_DEFAULT_COMPOSER_FOOTER_ACTIONS.length &&
    LEGACY_DEFAULT_COMPOSER_FOOTER_ACTIONS.every((action, index) => actions[index] === action)
  ) {
    return [...DEFAULT_COMPOSER_FOOTER_ACTIONS];
  }
  return normalizeFooterActions(
    actions,
    COMPOSER_FOOTER_ACTION_OPTIONS,
    DEFAULT_COMPOSER_FOOTER_ACTIONS,
    MIN_COMPOSER_FOOTER_ACTIONS,
    MAX_COMPOSER_FOOTER_ACTIONS,
    REQUIRED_COMPOSER_FOOTER_ACTIONS,
  );
}

/**
 * 項目別の横幅比率を既知の操作だけに絞り、1〜3の整数へ正規化する。
 * @param value 保存された横幅比率。
 * @param options 対象フッターで利用可能な操作。
 * @returns 有効な操作だけをキーにした横幅比率。
 */
function normalizeFooterActionWeights<Action extends string>(
  value: unknown,
  options: readonly { value: Action }[],
): FooterActionWeights<Action> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const stored = value as Record<string, unknown>;
  const normalized: FooterActionWeights<Action> = {};
  for (const option of options) {
    const weight = stored[option.value];
    if (typeof weight !== "number" || !Number.isFinite(weight)) continue;
    normalized[option.value] = Math.min(
      MAX_FOOTER_ACTION_WEIGHT,
      Math.max(MIN_FOOTER_ACTION_WEIGHT, Math.round(weight)),
    );
  }
  return normalized;
}

/**
 * 保存値を操作設定で許可する範囲と刻みへ正規化する。
 * @param value 端末の保存領域またはバックアップから得た設定値。
 * @returns 旧形式の更新位置も引き継いだ有効な操作設定。
 */
export function normalizeInteractionSettings(value: unknown): InteractionSettings {
  if (!value || typeof value !== "object") return DEFAULT_INTERACTION_SETTINGS;
  const settings = value as StoredInteractionSettings;
  const developerMode = settings.developerMode === true;
  const responseBodyFontSize = normalizeSteppedNumber(
    settings.responseBodyFontSize,
    DEFAULT_INTERACTION_SETTINGS.responseBodyFontSize,
    MIN_RESPONSE_BODY_FONT_SIZE,
    MAX_RESPONSE_BODY_FONT_SIZE,
    RESPONSE_BODY_FONT_SIZE_STEP,
  );
  const responseHeaderFontSize = normalizeSteppedNumber(
    settings.responseHeaderFontSize,
    DEFAULT_INTERACTION_SETTINGS.responseHeaderFontSize,
    MIN_RESPONSE_HEADER_FONT_SIZE,
    MAX_RESPONSE_HEADER_FONT_SIZE,
    RESPONSE_HEADER_FONT_SIZE_STEP,
  );
  const responseVerticalPadding = normalizeSteppedNumber(
    settings.responseVerticalPadding,
    DEFAULT_INTERACTION_SETTINGS.responseVerticalPadding,
    MIN_RESPONSE_VERTICAL_PADDING,
    MAX_RESPONSE_VERTICAL_PADDING,
    RESPONSE_VERTICAL_PADDING_STEP,
  );
  return {
    developerMode,
    simulateCellularNetwork: developerMode && settings.simulateCellularNetwork === true,
    threadLayoutTraceEnabled: shouldEnableThreadLayoutTrace(developerMode, settings.threadLayoutTraceEnabled === true),
    refreshPosition:
      [settings.refreshPosition, settings.refreshButtonPosition, settings.pullUpRefreshPosition].find(
        (position) => position === "stay" || position === "latest",
      ) ?? DEFAULT_INTERACTION_SETTINGS.refreshPosition,
    pullUpRefreshDistance: normalizeSteppedNumber(
      settings.pullUpRefreshDistance,
      DEFAULT_INTERACTION_SETTINGS.pullUpRefreshDistance,
      MIN_PULL_UP_REFRESH_DISTANCE,
      MAX_PULL_UP_REFRESH_DISTANCE,
      PULL_UP_REFRESH_DISTANCE_STEP,
      0,
    ),
    collapseLargeResponseBlankLineRuns: settings.collapseLargeResponseBlankLineRuns === true,
    trimResponseTrailingBlankLines: settings.trimResponseTrailingBlankLines === true,
    trimResponseLineEndWhitespace: settings.trimResponseLineEndWhitespace === true,
    longResponseCollapseEnabled: settings.longResponseCollapseEnabled === true,
    longResponseThreshold: normalizeSteppedNumber(
      settings.longResponseThreshold,
      DEFAULT_INTERACTION_SETTINGS.longResponseThreshold,
      MIN_LONG_RESPONSE_THRESHOLD,
      MAX_LONG_RESPONSE_THRESHOLD,
      LONG_RESPONSE_THRESHOLD_STEP,
    ),
    responseBodyFontSize,
    responseBodyLineHeight: Math.max(
      responseBodyFontSize,
      normalizeSteppedNumber(
        settings.responseBodyLineHeight,
        DEFAULT_INTERACTION_SETTINGS.responseBodyLineHeight,
        MIN_RESPONSE_BODY_LINE_HEIGHT,
        MAX_RESPONSE_BODY_LINE_HEIGHT,
        RESPONSE_BODY_LINE_HEIGHT_STEP,
      ),
    ),
    responseBodyTopMargin: normalizeSteppedNumber(
      settings.responseBodyTopMargin,
      DEFAULT_INTERACTION_SETTINGS.responseBodyTopMargin,
      MIN_RESPONSE_BODY_TOP_MARGIN,
      MAX_RESPONSE_BODY_TOP_MARGIN,
      RESPONSE_BODY_TOP_MARGIN_STEP,
    ),
    hideDefaultResponseName: settings.hideDefaultResponseName === true,
    responseHeaderFontSize,
    responseHeaderLineHeight: Math.max(
      responseHeaderFontSize,
      normalizeSteppedNumber(
        settings.responseHeaderLineHeight,
        DEFAULT_INTERACTION_SETTINGS.responseHeaderLineHeight,
        MIN_RESPONSE_HEADER_LINE_HEIGHT,
        MAX_RESPONSE_HEADER_LINE_HEIGHT,
        RESPONSE_HEADER_LINE_HEIGHT_STEP,
      ),
    ),
    responseHorizontalPadding: normalizeSteppedNumber(
      settings.responseHorizontalPadding,
      DEFAULT_INTERACTION_SETTINGS.responseHorizontalPadding,
      MIN_RESPONSE_HORIZONTAL_PADDING,
      MAX_RESPONSE_HORIZONTAL_PADDING,
      RESPONSE_HORIZONTAL_PADDING_STEP,
    ),
    responseVerticalPadding,
    responseSeparatorPaddingLinked: settings.responseSeparatorPaddingLinked !== false,
    responseSeparatorTopPadding: normalizeSteppedNumber(
      settings.responseSeparatorTopPadding,
      responseVerticalPadding,
      0,
      MAX_RESPONSE_VERTICAL_PADDING,
      RESPONSE_VERTICAL_PADDING_STEP,
    ),
    responseSeparatorBottomPadding: normalizeSteppedNumber(
      settings.responseSeparatorBottomPadding,
      responseVerticalPadding,
      0,
      MAX_RESPONSE_VERTICAL_PADDING,
      RESPONSE_VERTICAL_PADDING_STEP,
    ),
    threadScrollStopStrength: normalizeSteppedNumber(
      settings.threadScrollStopStrength,
      DEFAULT_INTERACTION_SETTINGS.threadScrollStopStrength,
      MIN_THREAD_SCROLL_STOP_STRENGTH,
      MAX_THREAD_SCROLL_STOP_STRENGTH,
      THREAD_SCROLL_STOP_STRENGTH_STEP,
      0,
    ),
    edgeNavigationGestureEnabled:
      typeof settings.edgeNavigationGestureEnabled === "boolean"
        ? settings.edgeNavigationGestureEnabled
        : DEFAULT_INTERACTION_SETTINGS.edgeNavigationGestureEnabled,
    edgeNavigationGestureDistance: normalizeSteppedNumber(
      settings.edgeNavigationGestureDistance,
      DEFAULT_INTERACTION_SETTINGS.edgeNavigationGestureDistance,
      MIN_EDGE_NAVIGATION_GESTURE_DISTANCE,
      MAX_EDGE_NAVIGATION_GESTURE_DISTANCE,
      EDGE_NAVIGATION_GESTURE_DISTANCE_STEP,
      0,
    ),
    historySwipeMapping: normalizeHistorySwipeMapping(settings.historySwipeMapping),
    historySwipeDistance: normalizeSteppedNumber(
      settings.historySwipeDistance,
      DEFAULT_HISTORY_SWIPE_DISTANCE,
      MIN_HISTORY_SWIPE_DISTANCE,
      MAX_HISTORY_SWIPE_DISTANCE,
      HISTORY_SWIPE_DISTANCE_STEP,
    ),
    threadTreeMode: settings.threadTreeMode === true,
    simpleResponseDisplay: settings.simpleResponseDisplay === true,
    anchorTargetLimitEnabled: settings.anchorTargetLimitEnabled !== false,
    anchorTargetLimit: normalizeSteppedNumber(
      settings.anchorTargetLimit,
      DEFAULT_ANCHOR_TARGET_LIMIT,
      MIN_ANCHOR_TARGET_LIMIT,
      MAX_ANCHOR_TARGETS,
      1,
    ),
    autoScrollSpeed: normalizeSteppedNumber(
      settings.autoScrollSpeed,
      DEFAULT_INTERACTION_SETTINGS.autoScrollSpeed,
      AUTO_SCROLL_SPEED.minimum,
      AUTO_SCROLL_SPEED.maximum,
      AUTO_SCROLL_SPEED.step,
    ),
    autoScrollRefreshIntervalSeconds: normalizeSteppedNumber(
      settings.autoScrollRefreshIntervalSeconds,
      DEFAULT_INTERACTION_SETTINGS.autoScrollRefreshIntervalSeconds,
      AUTO_SCROLL_REFRESH_SECONDS.minimum,
      AUTO_SCROLL_REFRESH_SECONDS.maximum,
      AUTO_SCROLL_REFRESH_SECONDS.step,
    ),
    threadActionLongPressDelay: normalizeSteppedNumber(
      settings.threadActionLongPressDelay,
      DEFAULT_INTERACTION_SETTINGS.threadActionLongPressDelay,
      MIN_THREAD_ACTION_LONG_PRESS_DELAY_MS,
      MAX_THREAD_ACTION_LONG_PRESS_DELAY_MS,
      THREAD_ACTION_LONG_PRESS_DELAY_STEP_MS,
      0,
    ),
    responseActionFlickMapping: normalizeResponseActionFlickMapping(settings.responseActionFlickMapping),
    threadScrollbarEnabled:
      typeof settings.threadScrollbarEnabled === "boolean"
        ? settings.threadScrollbarEnabled
        : DEFAULT_INTERACTION_SETTINGS.threadScrollbarEnabled,
    threadScrollbarWidth: normalizeSteppedNumber(
      settings.threadScrollbarWidth,
      DEFAULT_INTERACTION_SETTINGS.threadScrollbarWidth,
      MIN_THREAD_SCROLLBAR_WIDTH,
      MAX_THREAD_SCROLLBAR_WIDTH,
      THREAD_SCROLLBAR_WIDTH_STEP,
    ),
    threadScrollbarSide:
      settings.threadScrollbarSide === "left" || settings.threadScrollbarSide === "right"
        ? settings.threadScrollbarSide
        : DEFAULT_INTERACTION_SETTINGS.threadScrollbarSide,
    threadScrollbarLinkMarkersEnabled:
      typeof settings.threadScrollbarLinkMarkersEnabled === "boolean"
        ? settings.threadScrollbarLinkMarkersEnabled
        : DEFAULT_INTERACTION_SETTINGS.threadScrollbarLinkMarkersEnabled,
    threadScrollbarTrackTapEnabled:
      typeof settings.threadScrollbarTrackTapEnabled === "boolean"
        ? settings.threadScrollbarTrackTapEnabled
        : DEFAULT_INTERACTION_SETTINGS.threadScrollbarTrackTapEnabled,
    threadScrollbarStationaryTouchSlop: normalizeSteppedNumber(
      settings.threadScrollbarStationaryTouchSlop,
      DEFAULT_INTERACTION_SETTINGS.threadScrollbarStationaryTouchSlop,
      MIN_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP,
      MAX_THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP,
      THREAD_SCROLLBAR_STATIONARY_TOUCH_SLOP_STEP,
      0,
    ),
    responseHighlightLevels: normalizeHighlightLevels(settings),
    searchHighlightColor: RESPONSE_HIGHLIGHT_COLORS.some((option) => option.value === settings.searchHighlightColor)
      ? (settings.searchHighlightColor as ResponseHighlightColor)
      : DEFAULT_INTERACTION_SETTINGS.searchHighlightColor,
    threadFooterActions: normalizeFooterActions(
      settings.threadFooterActions,
      THREAD_FOOTER_ACTION_OPTIONS,
      DEFAULT_THREAD_FOOTER_ACTIONS,
      MIN_THREAD_FOOTER_ACTIONS,
      MAX_THREAD_FOOTER_ACTIONS,
    ),
    threadListFooterActions: normalizeFooterActions(
      settings.threadListFooterActions,
      THREAD_LIST_FOOTER_ACTION_OPTIONS,
      DEFAULT_THREAD_LIST_FOOTER_ACTIONS,
      MIN_THREAD_LIST_FOOTER_ACTIONS,
      MAX_THREAD_LIST_FOOTER_ACTIONS,
    ),
    composerFooterActions: normalizeComposerFooterActions(settings),
    composerFooterActionsVersion: COMPOSER_FOOTER_ACTIONS_VERSION,
    boardListFooterActions: normalizeFooterActions(
      settings.boardListFooterActions,
      BOARD_LIST_FOOTER_ACTION_OPTIONS,
      DEFAULT_BOARD_LIST_FOOTER_ACTIONS,
      MIN_BOARD_LIST_FOOTER_ACTIONS,
      MAX_BOARD_LIST_FOOTER_ACTIONS,
    ),
    threadFooterActionWeights: normalizeFooterActionWeights(
      settings.threadFooterActionWeights,
      THREAD_FOOTER_ACTION_OPTIONS,
    ),
    threadListFooterActionWeights: normalizeFooterActionWeights(
      settings.threadListFooterActionWeights,
      THREAD_LIST_FOOTER_ACTION_OPTIONS,
    ),
    composerFooterActionWeights: normalizeFooterActionWeights(
      settings.composerFooterActionWeights,
      COMPOSER_FOOTER_ACTION_OPTIONS,
    ),
    boardListFooterActionWeights: normalizeFooterActionWeights(
      settings.boardListFooterActionWeights,
      BOARD_LIST_FOOTER_ACTION_OPTIONS,
    ),
    footerDisplayMode:
      settings.footerDisplayMode === "icon" || settings.footerDisplayMode === "text"
        ? settings.footerDisplayMode
        : DEFAULT_INTERACTION_SETTINGS.footerDisplayMode,
  };
}

/**
 * 端末に保存された操作設定を読み込む。
 * @returns 検証済みの操作設定。未保存または破損時は既定値。
 */
export async function loadInteractionSettings(): Promise<InteractionSettings> {
  const value = await AsyncStorage.getItem(STORAGE_KEY);
  if (!value) return DEFAULT_INTERACTION_SETTINGS;
  try {
    return normalizeInteractionSettings(JSON.parse(value) as unknown);
  } catch {
    return DEFAULT_INTERACTION_SETTINGS;
  }
}

/**
 * 操作設定を端末内へ保存する。
 * @param settings 保存する操作設定。
 */
export async function saveInteractionSettings(settings: InteractionSettings) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeInteractionSettings(settings)));
}
