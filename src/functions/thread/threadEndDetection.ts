/** 板一覧と履歴を、掲示板ごとのURL表記を統一して照合する。 */
import type { Thread, ThreadCatalog } from "./fetchThreads";

/** 比較用にスレッドURLの表記差と末尾スラッシュを正規化する。 */
export function getThreadUrlIdentity(threadUrl: string): string {
  try {
    const url = new URL(threadUrl);
    const path = url.pathname;
    const shitaraba = path.match(/^\/bbs\/(?:read|rawmode)\.cgi\/([^/]+)\/(\d+)\/(\d+)(?:\/.*)?$/u);
    if (shitaraba) return `shitaraba:${shitaraba[1]}:${shitaraba[2]}:${shitaraba[3]}`;
    const machi = path.match(/^\/bbs\/(?:read\.cgi|offlaw\.cgi\/2)\/([^/]+)\/(\d+)(?:\/.*)?$/u);
    if (machi) return `machi:${machi[1]}:${machi[2]}`;
    const itest = path.match(/^\/([^/]+)\/test\/read\.cgi\/([^/]+)\/(\d+)(?:\/.*)?$/u);
    if (url.hostname.toLowerCase() === "itest.5ch.io" && itest) {
      return `${itest[1].toLowerCase()}.5ch.io:${itest[2]}:${itest[3]}`;
    }
    const read = path.match(/^\/test\/read\.cgi\/([^/]+)\/(\d+)(?:\/.*)?$/u);
    if (read) {
      if (url.hostname.toLowerCase() === "bbs.eddibb.cc" && read[1] === "liveedge") {
        return `eddist:${read[1]}:${read[2]}`;
      }
      return `${url.hostname.toLowerCase()}:${read[1]}:${read[2]}`;
    }
    const dat = path.match(/^\/([^/]+)\/dat\/(\d+)\.dat$/u);
    if (dat) {
      if (url.hostname.toLowerCase() === "bbs.eddibb.cc" && dat[1] === "liveedge") {
        return `eddist:${dat[1]}:${dat[2]}`;
      }
      return `${url.hostname.toLowerCase()}:${dat[1]}:${dat[2]}`;
    }
    const eddist = path.match(/^\/(liveedge)\/(\d+)(?:\/.*)?$/u);
    if (url.hostname.toLowerCase() === "bbs.eddibb.cc" && eddist) return `eddist:${eddist[1]}:${eddist[2]}`;
    url.hash = "";
    url.search = "";
    url.pathname = url.pathname.replace(/\/+$/u, "");
    return url.toString();
  } catch {
    return threadUrl.replace(/\/+$/u, "");
  }
}

/**
 * 取得に成功した板の現行スレッド一覧に対象スレッドが存在するか判定する。
 * レス数は板ごとに上限が異なるため使用しない。
 * @param threadUrl 判定対象のスレッドURL。
 * @param threads `subject.txt`から取得した現行スレッド一覧。
 * @returns URL表記を正規化したうえで対象が存在する場合はtrue。
 */
export function isThreadPresentInThreadList(threadUrl: string, threads: readonly Thread[]) {
  const target = getThreadUrlIdentity(threadUrl);
  return threads.some((thread) => getThreadUrlIdentity(thread.url) === target);
}

/**
 * 板の現行一覧からの消失、または板が明示したレス上限への到達を終了と判定する。
 * @param threadUrl 判定対象のスレッドURL。
 * @param responseCount DATで確認できたレス数。
 * @param catalog 取得に成功した板の現行一覧と任意のレス上限。
 * @returns 終了を確定できる場合はtrue。
 */
export function isThreadEndedInCatalog(threadUrl: string, responseCount: number, catalog: ThreadCatalog) {
  const target = getThreadUrlIdentity(threadUrl);
  const activeThread = catalog.threads.find((thread) => getThreadUrlIdentity(thread.url) === target);
  if (!activeThread) return true;
  if (catalog.responseLimit === null) return false;
  return responseCount > catalog.responseLimit;
}

/**
 * 板一覧のURL解析を一度だけ行い、複数履歴・背景取得候補の照合へ共有する。
 * @param catalog 取得に成功した板一覧とレス上限。作成時点の値を保持する。
 * @returns 現行一覧への存在判定、終了判定、最新レス数と終了状態の同時取得。
 */
export function createThreadCatalogLookup(catalog: ThreadCatalog) {
  const threads = [...catalog.threads];
  const threadsByIdentity = new Map<string, Thread>();
  let nextIndex = 0;
  const responseLimit = catalog.responseLimit;
  /** 探索済みのスレッドを再利用し、同じ識別子が複数ある場合は一覧の先頭を採用する。 */
  const findThread = (threadUrl: string) => {
    const target = getThreadUrlIdentity(threadUrl);
    const cached = threadsByIdentity.get(target);
    if (cached) return cached;
    // 少数の履歴が先頭で見つかる場合は残りを解析せず、次の照合から続きだけ読む。
    while (nextIndex < threads.length) {
      const thread = threads[nextIndex++];
      const identity = getThreadUrlIdentity(thread.url);
      if (!threadsByIdentity.has(identity)) threadsByIdentity.set(identity, thread);
      if (identity === target) return thread;
    }
    return undefined;
  };
  const isEnded = (thread: Thread | undefined, responseCount: number) =>
    !thread || (responseLimit !== null && responseCount > responseLimit);
  return {
    isPresent: (threadUrl: string) => findThread(threadUrl) !== undefined,
    isEnded: (threadUrl: string, responseCount: number) => isEnded(findThread(threadUrl), responseCount),
    /** 終了判定と最新レス数で同じスレッドを参照する。 */
    getStatus(threadUrl: string, responseCount: number) {
      const thread = findThread(threadUrl);
      return { ended: isEnded(thread, responseCount), latestResponseCount: thread?.responseCount };
    },
  };
}

/**
 * 保存済みレス数と最新の板情報から、履歴へ反映する終了状態を作る。
 * @param entries 判定対象のスレッドURLと端末に保存済みのレス数。
 * @param catalog 取得に成功した板の現行一覧と任意のレス上限。
 * @returns 履歴保存へそのまま渡せるURL別終了状態。
 */
export function createThreadEndStateUpdates(
  entries: readonly { url: string; responseCount: number }[],
  catalog: ThreadCatalog,
) {
  if (entries.length === 0) return [];
  const catalogLookup = createThreadCatalogLookup(catalog);
  return entries.map((entry) => ({
    url: entry.url,
    ended: catalogLookup.isEnded(entry.url, entry.responseCount),
  }));
}
