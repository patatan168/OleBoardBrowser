import type { ThreadActionTarget } from "@/components/thread/ThreadListActionMenu";
import type { ThreadArchiveContent } from "@/functions/archive/threadArchive";
import type { DatUpdate } from "@/functions/dat/fetchDat";
import type { NgRule } from "@/functions/ng/ngRules";
import type { InteractionSettings } from "@/functions/settings/interactionSettings";
import type { Thread } from "@/functions/thread/fetchThreads";
import type { InitialThreadDatRequest } from "@/functions/thread/initialThreadDatRequest";
import type { BoardResponseAlias } from "@/functions/thread/responseAliasStorage";
import type { ResponsePostTest } from "@/functions/thread/responsePostTest";

/** ホーム画面から開く通常・アーカイブスレッドの共通状態。 */
export type OpenedThread = Thread & {
  boardUrl: string;
  archivedContent?: ThreadArchiveContent;
  /** 開発者設定から開いた一時スレッド。名付けはこの画面だけに適用する。 */
  layoutTest?: Readonly<{
    refreshDat?: () => string;
    post?: ResponsePostTest;
    aliases: readonly BoardResponseAlias[];
    ngRules: readonly NgRule[];
    displaySettings: InteractionSettings;
  }>;
  /** 履歴スナップショット上で永続DATキャッシュがないことを示す投機取得用ヒント。 */
  initialCacheAbsent?: boolean;
  initialDatRequest?: InitialThreadDatRequest<DatUpdate>;
  initialResponseNumber?: number;
  /** 明示的なレスURL遷移を、同じスレッド内の再タップでも新しい表示として識別する。 */
  navigationKey?: string;
  initialHighlightQuery?: string;
  initialHighlightOrMode?: boolean;
  initialHighlightRegexMode?: boolean;
};

export type BoardListView = "source" | "favorites";
export type ThreadSortDirection = "ascending" | "descending";

/** 次スレ検索は候補を探す板が確定したスレッドから開始する。 */
export type NextThreadSearchTarget = ThreadActionTarget & { boardUrl: string };
