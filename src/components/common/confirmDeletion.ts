/** 削除確認をプラットフォームごとの標準ダイアログで表示する。 */
import { Alert, Platform } from "react-native";

/**
 * 利用者が削除を明示的に承認したかを返す。
 * @param title ネイティブの確認ダイアログに表示するタイトル。
 * @param message 削除対象と影響を伝える文面。
 * @returns 削除の承認時だけtrue。キャンセルやダイアログを閉じた場合はfalse。
 */
export async function confirmDeletion(title: string, message: string): Promise<boolean> {
  if (Platform.OS === "web") return globalThis.confirm(message);
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "キャンセル", style: "cancel", onPress: () => resolve(false) },
        { text: "削除", style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}
