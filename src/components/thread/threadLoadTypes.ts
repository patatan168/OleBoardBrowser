/** DAT読み込みと投稿後更新が共有する引数と結果を定義する。 */
/** 初回DAT取得で確定したレス数と、その結果を適用できるスレッドURL。 */
export type InitialThreadLoadResolution = {
  responseCount: number;
  url: string;
};

/** 投稿後の取得を、同じ投稿セッションと自分の投稿の保存完了に結び付ける。 */
export type PostedResponseRefreshContext = {
  persistence: Promise<void>;
  sessionId: number;
  url: string;
};

/** DAT更新時に表示を保持するか、件数確定と自分の投稿の保存をどう同期するかの指定。 */
export type LoadThreadOptions = {
  preserveVisiblePosts?: boolean;
  /** 現在の操作が一覧の差し替えを待たせる場合だけ、公開できるまでの待機を返す。 */
  waitForResponseDisplay?: (signal: AbortSignal) => Promise<void> | undefined;
  /** レス列の公開前に、表示中の一覧を基準に件数確定を処理する。 */
  onResponseCountResolved?: (responseCount: number) => void;
  ownPostPersistence?: Promise<void>;
};
