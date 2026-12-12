import type { Board } from "@/functions/board/fetchBoards";
import { DEFAULT_INTERACTION_SETTINGS } from "@/functions/settings/interactionSettings";
import type { Thread } from "@/functions/thread/fetchThreads";
import { createResponsePostTest } from "@/functions/thread/responsePostTest";

export const TUTORIAL_BOARD: Board = { name: "操作の練習", url: "https://tutorial.invalid/practice/" };
export const TUTORIAL_THREADS: Thread[] = [
  { key: "1", title: "返信の練習", responseCount: 3, url: "archive://tutorial-reply" },
  { key: "2", title: "今日の雑談", responseCount: 1, url: "archive://tutorial-chat" },
  { key: "3", title: "おすすめの本", responseCount: 1, url: "archive://tutorial-books" },
];
export const TUTORIAL_DAT = [
  "案内係<><>2026/10/16(金) 12:00:00 ID:GUIDE<>この本文を長押しして、返信してみてください。<>返信の練習",
  "練習中の人<><>2026/10/16(金) 12:01:00 ID:READER<>長押しすると、返信などの操作が選べます。<>",
  "案内係<><>2026/10/16(金) 12:02:00 ID:GUIDE<>返信の入力画面には、相手のレス番号が入ります。<>",
  "",
].join("\n");

/** 練習画面の配置を一定にし、アップロード等の外部操作を取り除く。 */
export const TUTORIAL_INTERACTION_SETTINGS = {
  ...DEFAULT_INTERACTION_SETTINGS,
  developerMode: false,
  threadFooterActions: ["refresh", "latest", "compose"],
  composerFooterActions: ["submit"],
  footerDisplayMode: "text",
  threadScrollbarEnabled: false,
  edgeNavigationGestureEnabled: false,
  responseActionFlickMapping: { up: "asciiArt", left: "ng", right: "reply", down: "more" },
} satisfies typeof DEFAULT_INTERACTION_SETTINGS;

/** 練習中の投稿はメモリ内のDATだけに反映し、番号だけの空返信を拒否する。 */
export function createTutorialPostSession() {
  const session = createResponsePostTest(TUTORIAL_DAT);
  return {
    ...session,
    submit(input: Parameters<typeof session.submit>[0]) {
      if (!input.message.replace(/^>>\d+\s*$/gm, "").trim())
        throw new Error("レス番号の下に返信の本文を入力してください");
      session.submit({ ...input, name: input.name.trim() || "あなた" });
    },
  };
}
