/** 検索なしのアンカー要素削減と、検索・タップ・配色の契約を検証する。 */
import assert from "node:assert/strict";
import test from "node:test";
import * as bodyWordMarkers from "../src/functions/thread/bodyWordMarkers.ts";
import { loadTypeScriptModule } from "./helpers/loadTypeScriptModule.mjs";

const jsx = (type, props) => ({ type, props });
const highlights = loadTypeScriptModule(
  new URL("../src/components/common/SearchHighlightedText.tsx", import.meta.url),
  {
    react: { memo: (component) => component },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": { Text: "Text", Platform: { OS: "android" } },
    "@/functions/common/runtimeMemoryCleanup": { registerRuntimeMemoryCleanup: () => {} },
    "@/functions/common/searchQuery": { getSearchQueryTerms: (query) => query.trim().split(/\s+/) },
    "@/functions/thread/bodyWordMarkers": bodyWordMarkers,
  },
);
const theme = { customColorsEnabled: false, isDark: false, palette: { link: "purple" } };
const { Anchor } = loadTypeScriptModule(new URL("../src/components/thread/Anchor.tsx", import.meta.url), {
  "react/jsx-runtime": { jsx, jsxs: jsx },
  "react-native": { Text: "Text", Platform: { OS: "android" } },
  "@/components/common/SearchHighlightedText": highlights,
  "@/components/theme/AppThemeProvider": { useAppTheme: () => theme },
  "@/constants/theme": { LINK_COLORS: { light: "blue", dark: "cyan" } },
});

test("通常アンカーは検索部品を作らず、同じ文字列と参照先を保持する", () => {
  const targets = [1, 3, 4];
  let received;
  let stopped = 0;
  for (const searchQuery of ["", "   "]) {
    const tree = Anchor({ text: ">>1,3-4", targets, searchQuery, onPress: (value) => (received = value) });
    assert.equal(tree.props.children, ">>1,3-4");
    tree.props.onPress({ stopPropagation: () => stopped++ });
    assert.equal(received, targets);
  }
  assert.equal(stopped, 2);
});

test("検索ありでは強調設定を渡し、テーマのリンク色も反映する", () => {
  const tree = Anchor({
    text: ">>1,3-4",
    targets: [1, 3, 4],
    onPress: () => {},
    searchQuery: "3",
    searchOrMode: true,
    searchRegexMode: true,
    searchHighlightColor: "yellow",
  });
  assert.equal(tree.props.children.type, highlights.SearchHighlightedText);
  assert.equal(tree.props.children.props.query, "3");
  assert.equal(tree.props.children.props.orMode, true);
  assert.equal(tree.props.children.props.regexMode, true);
  assert.equal(tree.props.children.props.backgroundColor, "yellow");
  assert.equal(tree.props.style.color, "blue");
  theme.isDark = true;
  assert.equal(Anchor({ text: ">>1", targets: [1], onPress: () => {} }).props.style.color, "cyan");
  theme.customColorsEnabled = true;
  assert.equal(Anchor({ text: ">>1", targets: [1], onPress: () => {} }).props.style.color, "purple");
});
