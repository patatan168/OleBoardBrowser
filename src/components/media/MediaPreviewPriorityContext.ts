import { createContext } from "react";

type Range = { start: number; end: number };
type Listener = (visible: boolean) => void;

/** 一覧ごとに取得待ちの画像だけを追跡し、可視境界を跨いでもReactの再描画を要求しない。 */
export class MediaPreviewPriorities {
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
  deferred: boolean;
} | null>(null);
