/** 実画面の操作が成立したときだけ先へ進む練習手順。 */
export type TutorialStep =
  | "welcome"
  | "board"
  | "search"
  | "query"
  | "thread"
  | "longPress"
  | "reply"
  | "compose"
  | "posted";
export type TutorialEvent =
  | "start"
  | "boardOpened"
  | "searchOpened"
  | "searchClosed"
  | "queryEntered"
  | "threadOpened"
  | "responseHeld"
  | "paletteClosed"
  | "replyOpened"
  | "composerClosed"
  | "posted"
  | "backToThreads"
  | "backToBoards";

/** 進行順を守り、閉じる・戻る操作では再び実行できる手順へ戻す。 */
export function advanceTutorial(step: TutorialStep, event: TutorialEvent): TutorialStep {
  if (event === "backToBoards") return "board";
  if (event === "backToThreads") return "thread";
  if (event === "replyOpened" && step === "longPress") return "compose";
  if (event === "composerClosed" && step === "compose") return "longPress";
  if (event === "paletteClosed" && step === "reply") return "longPress";
  if (event === "searchClosed" && (step === "query" || step === "thread")) return "search";
  const transitions: Partial<Record<TutorialStep, readonly [TutorialEvent, TutorialStep]>> = {
    welcome: ["start", "board"],
    board: ["boardOpened", "search"],
    search: ["searchOpened", "query"],
    query: ["queryEntered", "thread"],
    thread: ["threadOpened", "longPress"],
    longPress: ["responseHeld", "reply"],
    reply: ["replyOpened", "compose"],
    compose: ["posted", "posted"],
  };
  const transition = transitions[step];
  return transition?.[0] === event ? transition[1] : step;
}

export const TUTORIAL_INSTRUCTIONS: Record<TutorialStep, { number: number; title: string; body: string }> = {
  welcome: {
    number: 0,
    title: "Ole Board Browserへようこそ",
    body: "いつもの画面を操作しながら使い方を覚えましょう。投稿は練習用で外部へ送信されません。続いて、文字やテーマを自分の好みに設定できます。",
  },
  board: { number: 1, title: "板を開く", body: "枠で囲んだ一覧の「操作の練習」をタップしてください。" },
  search: { number: 2, title: "検索を開く", body: "右上の虫眼鏡をタップしてください。" },
  query: { number: 3, title: "タイトルで絞り込む", body: "検索欄に「練習」と入力してください。一覧が絞り込まれます。" },
  thread: { number: 4, title: "検索結果を開く", body: "「返信の練習」をタップしてください。" },
  longPress: {
    number: 5,
    title: "レスを長押し",
    body: "レスの本文を長押ししてください。操作パレットが表示されます。",
  },
  reply: {
    number: 6,
    title: "返信を選ぶ",
    body: "指を離さず右の「返信」へ動かして、そこで離してください。パレットが残る場合は「返信」をタップします。",
  },
  compose: {
    number: 7,
    title: "返信を書く",
    body: "本文のレス番号の下に「できました」と入力し、「練習投稿」を押してください。外部へは送信されません。",
  },
  posted: {
    number: 8,
    title: "練習できました",
    body: "入力した返信が一覧の最後に追加されました。普段の閲覧でも同じ操作で返信できます。続けて「好みの設定へ」から、スクロールバー・レス表示・テーマを選びましょう。",
  },
};
