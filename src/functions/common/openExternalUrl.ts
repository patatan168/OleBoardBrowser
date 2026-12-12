import { requireOptionalNativeModule } from "expo-modules-core";
import * as WebBrowser from "expo-web-browser";
import { Linking, Platform } from "react-native";

import { parseExternalHttpUrl, shouldOpenInExternalApp } from "./externalUrlPolicy.ts";

type ExternalLinkLauncherModule = {
  openUrl: (url: string) => Promise<void>;
};

const externalLinkLauncher =
  Platform.OS === "android" ? requireOptionalNativeModule<ExternalLinkLauncherModule>("ExternalLinkLauncher") : null;

/**
 * HTTP(S) URLを外部アプリで開く。
 * X・YouTubeは対応アプリへ直接渡し、その他はアプリ上のブラウザーセッションで開く。
 * Androidでは本アプリ側から新しいタスクを要求せず、戻る操作で本アプリへ復帰できるようにする。
 * @param url 外部アプリへ渡すHTTP(S) URL。
 * @throws URLが不正な場合や、外部アプリを起動できない場合。
 */
export async function openExternalUrl(rawUrl: string) {
  const url = parseExternalHttpUrl(rawUrl);
  if (!url) throw new Error("認証情報を含まないHTTP(S)のリンクだけを開けます");
  const href = url.href;
  if (shouldOpenInExternalApp(url)) {
    if (externalLinkLauncher) {
      await externalLinkLauncher.openUrl(href);
      return;
    }
    await Linking.openURL(href);
    return;
  }
  if (Platform.OS !== "web") {
    await WebBrowser.openBrowserAsync(href, Platform.OS === "android" ? { createTask: false } : undefined);
    return;
  }
  await Linking.openURL(href);
}
