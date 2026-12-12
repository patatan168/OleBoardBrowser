/** 検索画面の表示期間に、お気に入りの読み込み・保存・通知を結び付ける。 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import {
  createFavoriteResponseSearch,
  type FavoriteResponseSearch,
  getFavoriteResponseSearchKey,
} from "@/functions/common/favoriteSearch";

type LoadFavorites = () => Promise<FavoriteResponseSearch[]>;
type Options = {
  load: LoadFavorites | null;
  save: (favorite: FavoriteResponseSearch, saved: boolean) => Promise<FavoriteResponseSearch[]>;
  query: string;
  orMode: boolean;
  regexMode?: boolean;
  invalidQuery?: boolean;
  onError?: (message: string, tone: "error") => void;
  onSaved?: (saved: boolean) => void;
  saveError?: string;
};

type Snapshot = {
  load: LoadFavorites;
  entries: FavoriteResponseSearch[] | null;
  saving: boolean;
  error: string | null;
};

const EMPTY_FAVORITES: readonly FavoriteResponseSearch[] = [];

/**
 * 読込が確定した範囲でだけ追加・削除を受け付け、旧画面の処理結果を遮断する。
 * @param options 読込関数は保存先が同じ間は固定し、非表示ではnullを渡す。保存関数は確定済み一覧を返す。
 * @returns 一覧、現在の入力の登録状態、操作の可否とエラー、登録を切り替える処理。
 */
export function useFavoriteSearches({
  load,
  save,
  query,
  orMode,
  regexMode = false,
  invalidQuery = false,
  onError,
  onSaved,
  saveError = "お気に入り検索を保存できませんでした",
}: Options) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const currentRef = useRef<Snapshot | null>(null);

  /** 再描画前の同一イベント連打にも、最新の処理状態を適用する。 */
  const publish = useCallback((next: Snapshot | null) => {
    currentRef.current = next;
    setSnapshot(next);
  }, []);

  useLayoutEffect(() => {
    if (!load) {
      publish(null);
      return;
    }
    const pending = { load, entries: null, saving: false, error: null };
    publish(pending);
    load().then(
      (entries) => {
        if (currentRef.current === pending) publish({ ...pending, entries });
      },
      () => {
        if (currentRef.current !== pending) return;
        const error = "お気に入り検索を読み込めませんでした";
        publish({ ...pending, error });
        onError?.(error, "error");
      },
    );
    return () => {
      currentRef.current = null;
    };
  }, [load, onError, publish]);

  const current = snapshot?.load === load ? snapshot : null;
  const favoriteSearches = current?.entries ?? EMPTY_FAVORITES;
  const favorite = createFavoriteResponseSearch(query, orMode, regexMode);
  const favoriteKey = getFavoriteResponseSearchKey(favorite);
  const searchBookmarked = favoriteSearches.some((entry) => getFavoriteResponseSearchKey(entry) === favoriteKey);
  const favoriteSearchDisabled = !current?.entries || !favorite.query || invalidQuery;

  /** 表示中の登録状態を端末へ反映し、保存完了後の一覧を表示する。 */
  async function toggleFavoriteSearch() {
    if (!current || favoriteSearchDisabled || current.saving || currentRef.current !== current) return;
    const pending = { ...current, saving: true, error: null };
    const saved = !searchBookmarked;
    publish(pending);
    try {
      const entries = await save(favorite, saved);
      if (currentRef.current !== pending) return;
      publish({ ...pending, entries, saving: false });
      onSaved?.(saved);
    } catch {
      if (currentRef.current !== pending) return;
      publish({ ...pending, saving: false, error: saveError });
      onError?.(saveError, "error");
    }
  }

  return {
    favoriteSearches,
    favoriteSearchDisabled,
    favoriteSearchSaving: current?.saving ?? false,
    favoriteSearchError: current?.error ?? null,
    searchBookmarked,
    toggleFavoriteSearch,
  };
}
