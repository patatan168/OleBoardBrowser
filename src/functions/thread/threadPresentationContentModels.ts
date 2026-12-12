import { type ResponseDefaultName, sameThreadNameChanges } from "@/functions/board/puniThreadDefaultName";
import type { typeParseDat } from "@/functions/dat/parseDat";
import { countNegativeMediaWarnings } from "@/functions/media/mediaUrl";
import { createResponseAnchorModel, type ResponseAnchorTargetIndexes } from "@/functions/thread/createResponseTree";
import {
  appendResponseIdentityIndex,
  createResponseIdentityIndex,
  type ResponseIdentityIndex,
} from "@/functions/thread/responseIdentity";
import { getConfiguredThreadMemoryCacheLimit } from "@/functions/thread/threadMemoryCacheBudget";
import {
  hasSameThreadIdentityResponseSequence,
  hasSameThreadPresentationResponseSequence,
  hasThreadIdentityResponsePrefix,
} from "@/functions/thread/threadPresentationContentCache";

export type ThreadPresentationContentModels = Readonly<{
  negativeWarningCounts: ReadonlyMap<number, number>;
  responseAnchorTargetIndexes: ResponseAnchorTargetIndexes;
  responseReferenceCounts: ReadonlyMap<number, number>;
  responseIdentityIndex: ResponseIdentityIndex;
}>;

type ContentModelCacheEntry = Readonly<{
  boardDefaultName: ResponseDefaultName;
  items: readonly typeParseDat[];
  models: ThreadPresentationContentModels;
}>;

const contentModelCache = new Map<string, ContentModelCacheEntry>();

/** バックグラウンド移行時に、再生成可能なスレッド派生モデルをすべて破棄する。 */
export function clearThreadPresentationContentModels(): void {
  contentModelCache.clear();
}

/** 全レスを走査して、一覧表示とポップアップで共有する派生モデルを生成する。 */
function createThreadPresentationContentModels(
  items: readonly typeParseDat[],
  boardDefaultName: ResponseDefaultName,
  responseIdentityIndex = createResponseIdentityIndex(items, boardDefaultName),
): ThreadPresentationContentModels {
  return {
    negativeWarningCounts: countNegativeMediaWarnings(items),
    ...createResponseAnchorModel(items),
    responseIdentityIndex,
  };
}

/**
 * 同一スレッド・同一レス列の全件派生モデルを再利用する。
 *
 * @remarks 端末RAMに応じて直近1〜4スレッドを保持し、レス番号または内容ハッシュが1件でも異なる場合は再生成する。
 * @param threadUrl スレッドを一意に識別するURL。
 * @param items NG表示状態を反映した集計対象レス。
 * @param boardDefaultName 板設定の名無し名。未解決のundefinedも別状態として扱う。
 * @returns 参照、識別子、注意画像の集計済みモデル。
 */
export function getOrCreateThreadPresentationContentModels(
  threadUrl: string,
  items: readonly typeParseDat[],
  boardDefaultName: ResponseDefaultName,
): ThreadPresentationContentModels {
  const cached = contentModelCache.get(threadUrl);
  const previousName = cached?.boardDefaultName;
  const sameName =
    previousName === boardDefaultName ||
    (previousName != null &&
      typeof previousName === "object" &&
      boardDefaultName != null &&
      typeof boardDefaultName === "object" &&
      previousName.board === boardDefaultName.board &&
      sameThreadNameChanges(previousName.changes, boardDefaultName.changes));
  if (cached && sameName && hasSameThreadPresentationResponseSequence(cached.items, items)) {
    contentModelCache.delete(threadUrl);
    contentModelCache.set(threadUrl, cached);
    return cached.models;
  }

  let responseIdentityIndex: ResponseIdentityIndex | undefined;
  if (cached && sameName) {
    if (hasSameThreadIdentityResponseSequence(cached.items, items)) {
      responseIdentityIndex = cached.models.responseIdentityIndex;
    } else if (hasThreadIdentityResponsePrefix(cached.items, items)) {
      responseIdentityIndex = appendResponseIdentityIndex(
        cached.models.responseIdentityIndex,
        items.slice(cached.items.length),
        boardDefaultName,
      );
    }
  }

  const entry: ContentModelCacheEntry = {
    boardDefaultName,
    items,
    models: createThreadPresentationContentModels(items, boardDefaultName, responseIdentityIndex),
  };
  contentModelCache.delete(threadUrl);
  contentModelCache.set(threadUrl, entry);
  while (contentModelCache.size > getConfiguredThreadMemoryCacheLimit()) {
    const oldestUrl = contentModelCache.keys().next().value;
    if (oldestUrl === undefined) break;
    contentModelCache.delete(oldestUrl);
  }
  return entry.models;
}
