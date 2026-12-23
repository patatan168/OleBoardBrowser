import { createContext } from "react";

type PreviewRequest = Readonly<{ version: number; refreshing: boolean }>;

/** 手動で取得を許可したURLと再取得の進捗を、スレッドを開いている間だけ保持する。 */
export class ThreadPreviewRequests {
  private readonly requests = new Map<string, PreviewRequest>();
  private readonly listeners = new Map<string, Set<() => void>>();

  /** 行に含まれるURLだけを購読し、その状態が変わるまで同じスナップショットを返す。 */
  observe(links: readonly { url: string }[]) {
    const urls = new Set(links.map((link) => link.url));
    let previous: ReadonlyMap<string, PreviewRequest> = new Map();
    const snapshot = () => {
      for (const url of urls) {
        if (previous.get(url) === this.requests.get(url)) continue;
        const next = new Map<string, PreviewRequest>();
        for (const key of urls) {
          const request = this.requests.get(key);
          if (request) next.set(key, request);
        }
        previous = next;
        break;
      }
      return previous;
    };
    const subscribe = (notify: () => void) => {
      for (const url of urls) {
        const listeners = this.listeners.get(url) ?? new Set<() => void>();
        listeners.add(notify);
        this.listeners.set(url, listeners);
      }
      return () => {
        for (const url of urls) {
          const listeners = this.listeners.get(url);
          listeners?.delete(notify);
          if (!listeners?.size) this.listeners.delete(url);
        }
      };
    };
    return { snapshot, subscribe };
  }

  /** タップで取得を許可しても、進行中の長押し再取得は上書きしない。 */
  requestPreview = (url: string) => {
    if (!this.requests.has(url)) this.publish(url, { version: 0, refreshing: false });
  };

  /** 同じURLを含む別の行からの二重送信も防ぐ。 */
  beginRefresh(url: string) {
    const current = this.requests.get(url);
    if (current?.refreshing) return false;
    this.publish(url, { version: current?.version ?? 0, refreshing: true });
    return true;
  }

  /** 成功時だけ画像Viewの再生成に使う番号を進める。 */
  finishRefresh(url: string, refreshed: boolean) {
    const current = this.requests.get(url);
    if (!current?.refreshing) return;
    this.publish(url, { version: current.version + Number(refreshed), refreshing: false });
  }

  private publish(url: string, request: PreviewRequest) {
    this.requests.set(url, request);
    this.listeners.get(url)?.forEach((notify) => {
      notify();
    });
  }
}

export const ThreadPreviewRequestsContext = createContext<ThreadPreviewRequests | null>(null);
