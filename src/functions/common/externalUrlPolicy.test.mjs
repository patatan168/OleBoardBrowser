import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

import { parseExternalHttpUrl, shouldOpenInExternalApp } from "./externalUrlPolicy.ts";

test("XとYouTubeのHTTP(S) URLだけを対応アプリへ直接渡す", () => {
  for (const url of [
    "https://x.com/user/status/1",
    "https://www.twitter.com/user/status/1",
    "https://mobile.x.com/user/status/1",
    "https://youtu.be/abcdefghijk",
    "https://www.youtube.com/watch?v=abcdefghijk",
    "https://m.youtube.com/shorts/abcdefghijk",
  ]) {
    assert.equal(shouldOpenInExternalApp(new URL(url)), true, url);
  }
});

test("一般URLと紛らわしいホストは専用ブラウザーへ分離する", () => {
  for (const url of [
    "https://example.com/article",
    "https://x.com.example.net/status/1",
    "https://notyoutube.com/watch?v=abcdefghijk",
    "https://x.com:8443/user/status/1",
  ]) {
    assert.equal(shouldOpenInExternalApp(new URL(url)), false, url);
  }
});

test("外部ランチャーはHTTP(S)以外やユーザー情報付きURLをシステムに渡さない", async () => {
  const calls = [];
  const { openExternalUrl } = loadProjectModule(new URL("./openExternalUrl.ts", import.meta.url), {
    "expo-modules-core": { requireOptionalNativeModule: () => ({ openUrl: (url) => calls.push(["app", url]) }) },
    "expo-web-browser": { openBrowserAsync: (url) => calls.push(["browser", url]) },
    "react-native": { Platform: { OS: "android" }, Linking: { openURL: (url) => calls.push(["linking", url]) } },
  });
  for (const url of [
    "file:///tmp/test",
    "intent://example.test/",
    "about:blank",
    "//x.com/",
    "mailto:test@example.com",
    "https://name:password@example.test/",
    "https://x.com@other.test/",
    "invalid",
  ]) {
    assert.equal(parseExternalHttpUrl(url), null, url);
    await assert.rejects(openExternalUrl(url));
  }
  assert.deepEqual(calls, []);
  await openExternalUrl("HTTPS://WWW.YouTube.COM/watch?v=abcdefghijk");
  await openExternalUrl("https://x.com:8443/user/status/1");
  await openExternalUrl("http://example.test/article");
  assert.deepEqual(calls, [
    ["app", "https://www.youtube.com/watch?v=abcdefghijk"],
    ["browser", "https://x.com:8443/user/status/1"],
    ["browser", "http://example.test/article"],
  ]);
});
