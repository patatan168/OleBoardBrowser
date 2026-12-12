/** クリップボードへの書き込み結果を、呼び出し元の失敗処理へ揃える。 */
import { setStringAsync } from "expo-clipboard";

/**
 * テキストをクリップボードへ書き込む。
 * @throws OSやブラウザーが書き込みを完了できなかった場合。
 */
export async function copyTextToClipboard(text: string): Promise<void> {
  if (!(await setStringAsync(text))) throw new Error("クリップボードに書き込めませんでした");
}
