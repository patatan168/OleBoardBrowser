/** 画像原本・保存・キャッシュ修復の取得を、Androidの共通HTTP/3通信へ渡す。 */
import { File } from "expo-file-system";
import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

type MediaDownloadModule = {
  downloadImageFileAsync?: MediaDownloadModule["downloadFileAsync"];
  downloadFileAsync?: (url: string, destination: string, headers: Record<string, string>) => Promise<string>;
};

const nativeModule =
  Platform.OS === "android" ? requireOptionalNativeModule<MediaDownloadModule>("AndroidAnimatedImage") : null;

/** 指定した一時ファイルへストリーミング保存する。古いnativeとiOSではExpoの取得を使う。 */
export async function downloadMediaFile(
  url: string,
  destination: File,
  headers?: Record<string, string>,
  type: "image" | "video" = "image",
) {
  if (type === "image" && nativeModule?.downloadImageFileAsync) {
    await nativeModule.downloadImageFileAsync(url, destination.uri, headers ?? {});
    return destination;
  }
  if (nativeModule?.downloadFileAsync) {
    await nativeModule.downloadFileAsync(url, destination.uri, headers ?? {});
    return destination;
  }
  return File.downloadFileAsync(url, destination, { headers, idempotent: true });
}
