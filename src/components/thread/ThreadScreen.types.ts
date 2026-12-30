/** スレッド閲覧画面の入力と操作を定義する。 */

import type { TutorialEvent, TutorialStep } from "@/components/tutorial/tutorialFlow";
import type { DatUpdate } from "@/functions/dat/fetchDat";
import type { MediaDisplaySettings } from "@/functions/media/mediaSettings";
import type { NgRule, NgRuleSeed } from "@/functions/ng/ngRules";
import type {
  AutoScrollSettings,
  InteractionSettings,
  ThreadDisplayModeKey,
} from "@/functions/settings/interactionSettings";
import type { InitialThreadDatRequest } from "@/functions/thread/initialThreadDatRequest";
import type { BoardResponseAlias, ResponseAliasSeed } from "@/functions/thread/responseAliasStorage";
import type { ResponsePostTest } from "@/functions/thread/responsePostTest";
import type { BulletinBoardDestination } from "@/functions/thread/responseUrl";
import type { FavoriteLevel } from "@/functions/thread/threadFavorites";
import type { UploadSettings } from "@/functions/upload/uploadSettings";

export type ThreadScreenProps = {
  /** 練習中の操作通知と案内。通常画面では指定しない。 */
  tutorial?: {
    step: TutorialStep;
    onEvent: (event: TutorialEvent) => void;
  };
  /** 一時画面の閲覧位置を読み書きしない。 */
  ephemeral?: boolean;
  /** スレッドの外側で設定やメニューが表示されている間、送りと自動更新を休止する。 */
  autoScrollCovered?: boolean;
  title: string;
  url: string;
  boardUrl: string;
  boardName: string;
  offlineDatText?: string;
  /** 開発者検証スレッドだけ、更新時のDATを通信せず生成する。 */
  layoutTestRefreshDat?: () => string;
  /** 開発者検証スレッドだけ、フォーム投稿を一時DATへ反映する。 */
  layoutTestPost?: ResponsePostTest;
  /** 検証開始時に既読線を置き、最初の更新前後を比較する。 */
  initialReadBoundaryResponseNumber?: number;
  /** 履歴上キャッシュがなく、初回全文取得を投機的に並行開始できる場合にtrue。 */
  initialCacheAbsent?: boolean;
  initialDatRequest?: InitialThreadDatRequest<DatUpdate>;
  initialResponseNumber?: number;
  initialHighlightQuery?: string;
  initialHighlightOrMode?: boolean;
  initialHighlightRegexMode?: boolean;
  mediaSettings: MediaDisplaySettings;
  interactionSettings: InteractionSettings;
  onToggleThreadDisplay?: (key: ThreadDisplayModeKey) => boolean;
  onSaveAutoScrollSettings?: (changes: Partial<AutoScrollSettings>) => void;
  uploadSettings: UploadSettings;
  ngRules: readonly NgRule[];
  responseAliases: readonly BoardResponseAlias[];
  knownBoardUrls: readonly string[];
  /** ヘッダーの可変タイトル計測が完了し、画面を表示できる時に呼ばれる。 */
  onPresentationReady?: () => void;
  onBack: () => void;
  /** 戻る操作で閉じた次の画面がある場合に再表示する。 */
  onHistorySwipeForward?: () => void;
  rating: FavoriteLevel | 0;
  onRate: (level: FavoriteLevel | 0) => void;
  onOpenMenu: () => void;
  onOpenBoardResponseSearch: () => void;
  onOpenBoardUrl: (destination: BulletinBoardDestination) => void;
  onOpenNgSettings: (seed: NgRuleSeed) => void;
  onOpenAliasSettings: (seed: ResponseAliasSeed) => void;
  onSaveUploadSettings: (settings: UploadSettings) => Promise<void>;
  onResponseCountChange: (threadUrl: string, responseCount: number) => void;
};
