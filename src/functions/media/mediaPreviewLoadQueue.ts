export type MediaPreviewLoadTicket = Readonly<{
  cancel: () => void;
  finish: () => void;
  setPriority: (visible: boolean) => void;
}>;

type QueuedLoad = {
  active: boolean;
  start: () => void;
};

/** 未キャッシュ画像の同時読み込み数を抑え、可視範囲の要求を先に割り当てる。 */
export class MediaPreviewLoadQueue {
  private activeCount = 0;
  private draining = false;
  private readonly concurrency: number;
  private readonly waiting = new Set<QueuedLoad>();
  private readonly visibleWaiting = new Set<QueuedLoad>();

  /**
   * 読み込み開始枠を要求する。
   * @param onStart 枠を取得した時点で一度だけ呼ぶ処理。
   * @param visible 画面内のレスからの要求を先に開始する場合はtrue。
   * @returns 待機取消、完了通知、待機中の優先度変更を持つチケット。
   */
  request(onStart: () => void, visible = false): MediaPreviewLoadTicket {
    const load: QueuedLoad = { active: false, start: onStart };
    let settled = false;
    let queue = visible ? this.visibleWaiting : this.waiting;
    const release = () => {
      if (settled) return;
      settled = true;
      queue.delete(load);
      if (load.active) {
        load.active = false;
        this.activeCount = Math.max(0, this.activeCount - 1);
        this.drain();
      }
    };
    const setPriority = (nextVisible: boolean) => {
      const nextQueue = nextVisible ? this.visibleWaiting : this.waiting;
      if (settled || load.active || nextQueue === queue) return;
      queue.delete(load);
      nextQueue.add(load);
      queue = nextQueue;
    };
    queue.add(load);
    this.drain();
    return { cancel: release, finish: release, setPriority };
  }

  /** 可視範囲を先に選び、同じ優先度の中では待機順に開始する。 */
  private drain() {
    // 開始直後の完了・取消は外側のループで処理し、再帰を避ける。
    if (this.draining) return;
    this.draining = true;
    let failure: { reason: unknown } | undefined;
    try {
      while (this.activeCount < this.concurrency) {
        const queue = this.visibleWaiting.size > 0 ? this.visibleWaiting : this.waiting;
        const load = queue.values().next().value;
        if (!load) break;
        queue.delete(load);
        load.active = true;
        this.activeCount += 1;
        try {
          load.start();
        } catch (reason) {
          if (load.active) {
            load.active = false;
            this.activeCount -= 1;
          }
          failure ??= { reason };
        }
      }
    } finally {
      this.draining = false;
    }
    if (failure) throw failure.reason;
  }

  constructor(concurrency: number) {
    if (!Number.isInteger(concurrency) || concurrency < 1) {
      throw new RangeError("concurrencyは1以上の整数で指定してください");
    }
    this.concurrency = concurrency;
  }
}

/** スレッド全体で未キャッシュ画像を最大3件ずつ読み込む共有キュー。 */
export const mediaPreviewLoadQueue = new MediaPreviewLoadQueue(3);
