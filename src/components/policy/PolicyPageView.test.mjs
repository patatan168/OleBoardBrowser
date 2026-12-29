import assert from "node:assert/strict";
import test from "node:test";
import { loadProjectModule } from "../../../scripts/helpers/loadProjectModule.mjs";

test("Androidのポリシー表示は運営サイトだけに遷移し、ファイルや別窓を許可しない", () => {
  const { PolicyPageView, POLICY_PAGES } = loadProjectModule(new URL("./PolicyPageView.tsx", import.meta.url), {
    react: { useState: (value) => [value, () => {}] },
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
    "react-native": { Platform: { OS: "android" }, StyleSheet: { create: (styles) => styles } },
    "react-native-webview": { WebView: "WebView" },
    "@/components/theme/AppThemeProvider": { useAppTheme: () => ({ isDark: false }) },
  });
  const { props } = PolicyPageView({ page: POLICY_PAGES.privacy });
  assert.equal(props.onShouldStartLoadWithRequest({ url: POLICY_PAGES.privacy.uri }), true);
  for (const url of ["file:///local", "https://example.invalid/", "http://patatan.tech/"])
    assert.equal(props.onShouldStartLoadWithRequest({ url }), false);
  for (const key of [
    "allowFileAccess",
    "allowFileAccessFromFileURLs",
    "allowUniversalAccessFromFileURLs",
    "thirdPartyCookiesEnabled",
    "javaScriptCanOpenWindowsAutomatically",
    "setSupportMultipleWindows",
  ])
    assert.equal(props[key], false);
  assert.equal(props.mixedContentMode, "never");
});
