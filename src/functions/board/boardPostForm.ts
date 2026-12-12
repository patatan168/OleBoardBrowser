/** 投稿画面と各掲示板のフォーム変換処理が共有する型。 */

/** 返信時は threadUrl、新規スレッドでは subject を使う。 */
export type BoardPostInput = {
  boardUrl: string;
  threadUrl?: string;
  subject?: string;
  name: string;
  mail: string;
  message: string;
};

/** 掲示板固有のフィールド名へ変換した、文字コード変換前の送信内容。 */
export type BoardPostRequest = {
  endpoint: string;
  referer: string;
  fields: Record<string, string>;
};
