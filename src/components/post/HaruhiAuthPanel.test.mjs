import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { componentFixture } from "../../../scripts/helpers/componentFixture.mjs";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("認証画面は外部ページ・不正ヘッダー・過大通知を無視し、正常通知で一度だけ再投稿へ進む", () => {
  const f = componentFixture();
  const authenticated = [];
  const scripts = [];
  let challenges = 0;
  const { HaruhiAuthPanel } = loadProjectModule(new URL("./HaruhiAuthPanel.native.tsx", import.meta.url), {
    "expo-crypto": { randomUUID: () => `challenge-${++challenges}` },
    react: f.react,
    "react/jsx-runtime": f.jsx,
    "react-native": {
      ActivityIndicator: "ActivityIndicator",
      Pressable: "Pressable",
      Text: "Text",
      View: "View",
      StyleSheet: { create: (s) => s },
    },
    "react-native-webview": { WebView: "WebView" },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
    "@/constants/theme": { LINK_COLORS: { dark: "#000" } },
    "@/functions/common/sensitiveStorage": {},
  });
  const url = "https://haruhix.com/test/auth.php";
  const tree = f.render(HaruhiAuthPanel, { url, onCancel() {}, onAuthenticated: (state) => authenticated.push(state) });
  const webview = f.nodes(tree).find((node) => node.type === "WebView").props;
  assert.equal(webview.allowFileAccess, false);
  assert.equal(webview.allowFileAccessFromFileURLs, false);
  assert.equal(webview.allowUniversalAccessFromFileURLs, false);
  assert.equal(webview.mixedContentMode, "never");
  assert.deepEqual(Array.from(webview.originWhitelist), ["*"]);
  for (const navigation of [url, "https://www.google.com/recaptcha/api2/anchor", "about:blank"]) {
    assert.equal(webview.onShouldStartLoadWithRequest({ url: navigation }), true);
  }
  for (const navigation of ["http://haruhix.com/", "file:///tmp/fixture", "intent://example.test/"]) {
    assert.equal(webview.onShouldStartLoadWithRequest({ url: navigation }), false);
  }
  webview.ref.current = { injectJavaScript: (script) => scripts.push(script) };
  const valid = { type: "haruhi-auth-state", cookie: "WrtAgreementKey=synthetic", userAgent: "SyntheticBrowser/1" };
  const send = (source, state) => webview.onMessage({ nativeEvent: { url: source, data: JSON.stringify(state) } });
  webview.onLoadEnd({ nativeEvent: { url: "https://attacker.test/" } });
  assert.equal(scripts.length, 0);
  send("https://attacker.test/", valid);
  send("http://haruhix.com/", valid);
  send(url, valid);
  assert.equal(authenticated.length, 0);
  webview.onLoadEnd({ nativeEvent: { url } });
  assert.equal(scripts.length, 1);
  const payload = { ...valid, challenge: "challenge-1" };
  send(url, valid);
  send(url, { ...payload, cookie: "WrtAgreementKey=synthetic\r\nInjected: value" });
  send(url, { ...payload, userAgent: " " });
  send(url, { ...payload, cookie: `WrtAgreementKey=${"x".repeat(25 * 1024)}` });
  send(url, null);
  webview.onLoadStart();
  send(url, payload);
  webview.onLoadEnd({ nativeEvent: { url } });
  send(url, payload);
  assert.equal(authenticated.length, 0);

  const messages = [];
  const window = {
    location: { origin: new URL(url).origin },
    ReactNativeWebView: { postMessage: (data) => messages.push(data) },
  };
  const context = { window, document: { cookie: valid.cookie }, navigator: { userAgent: valid.userAgent } };
  runInNewContext(scripts[1], context);
  assert.equal(messages.length, 0);
  window.top = window;
  window.location.origin = "https://attacker.test";
  runInNewContext(scripts[1], context);
  assert.equal(messages.length, 0);
  window.location.origin = new URL(url).origin;
  runInNewContext(scripts[1], context);
  assert.equal(messages.length, 1);
  webview.onMessage({ nativeEvent: { url: "https://attacker.test/", data: messages[0] } });
  assert.equal(authenticated.length, 0);
  webview.onMessage({ nativeEvent: { url, data: messages[0] } });
  webview.onMessage({ nativeEvent: { url, data: messages[0] } });
  assert.equal(authenticated.length, 1);
  assert.equal(authenticated[0].cookie, valid.cookie);
});
