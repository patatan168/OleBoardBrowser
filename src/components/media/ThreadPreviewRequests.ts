/** スレッド内のサムネイルの再取得と取得許可をURLごとに共有する。 */
import { createContext } from "react";

type Listener = () => void;

type Reveal = Readonly<{ url: string; reason: string; version: number }>;

/** 本文とポップアップで手動解除だけを共有する。取得許可やAIの判定結果とは独立させる。 */
export class PreviewReveals {
  private readonly entries = new Map<string, Reveal>();
  private readonly listeners = new Map<string, Set<Listener>>();

  get(mediaUrl: string) {
    return this.entries.get(mediaUrl);
  }

  /** 同じURLの警告がすでに別の場所に表示されていれば、その場でも解除する。 */
  set(mediaUrl: string, reveal: Reveal) {
    this.entries.set(mediaUrl, reveal);
    const listeners = this.listeners.get(mediaUrl);
    if (listeners) {
      for (const notify of [...listeners]) {
        if (listeners.has(notify)) notify();
      }
    }
  }

  subscribe(mediaUrl: string, notify: Listener) {
    const listeners = this.listeners.get(mediaUrl) ?? new Set<Listener>();
    listeners.add(notify);
    this.listeners.set(mediaUrl, listeners);
    return () => {
      listeners.delete(notify);
      if (!listeners.size) this.listeners.delete(mediaUrl);
    };
  }
}

type PreviewRequest = Readonly<{ version: number; refreshing: boolean }>;

const EMPTY_REQUESTS: ReadonlyMap<string, PreviewRequest> = new Map();

/** 手動で取得を許可したURLと再取得の進捗を、スレッドを開いている間だけ保持する。 */
export class ThreadPreviewRequests {
  readonly reveals = new PreviewReveals();
  private readonly requests = new Map<string, PreviewRequest>();
  // 通常は1つのURLを1行だけが購読する。別の行も同じURLを表示したときだけSetを作る。
  private readonly listeners = new Map<string, Listener | Set<Listener>>();

  /** 行に含まれるURLだけを購読し、その状態が変わるまで同じスナップショットを返す。 */
  observe(links: readonly { url: string }[]) {
    let previous = EMPTY_REQUESTS;
    const snapshot = () => {
      if (this.requests.size === 0) return EMPTY_REQUESTS;
      for (const { url } of links) {
        if (previous.get(url) === this.requests.get(url)) continue;
        const next = new Map<string, PreviewRequest>();
        for (const { url: key } of links) {
          const request = this.requests.get(key);
          if (request) next.set(key, request);
        }
        previous = next;
        break;
      }
      return previous;
    };
    const subscribe = (notify: Listener) => {
      for (const { url } of links) {
        const listeners = this.listeners.get(url);
        if (!listeners) this.listeners.set(url, notify);
        else if (typeof listeners !== "function") listeners.add(notify);
        else if (listeners !== notify) this.listeners.set(url, new Set([listeners, notify]));
      }
      return () => {
        for (const { url } of links) {
          this.unsubscribe(url, notify);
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

  /** 同じ画像を表示する行が一つに戻ったら、共有用のSetを手放す。 */
  private unsubscribe(url: string, notify: Listener) {
    const listeners = this.listeners.get(url);
    if (listeners === notify) this.listeners.delete(url);
    if (!(listeners instanceof Set) || !listeners.delete(notify)) return;
    const remaining = listeners.size === 1 ? listeners.values().next().value : undefined;
    if (remaining) this.listeners.set(url, remaining);
  }

  private publish(url: string, request: PreviewRequest) {
    this.requests.set(url, request);
    const listeners = this.listeners.get(url);
    if (typeof listeners === "function") listeners();
    else if (listeners) {
      // 通知中の再購読で同じ更新を二度届けない。複数行で共有する場合のみコピーする。
      for (const notify of [...listeners]) {
        const current = this.listeners.get(url);
        if (current === notify || (current instanceof Set && current.has(notify))) notify();
      }
    }
  }
}

export const ThreadPreviewRequestsContext = createContext<ThreadPreviewRequests | null>(null);
