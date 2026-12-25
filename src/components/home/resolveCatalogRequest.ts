import type { CatalogRequest } from "./useHomeCatalogRequests";

type CatalogOptions<Cached, Fresh> = {
  request: CatalogRequest;
  cache: Promise<{ data: Cached } | null>;
  fresh: Promise<Fresh>;
  showCache: (data: Cached) => void;
  showFresh: (data: Fresh) => void;
  setLoading: (loading: boolean) => void;
  reportFailure: (reason: unknown, cached: boolean) => void;
};

/** 通信成功を優先し、失敗時だけ保存済み一覧の有無を待って案内する。 */
export async function resolveCatalogRequest<Cached, Fresh>({
  request,
  cache,
  fresh,
  showCache,
  showFresh,
  setLoading,
  reportFailure,
}: CatalogOptions<Cached, Fresh>) {
  const saved = cache.then(
    (entry) => ({ kind: "cache" as const, entry }),
    () => ({ kind: "cache" as const, entry: null }),
  );
  const latest = fresh.then(
    (data) => ({ kind: "fresh" as const, data }),
    (reason: unknown) => ({ kind: "error" as const, reason }),
  );
  try {
    const first = await Promise.race([latest, saved]);
    if (!request.isCurrent()) return;
    if (first.kind === "fresh") {
      showFresh(first.data);
      return;
    }
    const { entry } = first.kind === "cache" ? first : await saved;
    if (!request.isCurrent()) return;
    if (entry) {
      showCache(entry.data);
      setLoading(false);
    }
    const result = first.kind === "error" ? first : await latest;
    if (!request.isCurrent()) return;
    if (result.kind === "fresh") showFresh(result.data);
    else reportFailure(result.reason, !!entry);
  } finally {
    if (request.isCurrent()) setLoading(false);
    request.finish();
  }
}
