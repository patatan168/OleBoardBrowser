import AsyncStorage from "@react-native-async-storage/async-storage";
import { BOARD_ENCODINGS, type EncodingHint } from "../common/boardEncoding.ts";
import { createSerialTaskQueue } from "../common/serialTaskQueue.ts";

const enqueue = createSerialTaskQueue();

/** 投稿先のプロトコル・ホスト・板パス単位で文字コード指定を保存する。 */
function preferenceKey(board: string) {
  const url = new URL(board);
  return `board-post-encoding-v1:${url.origin}${url.pathname.replace(/\/?$/, "/")}`;
}

/** 手動選択がない板や、未知の保存値は自動判定を使う。 */
export function loadBoardPostEncoding(board: string): Promise<EncodingHint> {
  return enqueue(async () => {
    const value = await AsyncStorage.getItem(preferenceKey(board));
    return BOARD_ENCODINGS.find((encoding) => encoding === value) ?? "auto";
  });
}

/** 同じ板での連続した選択を操作順に保存する。自動に戻すと保存値を除去する。 */
export function saveBoardPostEncoding(board: string, value: EncodingHint) {
  return enqueue(() =>
    value === "auto"
      ? AsyncStorage.removeItem(preferenceKey(board))
      : AsyncStorage.setItem(preferenceKey(board), value),
  );
}
