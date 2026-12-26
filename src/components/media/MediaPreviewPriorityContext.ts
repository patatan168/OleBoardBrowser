import { createContext } from "react";

type Range = { start: number; end: number };
type Listener = (visible: boolean) => void;

/** 一覧ごとに取得待ちの画像だけを追跡し、可視境界を跨いでもReactの再描画を要求しない。 */
export class MediaPreviewPriorities {
  /** つまみ移動中に新しくマウントされる列だけが参照する。 */
  navigation = false;
  private deferred = false;
  private readonly listeners = new Set<() => void>();

  /** 減速時の操作部品の準備と動画・アルバムの生成を、一覧を再描画せず再開する。 */
  setDeferred = (value: boolean) => {
    if (this.deferred === value) return;
    this.deferred = value;
    for (const notify of this.listeners) notify();
  };

  isDeferred = () => this.deferred;

  subscribeDeferral = (notify: () => void) => {
    this.listeners.add(notify);
    return () => {
      this.listeners.delete(notify);
    };
  };

  private range: Range = { start: 0, end: -1 };
  private readonly pending = new Map<Listener, number>();

  /** キャッシュ確認中の移動も含め、登録時の優先度とその後の変更を届ける。 */
  subscribe(index: number, notify: Listener) {
    this.pending.set(notify, index);
    notify(index >= this.range.start && index <= this.range.end);
    return () => {
      this.pending.delete(notify);
    };
  }

  /** 新しく画面内に入った画像と、画面外へ出た画像の取得順だけを変える。 */
  update(next: Range) {
    const previous = this.range;
    if (next.start === previous.start && next.end === previous.end) return;
    this.range = next;
    for (const [notify, index] of this.pending) {
      const visible = index >= next.start && index <= next.end;
      if (visible !== (index >= previous.start && index <= previous.end)) notify(visible);
    }
  }
}

/** 一覧外のプレビューは常に優先する。 */
export const MediaPreviewPriorityContext = createContext<{
  priorities: MediaPreviewPriorities;
  index: number;
  active: boolean;
  /** 自動スクロール中に画面付近の単独サムネイルだけを描画キャッシュの対象にする。 */
  cacheDrawing?: boolean;
} | null>(null);
